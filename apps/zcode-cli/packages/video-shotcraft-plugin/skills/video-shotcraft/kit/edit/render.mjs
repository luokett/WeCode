#!/usr/bin/env node
/**
 * 渲染执行：语义计划 → 本地 ffmpeg 出片。
 *
 * 三段式（比一条巨型 filter_complex 好调试、好定位）：
 *   ① 归一化：主轨每段按 output（分辨率/帧率/SAR/pix_fmt）转成同规格无音轨片段
 *   ② 拼接：concat demuxer 合成"底片"
 *   ③ 叠加/混音/字幕：叠加轨（画中画）、所有音轨（含片段自带音轨）混音、字幕烧录，一次成片
 *
 * 素材可以是任何来源：手机竖屏、屏幕录制、别人的成片 —— ① 的 scale/crop/pad 会统一规格。
 *
 * 用法：
 *   node kit/edit/render.mjs plan.json --out out/film.mp4 [--dry-run] [--work out/edit-work]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { ffmpegPath, run } from "./tools.mjs";

const FFMPEG = ffmpegPath();
const q = (p) => String(p).replace(/\\/g, "/").replace(/'/g, "'\\''");
/** ffmpeg 滤镜里的路径要转义 Windows 盘符冒号（subtitles=srt 的经典坑）：C:/a.srt → C\:/a.srt */
const filterPath = (p) => String(p).replace(/\\/g, "/").replace(/:/g, "\\:");
/** drawtext 字体：等线 Bold（单面 TTF，TTC 字体集合在部分构建上加载不稳）；mono 用 Consolas */
const FONT_TITLE = filterPath(process.env.WECODE_FONT_TITLE ?? "C:/Windows/Fonts/Dengb.ttf");
const FONT_MONO = filterPath(process.env.WECODE_FONT_MONO ?? "C:/Windows/Fonts/consola.ttf");

/** drawtext 文本转义：反斜杠 → 冒号 → 单引号（顺序不能反）；`\n` 由调用方拆行处理 */
const dtText = (s) =>
  String(s).replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'").replace(/%/g, "\\%");

/** 主轨片段的 scale/crop/pad 滤镜（fit 决定怎么填满画布） */
function fitFilter(fit, width, height) {
  if (fit === "stretch") return `scale=${width}:${height},setsar=1`;
  if (fit === "contain") {
    return `scale=${width}:${height}:force_original_aspect_ratio=decrease,setsar=1,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black`;
  }
  // cover（默认）：裁满画面，居中
  return `scale=${width}:${height}:force_original_aspect_ratio=increase,setsar=1,crop=${width}:${height}`;
}

function seconds(ms) {
  return (ms / 1000).toFixed(3);
}

/**
 * 字幕与标题卡共用这条 drawtext 链，而不是走 subtitles= 的 libass：
 *   - SRT 的 force_style 改不了 PlayRes（SRT→ASS 默认按 384×288 换算），1080p 上字号与边距
 *     得手工折算；ASS 能钉 PlayRes，但要多写一个文件、多一个 fontconfig/fontsdir 的不确定因素
 *   - 字体、\n 换行、冒号/引号转义只需维护一套（已验证：Dengb.ttf 中英混排正常）
 * 注意文字层画在**叠加层之前**：放大镜/画中画会盖在字幕上，布局时要避开字幕带
 */
function textLayerFilter(label, outLabel, t, li, lineH, font) {
  const opts = [
    `fontfile='${font}'`,
    `text='${dtText(t.text)}'`,
    `fontsize=${t.size}`,
    `fontcolor=${t.color}`,
    `x=${t.x === null || t.x === undefined ? "(w-text_w)/2" : typeof t.x === "number" ? String(t.x) : `(${t.x})`}`,
    `y=${t.y === null || t.y === undefined ? `${t.anchor === "bottom" ? `h-${t.marginV}-${t.lineCount * lineH}` : `(h-${t.lineCount * lineH})/2`}+${li * lineH}` : typeof t.y === "number" ? String(t.y + li * lineH) : `(${t.y})+${li * lineH}`}`,
    `enable='between(t,${seconds(t.atMs)},${seconds(t.atMs + t.durationMs)})'`,
    ...(t.box ? ["box=1", "boxcolor=black@0.45", "boxborderw=14"] : []),
    ...(t.border ? [`borderw=${t.border}`, "bordercolor=black@0.85"] : []),
  ];
  return `[${label}]drawtext=${opts.join(":")}[${outLabel}]`;
}

export function renderTimeline(plan, options = {}) {
  const outPath = resolve(options.outPath ?? "out/film.mp4");
  const workDir = resolve(options.workDir ?? "out/edit-work");
  const dryRun = options.dryRun === true;
  mkdirSync(workDir, { recursive: true });
  const { width, height, fps, crf, sampleRate, channels } = plan.output;
  const commands = [];
  const runOrPrint = (argv, label) => {
    commands.push({ label, command: [FFMPEG, ...argv].map((a) => (a.includes(" ") ? JSON.stringify(a) : a)).join(" ") });
    if (dryRun) {
      console.log(`[render:dry] ${label}`);
      return "";
    }
    console.log(`[render] ${label}`);
    return run(FFMPEG, argv, label);
  };

  // ── ① 归一化主轨片段 ──────────────────────────────────────────────
  const segFiles = plan.videoSegments.map((seg, i) => {
    const file = resolve(workDir, `seg-${String(i).padStart(2, "0")}.mp4`);
    runOrPrint(
      [
        "-y", "-loglevel", "error",
        "-ss", seconds(seg.inMs), "-to", seconds(seg.outMs), "-i", seg.absPath,
        "-an",
        "-vf", `${fitFilter(seg.fit, width, height)},${seg.speed && seg.speed !== 1 ? `setpts=PTS/${seg.speed},` : ""}fps=${fps},format=yuv420p`,
        "-c:v", "libx264", "-preset", "veryfast", "-crf", String(crf),
        file,
      ],
      `归一化片段 ${seg.clipId}`,
    );
    return file;
  });

  // ── ② 拼接底片 ───────────────────────────────────────────────────
  const baseFile = resolve(workDir, "base.mp4");
  if (segFiles.length === 1) {
    runOrPrint(["-y", "-loglevel", "error", "-i", segFiles[0], "-c", "copy", baseFile], "底片（单段直接复制）");
  } else {
    const listFile = resolve(workDir, "concat.txt");
    writeFileSync(listFile, segFiles.map((f) => `file '${q(f)}'`).join("\n") + "\n", "utf-8");
    runOrPrint(
      ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", listFile, "-c:v", "libx264", "-preset", "veryfast", "-crf", String(crf), "-pix_fmt", "yuv420p", baseFile],
      `拼接 ${segFiles.length} 段`,
    );
  }

  // ── ③ 叠加 / 混音 / 字幕 ──────────────────────────────────────────
  const inputs = ["-i", baseFile];
  const filters = [];
  let vLabel = "0:v";
  let inputIndex = 1;

  // 画面先于片长结束时（片尾卡/结束字幕的尾巴），冻结末帧补足画面 —— 否则输出视频流会
  // 提前断掉，音频还在走，播放器上就是"黑屏但还有声音"
  const pictureEndMs = Math.max(
    0,
    ...plan.videoSegments.map((s) => s.atMs + s.durMs),
    ...plan.overlays.map((o) => o.atMs + o.durMs),
  );
  const tailMs = Math.round(plan.durationMs - pictureEndMs);
  if (tailMs > 60) {
    filters.push(`[0:v]tpad=stop_mode=clone:stop_duration=${seconds(tailMs)}[vtail]`);
    vLabel = "vtail";
  }

  // 画面淡入/淡出（fade 必须在文字层之前：片尾卡要压在已经黑掉的画面上）
  const fade = plan.fade ?? {};
  if (fade.inMs > 0 || fade.outDurMs > 0) {
    const parts = [`fade=t=in:st=0:d=${seconds(Math.max(1, fade.inMs))}`];
    if (fade.outDurMs > 0) parts.push(`fade=t=out:st=${seconds(fade.outAtMs)}:d=${seconds(fade.outDurMs)}`);
    filters.push(`[${vLabel}]${parts.join(",")}[vfade]`);
    vLabel = "vfade";
  }

  for (const [i, ov] of plan.overlays.entries()) {
    inputs.push("-i", ov.absPath);
    const w = ov.width ?? Math.round(width / 4);
    const x = ov.x ?? width - w - 48;
    const y = ov.y ?? height - Math.round((w * (ov.source?.height ?? 9)) / (ov.source?.width ?? 16)) - 48;
    filters.push(
      `[${inputIndex}:v]trim=start=${seconds(ov.inMs)}:end=${seconds(ov.outMs)},setpts=PTS-STARTPTS+${seconds(ov.atMs)}/TB,scale=${w}:-2,setsar=1[ov${i}]`,
    );
    filters.push(
      `[${vLabel}][ov${i}]overlay=${x}:${y}:enable='between(t,${seconds(ov.atMs)},${seconds(ov.atMs + ov.durMs)})'[v${i}]`,
    );
    vLabel = `v${i}`;
    inputIndex += 1;
  }

  // 文字层：标题卡（默认整块居中）+ 字幕（默认底部居中、描边加底）走同一条 drawtext 链。
  // 多行写法：文本里的 \n 拆成多条 drawtext 各自定位（drawtext 不认换行符）
  const textLayers = [
    ...(plan.titles ?? []).map((t) => ({
      ...t,
      anchor: "center",
      mono: t.mono === true,
      box: t.box === true,
      border: 0,
      marginV: 0,
    })),
    ...plan.subtitles.map((s) => ({
      ...s,
      anchor: "bottom",
      mono: false,
      box: true,
      border: 2,
      size: s.size ?? Math.round(height * 0.05), // 1080p → 54px
      color: "#eef4f8",
      marginV: Math.round(height * 0.06),
    })),
  ];
  for (const [i, t] of textLayers.entries()) {
    const lines = String(t.text).split("\n");
    const lineH = Math.round(t.size * 1.3);
    // Consolas 这类编程等宽字体没有 CJK 字形，中文会渲成豆腐块 —— 含中文的 mono 行回落中文字体
    const wantsMono = t.mono === true;
    const hasCjk = /[\u3000-\u9fff\uff00-\uffef]/.test(String(t.text));
    const font = wantsMono && !hasCjk ? FONT_MONO : FONT_TITLE;
    if (wantsMono && hasCjk) console.warn(`[render] 文字层 ${t.clipId} 标了 mono 但含中文，已回落中文字体`);
    const layer = { ...t, lineCount: lines.length };
    lines.forEach((line, li) => {
      const outLabel = `t${i}${li}`;
      filters.push(textLayerFilter(vLabel, outLabel, { ...layer, text: line }, li, lineH, font));
      vLabel = outLabel;
    });
  }

  // 放大镜：从原片裁一块放大 + 描边，按时间出现（讲关键帧时把观众的视线按过去）
  // 注意时刻换算：z.atMs 是**片内时间线时刻**，取源要用 inMs + z.atMs × speed（变速片不能直接拿 atMs 去 seek）
  for (const [i, clip] of plan.videoSegments.filter((c) => c.zoom).entries()) {
    const z = clip.zoom;
    const speed = clip.speed ?? 1;
    const srcAtMs = clip.inMs + Math.round(z.atMs * speed);
    const srcDurMs = Math.round(z.durationMs * speed);
    inputs.push("-ss", seconds(srcAtMs), "-t", seconds(srcDurMs), "-i", clip.absPath);
    const srcIdx = inputIndex;
    inputIndex += 1;
    const outW = z.outW ?? 720;
    filters.push(
      `[${srcIdx}:v]crop=${z.w}:${z.h}:${z.x}:${z.y},scale=${outW}:${Math.round((outW * z.h) / z.w)},setsar=1,` +
        `drawbox=x=0:y=0:w=iw:h=ih:color=${z.border ?? "0xffb066"}@0.9:t=4[zm${i}]`,
    );
    filters.push(
      `[${vLabel}][zm${i}]overlay=${z.atX ?? "(W-w)/2"}:${z.atY ?? "(H-h)/2"}:enable='between(t,${seconds(clip.atMs + z.atMs)},${seconds(clip.atMs + z.atMs + z.durationMs)})'[vz${i}]`,
    );
    vLabel = `vz${i}`;
  }

  const audioLabels = [];
  for (const [i, clip] of plan.audio.entries()) {
    const needsLoop = clip.loop === true;
    if (needsLoop) inputs.push("-stream_loop", "-1");
    inputs.push("-i", clip.absPath);
    const chain = [
      `atrim=start=${seconds(clip.inMs)}:end=${seconds(needsLoop ? clip.inMs + Math.min(clip.durMs, plan.durationMs) : clip.outMs)}`,
      "asetpts=PTS-STARTPTS",
      `volume=${clip.gain}`,
    ];
    if (clip.fadeInMs > 0) chain.push(`afade=t=in:st=0:d=${seconds(clip.fadeInMs)}`);
    if (clip.fadeOutMs > 0) {
      const fadeStart = Math.max(0, clip.durMs - clip.fadeOutMs) / 1000;
      chain.push(`afade=t=out:st=${fadeStart.toFixed(3)}:d=${seconds(clip.fadeOutMs)}`);
    }
    if (clip.speed && clip.speed !== 1) {
      // atempo 单次只接受 0.5–2.0，超出就串联两段
      let remain = clip.speed;
      while (remain > 2.0) { chain.push("atempo=2.0"); remain /= 2; }
      while (remain < 0.5) { chain.push("atempo=0.5"); remain /= 0.5; }
      chain.push(`atempo=${remain.toFixed(3)}`);
    }
    if (clip.atMs > 0) chain.push(`adelay=${clip.atMs}|${clip.atMs}`);
    chain.push(`aresample=${sampleRate}`, `aformat=channel_layouts=${channels === 2 ? "stereo" : "mono"}`);
    const label = `a${i}`;
    filters.push(`[${inputIndex}:a]${chain.join(",")}[${label}]`);
    audioLabels.push(label);
    inputIndex += 1;
  }

  if (audioLabels.length > 1) {
    filters.push(`${audioLabels.map((l) => `[${l}]`).join("")}amix=inputs=${audioLabels.length}:normalize=0:duration=longest[mixed]`);
  }
  const audioOut = audioLabels.length > 1 ? "mixed" : audioLabels[0];

  const argv = [
    "-y", "-loglevel", "error",
    ...inputs,
    "-filter_complex", filters.join(";"),
    "-map", `[${vLabel}]`,
    ...(audioOut ? ["-map", `[${audioOut}]`] : ["-an"]),
    "-t", seconds(plan.durationMs),
    "-c:v", "libx264", "-preset", "medium", "-crf", String(crf), "-pix_fmt", "yuv420p",
    ...(audioOut ? ["-c:a", "aac", "-ar", String(sampleRate), "-ac", String(channels)] : []),
    "-movflags", "+faststart",
    outPath,
  ];
  if (filters.length > 0 || audioOut || (plan.titles ?? []).length > 0) {
    runOrPrint(argv, `叠加/混音/字幕 → ${basename(outPath)}`);
  } else {
    // 既无叠加也无音频：底片就是成片，但仍按计划时长与参数落盘
    runOrPrint(["-y", "-loglevel", "error", "-i", baseFile, "-t", seconds(plan.durationMs), "-c:v", "libx264", "-crf", String(crf), "-pix_fmt", "yuv420p", outPath], `成片 → ${basename(outPath)}`);
  }

  return { outPath, workDir, commands };
}

const isCli = process.argv[1] && resolve(process.argv[1]).endsWith("render.mjs");
if (isCli) {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--"));
  if (!file) {
    console.error("用法: node kit/edit/render.mjs <plan.json> --out out/film.mp4 [--dry-run] [--work dir]");
    process.exit(2);
  }
  const flag = (name, fallback) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
  };
  const { readFileSync } = await import("node:fs");
  const plan = JSON.parse(readFileSync(resolve(file), "utf-8"));
  const result = renderTimeline(plan, {
    outPath: flag("out", "out/film.mp4"),
    workDir: flag("work", "out/edit-work"),
    dryRun: args.includes("--dry-run"),
  });
  if (args.includes("--dry-run")) {
    console.log(`\n[render:dry] 共 ${result.commands.length} 条命令（未执行）`);
  } else {
    console.log(`[render] 完成：${result.outPath}`);
  }
}

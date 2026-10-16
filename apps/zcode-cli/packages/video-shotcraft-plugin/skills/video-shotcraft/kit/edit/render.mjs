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
import { GRADE_PRESETS as GRADE_FILTERS } from "./presets.mjs";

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
 * 文字层最后画（压在所有叠加之上），保证永远可读。
 * 入场动画：x/y/alpha 都是逐帧表达式，滑入用"基准位置 + 偏移×(1−缓动)"，
 * 淡入淡出用 alpha 乘积；stagger 让多行依次进场，不是一个整块蹦出来。
 */
function textLayerFilter(label, outLabel, t, li, lineH, font) {
  const startSec = seconds(t.atMs + li * (t.staggerMs ?? 0));
  const endSec = seconds(t.atMs + t.durationMs);
  const anim = t.anim ?? null;
  const ease = (() => {
    const p = `min(1,max(0,(t-${startSec})/0.45))`;
    return `(${p}*${p}*(3-2*${p}))`;
  })();
  const baseY =
    t.y === null || t.y === undefined
      ? t.anchor === "bottom"
        ? `h-${t.marginV}-${t.lineCount * lineH}`
        : `(h-${t.lineCount * lineH})/2`
      : typeof t.y === "number"
        ? String(t.y)
        : `(${t.y})`;
  const baseX = t.x === null || t.x === undefined ? "(w-text_w)/2" : typeof t.x === "number" ? String(t.x) : `(${t.x})`;
  const yBase = `${baseY}+${li * lineH}`;
  const off = t.animOffset ?? 42;
  let yExpr = yBase;
  let xExpr = baseX;
  if (anim === "slideUp" || anim === "rise") yExpr = `${yBase}+${off}*(1-${ease})`;
  if (anim === "slideDown") yExpr = `${yBase}-${off}*(1-${ease})`;
  if (anim === "slideLeft") xExpr = `${baseX}+${off}*(1-${ease})`;
  if (anim === "slideRight") xExpr = `${baseX}-${off}*(1-${ease})`;
  const alphaIn = anim ? `min(1,max(0,(t-${startSec})/0.3))` : "1";
  const alphaOut = `min(1,max(0,(${endSec}-t)/0.28))`;
  // x/y 一旦是表达式就必须加引号：min(1,max(0,…)) 里的逗号在滤镜语法里是参数分隔符
  const qExpr = (v) => (/^[\d.]+$/.test(v) ? v : `'${v}'`);
  const opts = [
    `fontfile='${font}'`,
    `text='${dtText(t.text)}'`,
    `fontsize=${t.size}`,
    `fontcolor=${t.color}`,
    `x=${qExpr(xExpr)}`,
    `y=${qExpr(yExpr)}`,
    `alpha='(${alphaIn})*(${alphaOut})'`,
    `enable='between(t,${startSec},${endSec})'`,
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
  // 每段在这里统一规格（分辨率/帧率/SAR/像素格式），并施加"段级"处理：
  // 裁切 → Ken Burns（图片推拉）→ 定格 → 倒放 → 变速 → 调色覆盖 → 填满画布
  const segFiles = plan.videoSegments.map((seg, i) => {
    const file = resolve(workDir, `seg-${String(i).padStart(2, "0")}.mp4`);
    const durSec = (seg.durMs - (seg.freezeDurMs || 0)) / 1000;
    const pre = [];
    if (seg.crop) {
      const cw = Math.round(Number(seg.crop.w) / 2) * 2;
      const ch = Math.round(Number(seg.crop.h) / 2) * 2;
      pre.push(`crop=${cw}:${ch}:${Math.round(Number(seg.crop.x ?? 0))}:${Math.round(Number(seg.crop.y ?? 0))}`);
    }
    const post = [];
    if (seg.reverse) post.push("reverse");
    if (seg.speed && seg.speed !== 1) post.push(`setpts=PTS/${seg.speed}`);
    if (seg.grade) post.push(GRADE_FILTERS[seg.grade] ?? "");
    post.push(`fps=${fps}`, "format=yuv420p");
    const tail = post.filter(Boolean).join(",");

    if (seg.freezeAtMs !== null && seg.freezeAtMs !== undefined) {
      // 定格：把该段切成 [前][停住的一小段克隆][后] 再拼起来
      const f = seconds(seg.freezeAtMs);
      const span = seconds(Math.min(seg.freezeAtMs + 60, seg.outMs - seg.inMs));
      const graph =
        `[0:v]trim=start=0:end=${f},setpts=PTS-STARTPTS[fa];` +
        `[0:v]trim=start=${f}:end=${span},setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=${seconds(seg.freezeDurMs)}[fb];` +
        `[0:v]trim=start=${span},setpts=PTS-STARTPTS[fc];` +
        `[fa][fb][fc]concat=n=3:v=1:a=0[fc0];[fc0]${[...pre, fitFilter(seg.fit, width, height), tail].join(",")}[vout]`;
      runOrPrint(
        ["-y", "-loglevel", "error", "-ss", seconds(seg.inMs), "-to", seconds(seg.outMs), "-i", seg.absPath, "-an",
          "-filter_complex", graph, "-map", "[vout]", "-c:v", "libx264", "-preset", "veryfast", "-crf", String(crf), file],
        `归一化片段 ${seg.clipId}（含定格）`,
      );
      return file;
    }

    if (seg.image) {
      // 图片：-loop 1 造出时长；Ken Burns 用 zoompan（d=1 逐帧推进 on，z/x/y 都是表达式）
      const kb = seg.kenburns ?? {};
      const zFrom = Number(kb.zoomFrom ?? 1.0);
      const zTo = Number(kb.zoomTo ?? Math.max(1.06, zFrom));
      const total = Math.max(1, Math.round(durSec * fps));
      const px = (from, to) => `(${Number(from ?? 0.5)}+(${Number(to ?? from ?? 0.5)}-${Number(from ?? 0.5)})*on/${total})`;
      const kbFilter =
        `zoompan=z='${zFrom}+(${zTo}-${zFrom})*on/${total}':` +
        `x='(iw-iw/zoom)*${px(kb.fromX, kb.toX)}':y='(ih-ih/zoom)*${px(kb.fromY, kb.toY)}':` +
        `d=1:s=${width}x${height}:fps=${fps}`;
      const chain = [pre, kbFilter, tail].flat().filter(Boolean).join(",");
      runOrPrint(
        ["-y", "-loglevel", "error", "-loop", "1", "-t", durSec.toFixed(3), "-i", seg.absPath, "-an",
          "-vf", chain, "-c:v", "libx264", "-preset", "veryfast", "-crf", String(crf), file],
        `归一化片段 ${seg.clipId}（图片${kb.zoomTo || kb.toX !== undefined ? " + Ken Burns" : ""}）`,
      );
      return file;
    }

    runOrPrint(
      [
        "-y", "-loglevel", "error",
        "-ss", seconds(seg.inMs), "-to", seconds(seg.outMs), "-i", seg.absPath,
        "-an",
        "-vf", [...pre, fitFilter(seg.fit, width, height), tail].filter(Boolean).join(","),
        "-c:v", "libx264", "-preset", "veryfast", "-crf", String(crf),
        file,
      ],
      `归一化片段 ${seg.clipId}`,
    );
    return file;
  });

  // ── ② 底片 ────────────────────────────────────────────────────────
  // 无转场：concat demuxer 拼成 base.mp4（一次编码，快）
  // 有转场：各段必须是独立输入，走 xfade 链（转场期间两段重叠，落点由 compile 重算）
  const inputs = [];
  const filters = [];
  let vLabel;
  let inputIndex;
  if (plan.videoSegments.some((s) => s.transition)) {
    for (const file of segFiles) inputs.push("-i", file);
    inputIndex = segFiles.length;
    vLabel = "0:v";
    for (let i = 1; i < plan.videoSegments.length; i += 1) {
      const prev = plan.videoSegments[i - 1];
      const seg = plan.videoSegments[i];
      const x = seg.transition ? seg.transition.durationMs / 1000 : 0;
      const out = `vx${i}`;
      if (x > 0) {
        const offset = Math.max(0, (prev.atMs + prev.durMs) / 1000 - x);
        filters.push(
          `[${vLabel}][${i}:v]xfade=transition=${seg.transition.type}:duration=${x.toFixed(3)}:offset=${offset.toFixed(3)}[${out}]`,
        );
      } else {
        filters.push(`[${vLabel}][${i}:v]concat=n=2:v=1:a=0[${out}]`);
      }
      vLabel = out;
    }
  } else {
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
    inputs.push("-i", baseFile);
    inputIndex = 1;
    vLabel = "0:v";
  }

  // ── ③ 画面包装 → 图形层 → 叠加 → 文字 ─────────────────────────────
  // 画面先于片长结束时（片尾卡/结束字幕的尾巴），冻结末帧补足画面 —— 否则输出视频流会
  // 提前断掉，音频还在走，播放器上就是"黑屏但还有声音"
  const pictureEndMs = Math.max(
    0,
    ...plan.videoSegments.map((s) => s.atMs + s.durMs),
    ...plan.overlays.map((o) => o.atMs + o.durMs),
  );
  const tailMs = Math.round(plan.durationMs - pictureEndMs);
  if (tailMs > 60) {
    filters.push(`[${vLabel}]tpad=stop_mode=clone:stop_duration=${seconds(tailMs)}[vtail]`);
    vLabel = "vtail";
  }

  // 画面淡入/淡出（fade 在文字层之前：片尾卡要压在已经黑掉的画面上）
  const fade = plan.fade ?? {};
  if (fade.inMs > 0 || fade.outDurMs > 0) {
    const parts = [`fade=t=in:st=0:d=${seconds(Math.max(1, fade.inMs))}`];
    if (fade.outDurMs > 0) parts.push(`fade=t=out:st=${seconds(fade.outAtMs)}:d=${seconds(fade.outDurMs)}`);
    filters.push(`[${vLabel}]${parts.join(",")}[vfade]`);
    vLabel = "vfade";
  }

  // 调色（预设串由 compile 解析进计划，渲染器不重复维护一份表）
  if (plan.gradeFilter) {
    filters.push(`[${vLabel}]${plan.gradeFilter}[vgrade]`);
    vLabel = "vgrade";
  }

  // 画面包装：泛光（模糊后 screen 叠回，出光晕）→ 暗角 → 颗粒
  const finish = plan.finish ?? {};
  if (finish.bloom > 0) {
    const b = Math.min(1, Math.max(0, finish.bloom));
    filters.push(
      `[${vLabel}]split[blA][blB];[blB]gblur=sigma=${Math.round(6 + 22 * b)},eq=brightness=${(0.02 + 0.06 * b).toFixed(3)}[blC];` +
        `[blA][blC]blend=all_mode=screen:all_opacity=${(0.25 + 0.45 * b).toFixed(2)}[vbloom]`,
    );
    vLabel = "vbloom";
  }
  if (finish.vignette > 0) {
    // PI/5 是默认强度；数值越大暗角越轻（角度越大越柔和）
    const angle = (Math.PI / (2.2 + 3.6 * Math.min(1, finish.vignette))).toFixed(4);
    filters.push(`[${vLabel}]vignette=angle=${angle}[vvig]`);
    vLabel = "vvig";
  }
  if (finish.grain > 0) {
    filters.push(`[${vLabel}]noise=alls=${Math.round(3 + 14 * Math.min(1, finish.grain))}:allf=t+u[vgrain]`);
    vLabel = "vgrain";
  }

  // 图形层：细线/色块（章节分隔线、进度条），可随 t 生长
  for (const [i, d] of (plan.draws ?? []).entries()) {
    const thickness = Math.max(1, Math.round(d.thickness));
    const boxW = d.shape === "box" ? (d.w ?? Math.round(width * 0.28)) : (d.w ?? Math.round(width * 0.28));
    const boxH = d.shape === "box" ? (d.h ?? Math.round(height * 0.12)) : thickness;
    const x = d.x ?? 0;
    const y = d.y ?? Math.round(height * 0.86);
    const growMs = Math.min(d.durationMs, d.growMs ?? 700);
    const wExpr = d.grow ? `'${boxW}*min(1,max(0,(t-${seconds(d.atMs)})/${seconds(growMs)}))'` : String(boxW);
    filters.push(
      `[${vLabel}]drawbox=x=${x}:y=${y}:w=${wExpr}:h=${boxH}:color=${d.color}@${d.opacity}:t=fill:` +
        `enable='between(t,${seconds(d.atMs)},${seconds(d.atMs + d.durationMs)})'[d${i}]`,
    );
    vLabel = `d${i}`;
  }

  // 叠加层（画中画 / 分屏网格 / 双重曝光 / 水印 logo）：给 height 就按精确框 cover 裁切；
  // opacity < 1 做半透明叠影（双重曝光就是两段各半透明地压在一起）；
  // 图片叠加（PNG logo/水印）用 -loop 1 造时长，并保留 alpha 通道
  for (const [i, ov] of plan.overlays.entries()) {
    const boxW = ov.width ?? Math.round(width / 4);
    const boxH = ov.height ?? null;
    const ovDurSec = Math.max(0.1, ov.durMs / 1000);
    if (ov.image) {
      inputs.push("-loop", "1", "-t", ovDurSec.toFixed(3), "-i", ov.absPath);
    } else {
      inputs.push("-i", ov.absPath);
    }
    const x = ov.x ?? width - boxW - 48;
    const y = ov.y ?? (boxH ? height - boxH - 48 : height - Math.round((boxW * (ov.source?.height ?? 9)) / (ov.source?.width ?? 16)) - 48);
    const scale = boxH
      ? `scale=${boxW}:${boxH}:force_original_aspect_ratio=increase,crop=${boxW}:${boxH}`
      : `scale=${boxW}:-2`;
    const alpha = Math.min(1, Math.max(0.02, Number(ov.opacity ?? 1)));
    const timeShift = ov.image
      ? `setpts=PTS-STARTPTS+${seconds(ov.atMs)}/TB`
      : `trim=start=${seconds(ov.inMs)}:end=${seconds(ov.outMs)},setpts=PTS-STARTPTS+${seconds(ov.atMs)}/TB`;
    filters.push(
      `[${inputIndex}:v]${timeShift},${scale},setsar=1,format=yuva420p,colorchannelmixer=aa=${alpha.toFixed(3)}[ov${i}]`,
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
      border: t.border ?? 0,
      marginV: 0,
      staggerMs: Math.round((t.stagger ?? 0) * 1000),
    })),
    ...plan.subtitles.map((s) => ({
      ...s,
      anchor: "bottom",
      mono: false,
      box: true,
      border: 2,
      staggerMs: 0,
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
  const duckLabels = []; // 标了 duck 的音轨（通常只有音乐）：被人声总线侧链压下去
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
    if (clip.duck === true) duckLabels.push(label);
    else audioLabels.push(label);
    inputIndex += 1;
  }

  const mixOf = (labels, out) => {
    if (labels.length === 0) return null;
    if (labels.length === 1) return labels[0];
    filters.push(`${labels.map((l) => `[${l}]`).join("")}amix=inputs=${labels.length}:normalize=0:duration=longest[${out}]`);
    return out;
  };
  const mainBus = mixOf(audioLabels, "mixmain");
  const duckBus = mixOf(duckLabels, "mixduck");
  let audioOut;
  if (mainBus && duckBus) {
    // 人声闪避：音乐（duck 轨）用其它音轨的总线做侧链，说话时自动让位，说完再回来。
    // 主总线要同时喂给"侧链"和"最终混合"，滤镜图里一个输出标签只能被消费一次，必须先 asplit。
    // 默认参数是实测扫出来的：这组压 8.1dB（广播级闪避常见 6–12dB）；
    // 最初的 threshold=0.03/ratio=8 只压 2.2dB，等于没闪避。
    const d = plan.ducking ?? {};
    const params = [
      `threshold=${Number(d.threshold ?? 0.015)}`,
      `ratio=${Number(d.ratio ?? 12)}`,
      `attack=${Number(d.attack ?? 10)}`,
      `release=${Number(d.release ?? 300)}`,
      `level_sc=${Number(d.levelSc ?? 3)}`,
    ].join(":");
    filters.push(`[${mainBus}]asplit=2[mainsplitA][mainsplitB]`);
    filters.push(`[${duckBus}][mainsplitA]sidechaincompress=${params}[duckcomp]`);
    filters.push(`[duckcomp][mainsplitB]amix=inputs=2:normalize=0:duration=longest[mixed]`);
    audioOut = "mixed";
  } else {
    audioOut = mainBus ?? duckBus;
  }

  // 交付响度归一：EBU R128（网络视频常用 -14 LUFS / 真峰 -1.5dB），单遍 loudnorm
  if (audioOut && plan.loudness) {
    const I = Number(plan.loudness.target ?? -14);
    const TP = Number(plan.loudness.truePeak ?? -1.5);
    filters.push(`[${audioOut}]loudnorm=I=${I}:TP=${TP}:LRA=11[ln]`);
    audioOut = "ln";
  }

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

const even = (n) => Math.max(2, Math.round(Number(n) / 2) * 2);

/**
 * 预览模式：把计划里所有"以像素为单位"的排版参数按同一比例缩小。
 * 只缩输出坐标（字号、字卡 y、图形、叠加框、放大镜的 outW/atX/atY）；
 * 放大镜的 crop w/h/x/y 是**源片坐标**，不能跟着缩，否则取错画面。
 */
function scalePlanForPreview(plan, f) {
  const s = (v) => (typeof v === "number" ? Math.max(1, Math.round(v * f)) : v);
  for (const t of plan.titles ?? []) {
    t.size = s(t.size);
    if (typeof t.x === "number") t.x = s(t.x);
    if (typeof t.y === "number") t.y = s(t.y);
    if (t.border) t.border = s(t.border);
  }
  for (const sub of plan.subtitles ?? []) if (sub.size) sub.size = s(sub.size);
  for (const d of plan.draws ?? []) {
    d.x = s(d.x);
    d.y = s(d.y);
    d.w = s(d.w);
    d.h = s(d.h);
    d.thickness = s(d.thickness);
  }
  for (const o of plan.overlays ?? []) {
    o.x = s(o.x);
    o.y = s(o.y);
    o.width = s(o.width);
    o.height = s(o.height);
  }
  for (const seg of plan.videoSegments) {
    if (!seg.zoom) continue;
    seg.zoom.outW = s(seg.zoom.outW);
    if (typeof seg.zoom.atX === "number") seg.zoom.atX = s(seg.zoom.atX);
    if (typeof seg.zoom.atY === "number") seg.zoom.atY = s(seg.zoom.atY);
  }
  return plan;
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
  if (args.includes("--preview")) {
    scalePlanForPreview(plan, 0.5);
    plan.output = { ...plan.output, width: even(plan.output.width * 0.5), height: even(plan.output.height * 0.5), crf: 30 };
    plan.finish = { ...(plan.finish ?? {}), grain: 0 };
    console.log(`[render:preview] 半分辨率预览 ${plan.output.width}x${plan.output.height} crf ${plan.output.crf}（关颗粒）`);
  }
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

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

/** 字幕 → SRT（烧录用；ffmpeg 的 subtitles 滤镜读它） */
function writeSrt(subtitles, file, style) {
  const stamp = (ms) => {
    const total = Math.max(0, ms);
    const h = String(Math.floor(total / 3600000)).padStart(2, "0");
    const m = String(Math.floor((total % 3600000) / 60000)).padStart(2, "0");
    const s = String(Math.floor((total % 60000) / 1000)).padStart(2, "0");
    const msec = String(Math.round(total % 1000)).padStart(3, "0");
    return `${h}:${m}:${s},${msec}`;
  };
  const body = subtitles
    .map((sub, i) => `${i + 1}\n${stamp(sub.atMs)} --> ${stamp(sub.atMs + sub.durationMs)}\n${sub.text}\n`)
    .join("\n");
  writeFileSync(file, body, "utf-8");
  return style;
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
        "-vf", `${fitFilter(seg.fit, width, height)},fps=${fps},format=yuv420p`,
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

  if (plan.subtitles.length) {
    const srt = resolve(workDir, "subs.srt");
    writeSrt(plan.subtitles, srt, null);
    filters.push(
      `[${vLabel}]subtitles='${filterPath(srt)}':force_style='FontName=Microsoft YaHei,FontSize=26,PrimaryColour=&H00F4F1E8,OutlineColour=&HA0000000,BorderStyle=1,Outline=2,Shadow=0,MarginV=64'[vsub]`,
    );
    vLabel = "vsub";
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
  if (filters.length > 0 || audioOut) {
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

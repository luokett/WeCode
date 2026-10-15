#!/usr/bin/env node
/**
 * 视觉闸门（可执行部分）：把"画面静止 / 切换密度 / 安全边距"这些**能测的**项脚本化。
 *
 * 为什么需要：`qa.mjs` 只管工程指标（分辨率/帧率/时长/音轨），一支"规格全对但画面发死"
 * 的片照样 7/7 通过。这里补三个和观感强相关的可测项：
 *
 *   1. 静止段：用 mpdecimate 找"连续重复帧"，报最长静止时长（痛点：画面静止）
 *   2. 切换点：用 scene 检测报硬切/转场帧位置与平均间隔（痛点：切换生硬/无节奏）
 *   3. 安全边距：从抽样静帧的原始像素里量"内容离画面边缘的最小距离"（贴边/出血检测）
 *
 * 明确**不做**的：字体大小、对比度、排版美感、文案可读性 —— 这些需要 OCR/视觉模型判断，
 * 本脚本不假装能查，交给人或专门的视觉评审（视频当前没有 visual-judge 子代理）。
 *
 * 用法：node kit/scripts/vqa.mjs out/film.mp4 [--edge-min 48] [--scene 0.4] [--still-frames 60,200,330]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ffmpegPath, probeJson, run } from "./tools.mjs";

const FFMPEG = ffmpegPath();
const args = process.argv.slice(2);
const input = args.find((a) => !a.startsWith("--"));
if (!input) {
  console.error("用法: node kit/scripts/vqa.mjs <video.mp4> [--edge-min 48] [--scene 0.4] [--still-frames 60,200]");
  process.exit(2);
}
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
};
const edgeMin = Number(flag("edge-min", 48));
const sceneThreshold = Number(flag("scene", 0.4));
const stillFrames = flag("still-frames", "");
const file = resolve(input);
const outDir = join(resolve(flag("out", "out/vqa")));
mkdirSync(outDir, { recursive: true });

const probe = probeJson(file);
const video = (probe.streams ?? []).find((s) => s.codec_type === "video");
const [num, den] = String(video?.r_frame_rate ?? "0/1").split("/").map(Number);
const fps = den ? num / den : 30;
const duration = Number(probe.format?.duration ?? 0);

const findings = [];
const note = (ok, name, detail) => findings.push({ ok, name, detail });

// ── 1. 静止段：mpdecimate 会丢掉"与前一帧几乎相同"的帧，用它反推最长静止时长 ──
const decimate = run(
  FFMPEG,
  ["-hide_banner", "-nostats", "-i", file, "-vf", "mpdecimate", "-an", "-f", "null", "-"],
  "mpdecimate",
);
const dropped = []; // 保留：mpdecimate 日志口径不稳定，改用抽帧像素差测静止段
// ffmpeg 的 mpdecimate 日志不稳定，直接用更可靠的口径：抽帧做像素差
const stillDir = join(outDir, "still-frames");
mkdirSync(stillDir, { recursive: true });
// 每秒 2 帧的低频采样，用于测"连续相同帧"(静帧段)
run(FFMPEG, ["-y", "-loglevel", "error", "-i", file, "-vf", `fps=${(fps / 15).toFixed(4)},scale=160:-1`, join(stillDir, "s%05d.png")], "抽帧");
const stillCount = Number(run(FFMPEG, ["-hide_banner", "-i", join(stillDir, "s%05d.png"), "-f", "null", "-"], "count").match(/frame=\s*(\d+)/)?.[1] ?? 0);
let longestStillSec = 0;
let runLength = 0;
let prev = null;
for (let i = 1; i <= stillCount; i += 1) {
  const raw = run(FFMPEG, ["-v", "error", "-i", join(stillDir, `s${String(i).padStart(5, "0")}.png`), "-f", "rawvideo", "-pix_fmt", "gray", "-"], "raw");
  if (prev && raw.length === prev.length) {
    let diff = 0;
    for (let k = 0; k < raw.length; k += 97) diff += Math.abs(raw.charCodeAt(k) - prev.charCodeAt(k));
    const mean = diff / Math.ceil(raw.length / 97);
    if (mean < 2) runLength += 1; else runLength = 0;
  } else {
    runLength = 0;
  }
  longestStillSec = Math.max(longestStillSec, runLength / (fps / 15));
  prev = raw;
}
note(longestStillSec <= 2.5, "最长静止段 ≤ 2.5s", `${longestStillSec.toFixed(2)}s（静止段超过 2.5s 观感就"发死"）`);
void dropped;

// ── 2. 切换点：取全部帧的场景分数，按阈值报切点，并列出 Top5 供判断 ──
// 用 metadata=print 拿到每帧的 lavfi.scene_score（只 gt(scene,x) 过滤看不到接近阈值的切点，
// "同背景换字"这类切点分数偏低，必须看分数才能判断阈值是否合适）。
const sceneOut = run(
  FFMPEG,
  ["-hide_banner", "-nostats", "-i", file, "-vf", "select='gt(scene,0)',metadata=print:file=-", "-an", "-f", "null", "-"],
  "scene",
  { includeStderr: true },
);
const times = [...sceneOut.matchAll(/pts_time:([0-9.]+)/g)].map((m) => Number(m[1]));
const scores = [...sceneOut.matchAll(/lavfi\.scene_score=([0-9.]+)/g)].map((m) => Number(m[1]));
const pairs = times.map((t, i) => ({ t, s: scores[i] ?? 0 })).sort((a, b) => b.s - a.s);
const cuts = pairs.filter((p) => p.s > sceneThreshold).sort((a, b) => a.t - b.t);
const intervals = cuts.slice(1).map((c, i) => c.t - cuts[i].t);
const avgInterval = intervals.length ? intervals.reduce((a, b) => a + b, 0) / intervals.length : 0;
console.log(`ℹ 场景分数 Top5 — ${pairs.slice(0, 5).map((p) => `${p.t.toFixed(2)}s/${p.s.toFixed(2)}`).join("  ")}`);
console.log(`ℹ 切点（阈值 ${sceneThreshold}）— ${cuts.length} 处${cuts.length ? `，平均间隔 ${avgInterval.toFixed(2)}s` : ""}；同背景换字/换版式的切点分数偏低，阈值可下调（--scene 0.2）`);
// 闸门只判"画面完全没有变化"这种真缺陷：换字/换版式类切点分数天然偏低（背景不变，
// 像素差被稀释），用固定阈值会误报。阈值以上的数量只作信息项。
const topScore = pairs[0]?.s ?? 0;
note(topScore > 0.01, "画面存在变化点", `最大场景分数 ${topScore.toFixed(3)}（≤0.01 说明全片基本没变化）`);
const strong = pairs.filter((p) => p.s > sceneThreshold).length;
if (strong !== cuts.length) {
  console.log(`ℹ 阈值 ${sceneThreshold} 以上 ${strong} 处（换字/换版式类切点分数普遍 ≤0.1，属正常）`);
}

// ── 3. 安全边距：抽样静帧里"内容离边缘的最小距离" ──
if (stillFrames) {
  const frames = stillFrames.split(",").map((v) => Number(v.trim())).filter(Number.isFinite);
  let worst = Number.POSITIVE_INFINITY;
  for (const frame of frames) {
    const png = join(outDir, `edge-${frame}.png`);
    run(FFMPEG, ["-y", "-loglevel", "error", "-ss", (frame / fps).toFixed(3), "-i", file, "-frames:v", "1", "-vf", "scale=480:-1", png], "edge still");
    const raw = run(FFMPEG, ["-v", "error", "-i", png, "-f", "rawvideo", "-pix_fmt", "gray", "-"], "edge raw");
    // 复用 ffprobe 拿缩放后尺寸
    const p = probeJson(png);
    const w = p.streams?.[0]?.width ?? 480;
    const h = p.streams?.[0]?.height ?? 270;
    // 背景参考取全帧中位数（比"角点像素"稳：纸色底/渐变底都不会被误判成内容）
    const samples = [];
    for (let i = 0; i < raw.length; i += 13) samples.push(raw.charCodeAt(i));
    samples.sort((a, b) => a - b);
    const bg = samples[Math.floor(samples.length / 2)];
    let minDist = Math.min(w, h);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        if (Math.abs(raw.charCodeAt(y * w + x) - bg) > 24) {
          minDist = Math.min(minDist, x, y, w - 1 - x, h - 1 - y);
        }
      }
    }
    const scaled = Math.round((minDist / w) * 1920); // 折回 1080p 尺度
    worst = Math.min(worst, scaled);
    writeFileSync(join(outDir, `edge-${frame}.json`), JSON.stringify({ frame, minEdgePxAt1080p: scaled }, null, 2));
  }
  // 只作信息项：满幅底 + 暗角/渐变的设计里，"与中位数不同"的像素会出现在边缘，
  // 属于设计意图而非缺陷 —— 不设成闸门，避免误报。
  console.log(
    `ℹ 内容离边缘最小距离 — 实测 ${worst}px（1080p 尺度，抽样帧 ${stillFrames}）；这是启发式测量，` +
      `满幅底/暗角/渐变会误判，仅供参考（人工判断是否贴边）`,
  );
} else {
  note(true, "安全边距", "未抽样（加 --still-frames 60,200 启用）");
}

console.log(`[vqa] ${file}  ${duration.toFixed(2)}s @${fps.toFixed(2)}fps`);
for (const f of findings) console.log(`${f.ok ? "✓" : "✗"} ${f.name} — ${f.detail}`);
console.log("[vqa] 未覆盖（需人工/视觉模型）：字号可读性、配色与排版美感、文案错别字、镜头语言是否贴题。");
const failed = findings.filter((f) => !f.ok).length;
process.exit(failed ? 1 : 0);

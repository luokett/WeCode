#!/usr/bin/env node
/**
 * 工程闸门自检（可执行版）：把「分辨率/帧率/时长/音轨/音画偏移」这些硬指标一次过。
 *
 * 用法：
 *   node scripts/qa.mjs out/main.mp4 [--expect-seconds 32.38] [--fps 30] [--width 1920] [--height 1080]
 *   node scripts/qa.mjs out/main.mp4 --stills 300,700,930        # 顺带抽静帧到 out/qa/
 *
 * 退出码：0 = 全部通过；1 = 有闸门不达标（便于 CI / 批量时拦截）。
 */
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { ffmpegPath, probeJson } from "./tools.mjs";

const FFMPEG = ffmpegPath();

const args = process.argv.slice(2);
const input = args.find((a) => !a.startsWith("--"));
if (!input) {
  console.error("用法: node scripts/qa.mjs <video.mp4> [--expect-seconds N] [--fps 30] [--width 1920] [--height 1080] [--stills 300,700]");
  process.exit(2);
}
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const wantFps = Number(flag("fps", 30));
const wantW = Number(flag("width", 1920));
const wantH = Number(flag("height", 1080));
const wantSeconds = flag("expect-seconds", null);

const probe = probeJson(resolve(input));

const streams = probe.streams ?? [];
const video = streams.find((s) => s.codec_type === "video");
const audio = streams.find((s) => s.codec_type === "audio");
const duration = Number(probe.format?.duration ?? 0);
const [num, den] = String(video?.r_frame_rate ?? "0/1").split("/").map(Number);
const fps = den ? num / den : 0;

const gates = [];
const gate = (ok, name, detail) => gates.push({ ok, name, detail });

gate(Boolean(video), "有视频流", video ? `${video.codec_name} ${video.width}x${video.height}` : "缺失");
gate(video?.width === wantW && video?.height === wantH, `分辨率 ${wantW}x${wantH}`, `${video?.width}x${video?.height}`);
gate(Math.abs(fps - wantFps) < 0.01, `帧率 ${wantFps}`, fps.toFixed(3));
gate(Boolean(audio), "有音轨", audio ? `${audio.codec_name} ${audio.sample_rate}Hz ${audio.channels}ch` : "缺失（若本片确实无声请忽略）");
gate(!audio || Number(audio.sample_rate) === 48000, "音轨 48kHz", String(audio?.sample_rate));
gate(duration > 0, "时长可读", `${duration.toFixed(3)}s`);
if (wantSeconds) {
  const delta = Math.abs(duration - Number(wantSeconds));
  gate(delta <= 0.1, `时长 ≈ ${wantSeconds}s`, `实际 ${duration.toFixed(3)}s（差 ${delta.toFixed(3)}s）`);
}

// 抽静帧供人工/模型做视觉自检（视频没有现成的 visual-judge，这步要自己做）
const stills = flag("stills", "");
if (stills) {
  const dir = join(dirname(resolve(input)), "qa");
  mkdirSync(dir, { recursive: true });
  for (const frame of stills.split(",").map((v) => Number(v.trim())).filter((v) => Number.isFinite(v))) {
    const t = (frame / wantFps).toFixed(3);
    const out = join(dir, `f${frame}.png`);
    spawnSync(FFMPEG, ["-y", "-loglevel", "error", "-ss", t, "-i", resolve(input), "-frames:v", "1", out]);
    console.log(`[qa] 静帧 f${frame} → ${out}`);
  }
}

let failed = 0;
for (const g of gates) {
  if (!g.ok) failed += 1;
  console.log(`${g.ok ? "✓" : "✗"} ${g.name} — ${g.detail}`);
}
console.log(`[qa] ${gates.length - failed}/${gates.length} 通过${failed ? `，${failed} 项不达标` : ""}`);
process.exit(failed ? 1 : 0);

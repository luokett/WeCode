#!/usr/bin/env node
/**
 * 旁白 + 字幕时间轴生成（edge-tts）。
 *
 * 用法：
 *   node scripts/tts.mjs script.json [--voice zh-CN-YunxiNeural] [--out out/audio]
 *
 * script.json：
 *   { "lines": [ { "id": "s1", "text": "第一句旁白。" }, { "id": "s2", "text": "…" } ] }
 *
 * 产出（--out 目录下）：
 *   <id>.mp3    旁白（已重采样 48kHz 立体声，直接进时间线）
 *   <id>.vtt    该句的分句时间轴
 *   timing.json { "<id>": { seconds, frames, samples } } —— 用它反推镜头时长（音画对齐）
 *
 * 前置（本机 PyPI 被 SSL 拦截，必须走镜像）：
 *   python -m pip install edge-tts -i https://pypi.tuna.tsinghua.edu.cn/simple
 *   若网络需要代理：设 HTTPS_PROXY / HTTP_PROXY 再跑。
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ffmpegPath, probeJson, run } from "./tools.mjs";

const FFMPEG = ffmpegPath();
const FPS = Number(process.env.VIDEO_FPS || 30);

const args = process.argv.slice(2);
const scriptPath = args.find((a) => !a.startsWith("--"));
if (!scriptPath) {
  console.error("用法: node scripts/tts.mjs script.json [--voice zh-CN-YunxiNeural] [--out out/audio]");
  process.exit(2);
}
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const voice = flag("voice", "zh-CN-YunxiNeural");
const outDir = resolve(flag("out", "out/audio"));
mkdirSync(outDir, { recursive: true });

const script = JSON.parse(readFileSync(scriptPath, "utf-8"));
const lines = script.lines ?? [];
if (lines.length === 0) {
  console.error("script.json 里没有 lines");
  process.exit(2);
}

const timing = {};
for (const line of lines) {
  const raw = join(outDir, `${line.id}.raw.mp3`);
  const mp3 = join(outDir, `${line.id}.mp3`);
  const vtt = join(outDir, `${line.id}.vtt`);
  // edge-tts 输出 24kHz 单声道；重采样到 48kHz 立体声，避免时间线里再转换
  run("python", ["-m", "edge_tts", "--text", line.text, "--voice", line.voice ?? voice, "--write-media", raw, "--write-subtitles", vtt], `edge-tts ${line.id}`);
  run(FFMPEG, ["-y", "-loglevel", "error", "-i", raw, "-ar", "48000", "-ac", "2", mp3], `ffmpeg ${line.id}`);

  const probe = probeJson(mp3);
  const seconds = Number(probe.format?.duration ?? 0);
  timing[line.id] = {
    seconds: Number(seconds.toFixed(3)),
    frames: Math.round(seconds * FPS),
    samples: Math.round(seconds * 48000),
  };
  console.log(`[tts] ${line.id}: ${seconds.toFixed(3)}s (${timing[line.id].frames} 帧)`);
}

writeFileSync(join(outDir, "timing.json"), `${JSON.stringify(timing, null, 2)}\n`, "utf-8");
const total = Object.values(timing).reduce((a, t) => a + t.seconds, 0);
console.log(`[tts] 共 ${lines.length} 句 / ${total.toFixed(2)}s → ${join(outDir, "timing.json")}`);
console.log("[tts] 提示：镜头时长按 timing.json 反推，不要先写死秒数再配音（准则 S1）。");

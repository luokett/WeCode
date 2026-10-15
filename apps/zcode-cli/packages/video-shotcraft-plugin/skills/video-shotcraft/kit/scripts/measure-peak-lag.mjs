#!/usr/bin/env node
/**
 * 实测音效的「峰值滞后」：文件头 → 最响那一下 的帧数（在给定 fps 下）。
 *
 * 为什么必须实测：`pinSfx` 按峰值钉帧（from = 峰值帧 − PEAK_LAG − OUTPUT_OFFSET），
 * PEAK_LAG 估错就等于没钉——impact-cine-big 那次按文件头对齐，把最强一击整个截掉了。
 *
 * 做法：解成单声道 PCM，逐窗口算 RMS，取最大 RMS 窗口的中心作为峰值位置，
 * 换算成帧。窗口越长越稳（鼓点/撞击类用 10ms 窗）。
 *
 * 用法：
 *   node kit/scripts/measure-peak-lag.mjs                      # 量 assets/audio/sfx 下全部
 *   node kit/scripts/measure-peak-lag.mjs --only impact/cine   # 只量名字含该片段的
 *   node kit/scripts/measure-peak-lag.mjs --fps 30 --write     # 写入 kit/generated/peak-lag.json
 */
import { readdirSync, mkdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { ffmpegPath, run } from "./tools.mjs";

const FFMPEG = ffmpegPath();
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
};
const fps = Number(flag("fps", 30));
const only = flag("only", "");
const write = args.includes("--write");
const skillRoot = resolve(import.meta.dirname, "..", "..");
const sfxRoot = join(skillRoot, "assets", "audio", "sfx");
const outFile = join(skillRoot, "kit", "generated", "peak-lag.json");

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith(".mp3")) out.push(full);
  }
  return out;
}

/** 解成 48k 单声道 s16le，逐 10ms 窗算 RMS，返回峰值中心时间（秒）。 */
function peakSeconds(file) {
  const raw = run(
    FFMPEG,
    ["-v", "error", "-i", file, "-ac", "1", "-ar", "48000", "-f", "s16le", "-"],
    `decode ${file}`,
    { maxBuffer: 512 * 1024 * 1024 },
  );
  const samples = new Float32Array(raw.length / 2);
  for (let i = 0; i < samples.length; i += 1) {
    const lo = raw.charCodeAt(i * 2);
    const hi = raw.charCodeAt(i * 2 + 1);
    let v = (hi << 8) | lo;
    if (v >= 0x8000) v -= 0x10000;
    samples[i] = v / 32768;
  }
  const window = Math.round(48_000 * 0.01); // 10ms
  let best = { rms: -1, index: 0 };
  for (let start = 0; start + window <= samples.length; start += window) {
    let sum = 0;
    for (let i = start; i < start + window; i += 1) sum += samples[i] * samples[i];
    const rms = Math.sqrt(sum / window);
    if (rms > best.rms) best = { rms, index: start };
  }
  return { seconds: (best.index + window / 2) / 48_000, rms: best.rms };
}

const files = walk(sfxRoot).filter((f) => !only || f.includes(only));
const table = {};
console.log(`[peak-lag] 量 ${files.length} 个音效（fps=${fps}，10ms 窗）`);
for (const file of files) {
  const name = relative(sfxRoot, file).split("\\").join("/").replace(/\.mp3$/, "");
  const short = name.split("/").pop();
  const { seconds, rms } = peakSeconds(file);
  const frames = Number((seconds * fps).toFixed(1));
  // 同名文件（不同类别目录）以先到者为准，避免互相覆盖
  if (table[short] === undefined) table[short] = frames;
  console.log(`  ${short.padEnd(30)} 峰值 ${seconds.toFixed(3)}s = ${frames} 帧   rms ${rms.toFixed(4)}`);
}
if (write) {
  mkdirSync(join(skillRoot, "kit", "generated"), { recursive: true });
  writeFileSync(outFile, `${JSON.stringify({ fps, measuredAt: new Date().toISOString(), peakLag: table }, null, 2)}\n`, "utf-8");
  console.log(`[peak-lag] 写入 ${outFile}`);
}

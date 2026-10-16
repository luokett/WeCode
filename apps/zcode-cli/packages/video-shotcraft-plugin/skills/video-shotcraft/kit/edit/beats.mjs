#!/usr/bin/env node
/**
 * 节拍检测 + 切点吸附：把"剪辑点踩在音乐上"从手感变成可计算的事。
 *
 * 做法（不引第三方库，纯 Node + 本机 ffmpeg）：
 *   ① ffmpeg 把音频解成 22050Hz 单声道 PCM（s16le）直接读进内存
 *   ② 10ms 一跳算短时能量 → 相邻跳的能量正增量（novelty，对鼓点最敏感）
 *   ③ 自适应阈值峰值拾取 + 最小间隔约束（默认 240ms，避免把一次鼓点拆成三下）
 *   ④ 对 novelty 做自相关估 BPM（只报出来供参考，不参与吸附）
 *
 * 用法：
 *   node kit/edit/beats.mjs music.mp3                     # 打印节拍时间与 BPM
 *   node kit/edit/beats.mjs music.mp3 --json beats.json   # 落盘
 *   node kit/edit/beats.mjs music.mp3 --snap timeline.json [--tolerance 0.12]
 *       # 把时间线里每个片段的**结束时刻**吸附到最近的节拍（改动写回时间线，
 *       # 并记下 _beats 字段），随后重新 compile 即生效
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ffmpegPath } from "./tools.mjs";

const SR = 22050;
const HOP_MS = 10;
const HOP = Math.round((SR * HOP_MS) / 1000);

/** 解码成单声道 s16le PCM 缓冲 */
function decodePcm(file) {
  const r = spawnSync(
    ffmpegPath(),
    ["-v", "error", "-i", file, "-ac", "1", "-ar", String(SR), "-f", "s16le", "-"],
    { maxBuffer: 1024 * 1024 * 512 },
  );
  if (r.status !== 0 || !r.stdout) throw new Error(`解码失败：${String(r.stderr).slice(0, 200)}`);
  return r.stdout;
}

/** novelty 曲线：每个跳的能量与其前一跳的正差（鼓点处尖峰） */
function noveltyCurve(buf) {
  const n = Math.floor(buf.length / 2 / HOP);
  const energy = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    let sum = 0;
    const base = i * HOP;
    for (let j = 0; j < HOP; j += 1) {
      const v = buf.readInt16LE((base + j) * 2) / 32768;
      sum += v * v;
    }
    energy[i] = Math.sqrt(sum / HOP);
  }
  const nov = new Float64Array(n);
  for (let i = 1; i < n; i += 1) nov[i] = Math.max(0, energy[i] - energy[i - 1]);
  return nov;
}

/** 自适应阈值峰值拾取 */
function pickPeaks(nov, minGapMs = 240) {
  const n = nov.length;
  const win = Math.round(400 / HOP_MS); // 局部均值窗 ±400ms
  const minGap = Math.round(minGapMs / HOP_MS);
  const peaks = [];
  let lastIdx = -minGap;
  for (let i = 1; i < n - 1; i += 1) {
    const lo = Math.max(0, i - win);
    const hi = Math.min(n, i + win);
    let mean = 0;
    for (let k = lo; k < hi; k += 1) mean += nov[k];
    mean /= hi - lo;
    const threshold = mean * 1.8 + 1e-4;
    if (nov[i] > threshold && nov[i] >= nov[i - 1] && nov[i] >= nov[i + 1] && i - lastIdx >= minGap) {
      peaks.push(i);
      lastIdx = i;
    }
  }
  return peaks.map((i) => Number(((i * HOP_MS) / 1000).toFixed(3)));
}

/** 自相关估 BPM（60–180 区间里挑最强周期） */
function estimateBpm(nov) {
  const minLag = Math.round((60 / 180) * 1000 / HOP_MS);
  const maxLag = Math.round((60 / 60) * 1000 / HOP_MS);
  let best = { lag: 0, score: -1 };
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let s = 0;
    for (let i = 0; i + lag < nov.length; i += 1) s += nov[i] * nov[i + lag];
    if (s > best.score) best = { lag, score: s };
  }
  return best.lag ? Math.round(60000 / (best.lag * HOP_MS)) : null;
}

/**
 * 由 BPM 生成规整节拍网格：在 [0, period) 内扫相位，取"落在 novelty 峰上的能量最大"的那个相位。
 * 吸附切点用网格而不是原始起音——原起音会被 hi-hat 带偏，网格才是"音乐的骨架"。
 */
function buildGrid(nov, bpm) {
  if (!bpm) return [];
  const periodHops = (60 / bpm) * 1000 / HOP_MS;
  const steps = Math.round(periodHops);
  let bestPhase = 0;
  let bestScore = -1;
  for (let phase = 0; phase < steps; phase += 1) {
    let score = 0;
    for (let i = phase; i < nov.length; i += periodHops) score += nov[Math.round(i)] ?? 0;
    if (score > bestScore) {
      bestScore = score;
      bestPhase = phase;
    }
  }
  const grid = [];
  for (let i = bestPhase; i < nov.length; i += periodHops) grid.push(Number(((i * HOP_MS) / 1000).toFixed(3)));
  return grid;
}

export function detectBeats(file, options = {}) {
  const buf = decodePcm(resolve(file));
  const nov = noveltyCurve(buf);
  // 两遍：先粗拾取估 BPM，再按"拍长"约束拾取，避免把 hi-hat 当成拍
  const bpm = estimateBpm(nov);
  const minGapMs = options.minGapMs ?? (bpm ? Math.max(200, Math.min(600, (60000 / bpm) * 0.75)) : 240);
  const beats = pickPeaks(nov, minGapMs);
  const grid = buildGrid(nov, bpm);
  return { file, bpm, minGapMs: Math.round(minGapMs), beats, grid, durationSec: Number(((nov.length * HOP_MS) / 1000).toFixed(2)) };
}

/**
 * 把时间线各片段的结束时刻吸附到最近节拍。
 * 主轨是顺序装配（未写 at 的按顺序接），所以只改"时长"即可整体平移后续切点；
 * 转场重叠会让落点与时长不是简单相加，这里按 compile 的同一套算式模拟。
 */
export function snapTimeline(timeline, beats, options = {}) {
  const tolerance = options.tolerance ?? 0.12;
  const changes = [];
  const mainTrack = timeline.mainVideoTrack ?? "v1";
  const segs = timeline.clips.filter((c) => c.track === mainTrack);
  let cursor = 0;
  for (const [i, seg] of segs.entries()) {
    const speed = Number(seg.speed ?? 1) || 1;
    const srcDur = (Number(seg.out ?? 0) - Number(seg.in ?? 0)) / speed;
    const freeze = seg.freeze ? Number(seg.freeze.duration ?? 0) : 0;
    const dur = srcDur + freeze;
    const end = cursor + dur;
    if (i < segs.length - 1 && segs.length > 1) {
      const nearest = beats.reduce((a, b) => (Math.abs(b - end) < Math.abs(a - end) ? b : a), beats[0]);
      const delta = nearest - end;
      if (Math.abs(delta) <= tolerance && Math.abs(delta) > 0.004) {
        // 改源 out：画面时长随之变化（变速段按 speed 折算回源时间）
        const newOut = Number(seg.out ?? 0) + delta * speed;
        if (newOut > Number(seg.in ?? 0) + 0.1) {
          changes.push({ clipId: seg.id, from: Number(Number(seg.out).toFixed(3)), to: Number(newOut.toFixed(3)), deltaMs: Math.round(delta * 1000), beatAt: nearest });
          seg.out = Number(newOut.toFixed(3));
          cursor = nearest;
          continue;
        }
      }
      const xNext = segs[i + 1]?.transition ? Number(segs[i + 1].transition.duration ?? 0) : 0;
      cursor = end - xNext;
    }
  }
  timeline._beats = { bpm: options.bpm ?? null, snapped: changes.length, changes };
  return { timeline, changes };
}

const isCli = process.argv[1] && resolve(process.argv[1]).endsWith("beats.mjs");
if (isCli) {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--") && a.endsWith(".") === false) ?? args.find((a) => !a.startsWith("--"));
  if (!file) {
    console.error("用法: node kit/edit/beats.mjs <audio> [--json out.json] [--snap timeline.json] [--tolerance 0.12]");
    process.exit(2);
  }
  const flag = (name, fallback) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
  };
  if (!existsSync(file)) {
    console.error(`找不到音频：${file}`);
    process.exit(2);
  }
  const result = detectBeats(file, { minGapMs: flag("min-gap", null) === null ? undefined : Number(flag("min-gap")) });
  const gapMs = result.grid.length > 1 ? Math.round((result.grid[1] - result.grid[0]) * 1000) : 0;
  console.log(`[beats] ${file}｜时长 ${result.durationSec}s｜估计 BPM ${result.bpm ?? "?"}｜起音 ${result.beats.length} 个｜网格 ${result.grid.length} 个（每 ${gapMs}ms）`);
  console.log(`[beats] 网格前 10 个：${result.grid.slice(0, 10).join(", ")}`);
  const jsonOut = flag("json", null);
  if (jsonOut) writeFileSync(resolve(jsonOut), `${JSON.stringify(result, null, 2)}\n`, "utf-8");
  const snapFile = flag("snap", null);
  if (snapFile) {
    const timeline = JSON.parse(readFileSync(resolve(snapFile), "utf-8"));
    const snapPoints = result.grid.length > 1 ? result.grid : result.beats;
    const { changes } = snapTimeline(timeline, snapPoints, { tolerance: Number(flag("tolerance", 0.12)), bpm: result.bpm });
    writeFileSync(resolve(snapFile), `${JSON.stringify(timeline, null, 2)}\n`, "utf-8");
    console.log(`[beats] 吸附 ${changes.length} 处切点 → 已写回 ${snapFile}`);
    for (const c of changes) console.log(`    ${c.clipId}: out ${c.from} → ${c.to}（移动 ${c.deltaMs}ms 到 ${c.beatAt}s）`);
  }
}

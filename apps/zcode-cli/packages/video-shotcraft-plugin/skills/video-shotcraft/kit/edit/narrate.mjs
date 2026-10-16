#!/usr/bin/env node
/**
 * 旁白接入：一句话脚本 → 神经语音音频 + **按实测时长自动排字幕** + 音乐自动闪避。
 *
 * 为什么值得单独一件：解说片最烦的是"配音与字幕对不齐"。人工填字幕时间轴要么靠猜，
 * 要么反复试听；这里直接合成音频、量出每句真实时长，把字幕卡到音频的起止上，
 * 并把音乐轨标成 duck（渲染期用侧链让人声一出现音乐就自动让位）。
 *
 * 语音用 edge-tts（微软神经语音，本机已装 7.3.1）。注意它在 Windows 上收尾会抛
 * "Event loop is closed"，但音频**已经写出来了**——所以判断成功与否看文件而不是退出码。
 *
 * 用法：
 *   node kit/edit/narrate.mjs timeline.json --script script.json [--voice zh-CN-YunxiNeural] [--gap 0.35]
 *   node kit/edit/narrate.mjs timeline.json --text "第一句|第二句|第三句"
 *
 * script.json：{ "voice": "zh-CN-YunxiNeural", "lines": [ { "id": "n1", "text": "…", "at": 2.8 }, … ] }
 *   at 可省：省略时按顺序自动排（前一句结束 + gap 秒）
 *
 * 产物（写回 timeline.json）：
 *   audio/nar/<id>.mp3   旁白音频
 *   clips 里追加 narration 音轨片段 + subtitle 轨字幕（时间与音频对齐）
 *   已有的音乐片段自动加 duck: true
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { probeMedia } from "./probe.mjs";

const args = process.argv.slice(2);
const timelinePath = args.find((a) => !a.startsWith("--"));
if (!timelinePath) {
  console.error("用法: node kit/edit/narrate.mjs <timeline.json> --script script.json | --text \"句子1|句子2\" [--voice zh-CN-YunxiNeural] [--gap 0.35]");
  process.exit(2);
}
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
};

const timelineAbs = resolve(timelinePath);
const baseDir = dirname(timelineAbs);
const timeline = JSON.parse(readFileSync(timelineAbs, "utf-8"));

// 句子来源：--script 文件优先，其次 --text（用 | 分隔）
let lines = [];
let defaultVoice = flag("voice", "zh-CN-YunxiNeural");
const scriptPath = flag("script", "");
if (scriptPath) {
  const script = JSON.parse(readFileSync(resolve(scriptPath), "utf-8"));
  lines = script.lines ?? [];
  if (script.voice) defaultVoice = flag("voice", script.voice);
} else {
  const text = flag("text", "");
  if (text) lines = text.split("|").map((t, i) => ({ id: `n${i + 1}`, text: t.trim() })).filter((l) => l.text);
}
if (lines.length === 0) {
  console.error("没有旁白句子：用 --script 或 --text 给内容");
  process.exit(2);
}

const gapSec = Number(flag("gap", 0.35));
const narDir = resolve(baseDir, flag("out", "audio/nar"));
mkdirSync(narDir, { recursive: true });
const audioTrack = flag("audio-track", timeline.tracks?.find((t) => t.kind === "audio")?.id ?? "a1");
const subTrack = flag("subtitle-track", timeline.tracks?.find((t) => t.kind === "subtitle")?.id ?? "s1");

/** 合成一句；edge-tts 收尾报错不算失败，看文件 */
function synthesize(id, text, voice) {
  const out = join(narDir, `${id}.mp3`);
  const r = spawnSync("python", ["-m", "edge_tts", "--voice", voice, "--text", text, "--write-media", out], {
    encoding: "utf-8",
    timeout: 120000,
  });
  const ok = existsSync(out) && probeMedia(out).durationSec > 0.1;
  if (!ok) throw new Error(`合成失败 ${id}：${(r.stderr || r.error || "").toString().slice(0, 200)}`);
  return out;
}

// 幂等：先摘掉上一次生成的旁白片段与字幕
const prevIds = new Set((timeline._narration?.items ?? []).map((i) => i.id));
const before = (timeline.clips ?? []).length;
timeline.clips = (timeline.clips ?? []).filter(
  (c) => !(c.id && prevIds.has(c.id)) && !(c.id && prevIds.has(`${c.id}:nar`)),
);

const items = [];
let cursorMs = Number(timeline._narration?.cursorMs ?? 0);
for (const line of lines) {
  const id = String(line.id ?? `n${items.length + 1}`);
  const voice = line.voice ?? defaultVoice;
  const file = synthesize(id, line.text, voice);
  const info = probeMedia(file);
  const atMs = line.at !== undefined ? Math.round(Number(line.at) * 1000) : cursorMs;
  const durMs = info.durationMs;
  const rel = file.slice(baseDir.length + 1).replace(/\\/g, "/");
  timeline.clips.push({
    id: `${id}:nar`,
    track: audioTrack,
    src: rel,
    at: Number((atMs / 1000).toFixed(3)),
    gain: line.gain ?? 1,
    fadeIn: 0.06,
    fadeOut: 0.12,
  });
  timeline.clips.push({
    id: id,
    track: subTrack,
    at: Number(((atMs + 40) / 1000).toFixed(3)), // 比人声晚 40ms 出现，避免"字先到声后到"
    duration: Number(((durMs + 180) / 1000).toFixed(3)),
    text: line.text,
    anim: line.anim ?? "slideUp",
  });
  items.push({ id, text: line.text, voice, atMs, durMs, file: rel });
  cursorMs = atMs + durMs + Math.round(gapSec * 1000);
  console.log(`[narrate] ${id}  ${(atMs / 1000).toFixed(2)}s + ${(durMs / 1000).toFixed(2)}s  「${line.text}」`);
}

// 旁白一进来，音乐就该让位。只标"长铺底"（默认 >15s）——音效/氛围短促，压它们没意义还会露洞。
const duckMinSec = Number(flag("duck-longer-than", 15));
let ducked = 0;
for (const c of timeline.clips) {
  const isNarration = String(c.id ?? "").endsWith(":nar");
  if (c.track !== audioTrack || isNarration) continue;
  const durSec = c.duration !== undefined ? Number(c.duration) : Number(c.out ?? 0) - Number(c.in ?? 0);
  if (durSec >= duckMinSec && c.duck !== true) {
    c.duck = true;
    ducked += 1;
  }
}

timeline._narration = {
  voice: defaultVoice,
  gapSec,
  items,
  cursorMs,
  note: "由 kit/edit/narrate.mjs 生成：字幕时间轴按音频实测时长排；音乐轨已标 duck（渲染期侧链闪避）。",
};
writeFileSync(timelineAbs, `${JSON.stringify(timeline, null, 2)}\n`, "utf-8");
console.log(
  `[narrate] 写回 ${timelineAbs}：新增 ${lines.length} 条旁白 + ${lines.length} 条字幕（片段 ${before} → ${timeline.clips.length}），音乐标 duck ${ducked} 处`,
);

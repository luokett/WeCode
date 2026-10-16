#!/usr/bin/env node
/**
 * 素材导入：任何视频/音频 → 素材库（统一规格的正片 + 代理 + 缩略图 + 索引）。
 *
 * 为什么需要：剪辑的输入五花八门——手机竖屏（带旋转元数据）、OBS 录屏（VFR）、
 * 别人的成片（不同分辨率/帧率/声道）、纯音频。剪辑器不该在时间线里到处打补丁，
 * 而是在**入口**把规格统一：分辨率/帧率/SAR/pix_fmt/声道 全部归一到 output 规格，
 * 时间线上就只剩"剪哪儿、放哪儿"。
 *
 * 产出（默认写到 media/ 下）：
 *   normalized/<name>.mp4   正片：统一规格（剪辑用这个）
 *   proxy/<name>.mp4        代理：小尺寸低码率（预览/快速试剪用）
 *   thumbs/<name>.png       缩略图：取中点帧
 *   index.json              素材库索引：源文件 + 三件产物 + 探测信息
 *
 * 用法：
 *   node kit/edit/import.mjs clip1.mp4 shot.mp4 bgm.mp3 --out media [--fps 30] [--no-proxy]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import { probeMedia } from "./probe.mjs";
import { ffmpegPath, run } from "./tools.mjs";

const FFMPEG = ffmpegPath();

const safeName = (file) => basename(file, extname(file)).replace(/[^A-Za-z0-9._-]+/g, "-");

export function importMedia(files, options = {}) {
  const outRoot = resolve(options.out ?? "media");
  const fps = Number(options.fps ?? 30);
  const width = Number(options.width ?? 1920);
  const height = Number(options.height ?? 1080);
  const withProxy = options.proxy !== false;
  const withThumb = options.thumb !== false;
  mkdirSync(join(outRoot, "normalized"), { recursive: true });
  if (withProxy) mkdirSync(join(outRoot, "proxy"), { recursive: true });
  if (withThumb) mkdirSync(join(outRoot, "thumbs"), { recursive: true });

  const indexFile = join(outRoot, "index.json");
  const index = existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, "utf-8")) : { version: 1, assets: [] };
  const added = [];

  for (const file of files) {
    const info = probeMedia(file);
    if (!info.ok) {
      console.warn(`⚠ 跳过（不可解析）：${file}`);
      continue;
    }
    const name = safeName(file);
    const entry = {
      name,
      src: info.src,
      absPath: info.absPath,
      durationMs: info.durationMs,
      video: info.video,
      audio: info.audio,
      normalized: null,
      proxy: null,
      thumb: null,
    };

    if (info.video) {
      const norm = join(outRoot, "normalized", `${name}.mp4`);
      run(
        FFMPEG,
        [
          "-y", "-loglevel", "error", "-i", info.absPath,
          "-vf", `scale=${width}:${height}:force_original_aspect_ratio=decrease,setsar=1,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,fps=${fps},format=yuv420p`,
          "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
          ...(info.audio ? ["-c:a", "aac", "-ar", "48000", "-ac", "2"] : ["-an"]),
          "-movflags", "+faststart",
          norm,
        ],
        `归一化 ${basename(file)}`,
      );
      entry.normalized = norm;
      if (withProxy) {
        const proxy = join(outRoot, "proxy", `${name}.mp4`);
        run(
          FFMPEG,
          ["-y", "-loglevel", "error", "-i", norm, "-vf", "scale=640:-2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "30", ...(info.audio ? ["-c:a", "aac", "-b:a", "64k"] : ["-an"]), proxy],
          `代理 ${basename(file)}`,
        );
        entry.proxy = proxy;
      }
      if (withThumb) {
        const thumb = join(outRoot, "thumbs", `${name}.png`);
        run(
          FFMPEG,
          ["-y", "-loglevel", "error", "-ss", (info.durationSec / 2).toFixed(3), "-i", norm, "-frames:v", "1", "-vf", "scale=480:-2", thumb],
          `缩略图 ${basename(file)}`,
        );
        entry.thumb = thumb;
      }
    } else if (info.audio) {
      // 纯音频：统一成 48k 立体声 AAC，剪辑时声道/采样率不再各说各话
      const norm = join(outRoot, "normalized", `${name}.m4a`);
      run(FFMPEG, ["-y", "-loglevel", "error", "-i", info.absPath, "-c:a", "aac", "-ar", "48000", "-ac", "2", norm], `归一化音频 ${basename(file)}`);
      entry.normalized = norm;
    }

    index.assets = index.assets.filter((a) => a.absPath !== entry.absPath).concat(entry);
    added.push(entry);
    console.log(
      `✓ ${basename(file)} → ${entry.normalized ? "normalized" : "—"}${entry.proxy ? " + proxy" : ""}${entry.thumb ? " + thumb" : ""}  (${(info.durationMs / 1000).toFixed(2)}s, ${info.video ? `${info.video.width}x${info.video.height}@${info.video.fps}` : "audio-only"})`,
    );
  }

  writeFileSync(indexFile, `${JSON.stringify(index, null, 2)}\n`, "utf-8");
  console.log(`[import] 素材库：${index.assets.length} 条 → ${indexFile}`);
  return { index, added, indexFile };
}

const isCli = process.argv[1] && resolve(process.argv[1]).endsWith("import.mjs");
if (isCli) {
  const args = process.argv.slice(2);
  const files = args.filter((a) => !a.startsWith("--"));
  if (files.length === 0) {
    console.error("用法: node kit/edit/import.mjs <file...> --out media [--fps 30] [--no-proxy] [--no-thumb]");
    process.exit(2);
  }
  const flag = (name, fallback) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
  };
  importMedia(files, {
    out: flag("out", "media"),
    fps: flag("fps", 30),
    proxy: !args.includes("--no-proxy"),
    thumb: !args.includes("--no-thumb"),
  });
}

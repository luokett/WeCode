#!/usr/bin/env node
/**
 * 素材探测：任何视频/音频文件 → 结构化元数据（时长/分辨率/帧率/音轨/编码）。
 *
 * 为什么单独一件：剪辑内核的其余两步（compile / render）都必须知道"素材有多长、
 * 有没有音轨、帧率多少"才能算裁切与规格统一。素材可以是**任何来源**——我们生成的镜头、
 * 手机录的、下载的、别人的成片——先探测再规范化（见 import.mjs）。
 *
 * 用法：
 *   node kit/edit/probe.mjs media/*.mp4            # 打印 JSON 数组
 *   node kit/edit/probe.mjs a.mp4 --out probe.json # 落盘
 */
import { existsSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { ffprobePath, run } from "./tools.mjs";

export function probeMedia(file) {
  const abs = resolve(file);
  if (!existsSync(abs)) return { src: file, ok: false, error: "文件不存在" };
  let json;
  try {
    json = JSON.parse(
      run(
        ffprobePath(),
        ["-v", "error", "-show_format", "-show_streams", "-of", "json", abs],
        `ffprobe ${basename(file)}`,
      ),
    );
  } catch {
    return { src: file, ok: false, error: "不是可解析的媒体文件" };
  }
  const streams = json.streams ?? [];
  const video = streams.find((s) => s.codec_type === "video");
  const audio = streams.find((s) => s.codec_type === "audio");
  const [num, den] = String(video?.r_frame_rate ?? "0/1").split("/").map(Number);
  const durationSec = Number(json.format?.duration ?? video?.duration ?? audio?.duration ?? 0);
  return {
    src: file,
    absPath: abs,
    ok: durationSec > 0,
    durationSec: Number(durationSec.toFixed(3)),
    durationMs: Math.round(durationSec * 1000),
    sizeBytes: Number(json.format?.size ?? 0),
    container: json.format?.format_name ?? null,
    video: video
      ? {
          codec: video.codec_name,
          width: video.width,
          height: video.height,
          fps: den ? Number((num / den).toFixed(3)) : null,
          pixFmt: video.pix_fmt,
          sar: video.sample_aspect_ratio ?? null,
          rotation: Number(video.tags?.rotate ?? 0) || 0,
        }
      : null,
    audio: audio
      ? {
          codec: audio.codec_name,
          sampleRate: Number(audio.sample_rate),
          channels: Number(audio.channels),
          channelLayout: audio.channel_layout ?? null,
        }
      : null,
  };
}

const isCli = process.argv[1] && resolve(process.argv[1]).endsWith("probe.mjs");
if (isCli) {
  const args = process.argv.slice(2);
  const files = args.filter((a) => !a.startsWith("--"));
  if (files.length === 0) {
    console.error("用法: node kit/edit/probe.mjs <file...> [--out probe.json]");
    process.exit(2);
  }
  const results = files.map(probeMedia);
  const idx = args.indexOf("--out");
  const text = `${JSON.stringify(results.length === 1 ? results[0] : results, null, 2)}\n`;
  if (idx >= 0 && args[idx + 1]) writeFileSync(resolve(args[idx + 1]), text, "utf-8");
  process.stdout.write(text);
}

/**
 * 共用工具解析：ffmpeg / ffprobe 的可执行文件位置。
 *
 * 优先级：环境变量 → PATH → 本机已知的 WeCode 本地构建（D:\VideoTools\ffmpeg\bin）。
 * 本机 ffmpeg 是 9.0.1 essentials（含 x264/x265/libass/nvenc），不必再装。
 */
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";

const KNOWN_FFMPEG_DIRS = [
  process.env.WECODE_FFMPEG_DIR,
  "D:\\VideoTools\\ffmpeg\\bin",
].filter(Boolean);

function resolveBinary(envKey, name) {
  const fromEnv = process.env[envKey];
  if (fromEnv && existsSync(fromEnv)) return fromEnv;
  const onPath = spawnSync(name, ["-version"], { encoding: "utf-8" });
  if (onPath.status === 0) return name;
  for (const dir of KNOWN_FFMPEG_DIRS) {
    const candidate = `${dir}\\${name}.exe`;
    if (existsSync(candidate)) return candidate;
  }
  return name; // 交给调用方报错
}

export const ffmpegPath = () => resolveBinary("FFMPEG_PATH", "ffmpeg");
export const ffprobePath = () => resolveBinary("FFPROBE_PATH", "ffprobe");

/** 跑一条命令；失败时打印可读原因并退出。 */
export function run(cmd, argv, label, options = {}) {
  // maxBuffer：长音频解成 PCM 会远超默认 1MB（曾以 ENOBUFS 把测量脚本打断）
  const r = spawnSync(cmd, argv, { encoding: "utf-8", maxBuffer: options.maxBuffer ?? 64 * 1024 * 1024 });
  if (r.status !== 0) {
    console.error(`[tools] ${label} 失败：${(r.stderr || String(r.error)).slice(0, 400)}`);
    process.exit(1);
  }
  // 注意：ffmpeg 的 showinfo/scene 等日志写的是 stderr，需要时用 includeStderr 取
  return options.includeStderr ? `${r.stdout ?? ""}${r.stderr ?? ""}` : (r.stdout ?? "");
}

export function probeJson(file) {
  return JSON.parse(
    run(
      ffprobePath(),
      ["-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height,r_frame_rate,sample_rate,channels,duration", "-show_entries", "format=duration,size", "-of", "json", file],
      `ffprobe ${file}`,
    ),
  );
}

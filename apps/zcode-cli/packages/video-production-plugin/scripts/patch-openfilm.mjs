/**
 * openfilm 启动前补丁（由 bin/openfilm.cmd 用 `node --import` 预加载）。
 *
 * 1. 把 <tools>/bin 加入 PATH，让 openfilm 调到的 `ffmpeg` 是本地安装的那份。
 * 2. 若 config.json 记录了系统 Edge/Chrome，则让 playwright-core 用它，
 *    避免首次运行再下载 114MB headless Chromium。
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const tools = dirname(here);
const binDir = join(tools, "bin");

if (existsSync(binDir)) {
  process.env.PATH = `${binDir};${process.env.PATH ?? ""}`;
}

let config = {};
try {
  config = JSON.parse(readFileSync(join(tools, "config.json"), "utf8"));
} catch {}

const chromiumPath = process.env.OPENFILM_CHROMIUM || config.chromium;
if (chromiumPath && existsSync(chromiumPath)) {
  process.env.OPENFILM_CHROMIUM = chromiumPath;
}

// openfilm 与这里解析到同一个 playwright-core 实例；改的是同一个 chromium 对象。
const { chromium } = await import("playwright-core");
const originalLaunch = chromium.launch.bind(chromium);
chromium.launch = (options = {}) =>
  originalLaunch({
    ...options,
    ...(process.env.OPENFILM_CHROMIUM ? { executablePath: process.env.OPENFILM_CHROMIUM } : {}),
  });

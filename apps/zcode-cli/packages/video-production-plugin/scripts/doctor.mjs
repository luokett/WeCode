#!/usr/bin/env node
/**
 * 视频工具链自检：Node / npx / ffmpeg / Edge-Chrome / openfilm Chromium / Remotion。
 * 只检查，不安装、不联网。
 *
 *   node scripts/doctor.mjs
 *   node scripts/doctor.mjs --json
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

const json = process.argv.includes("--json");
const results = [];
const add = (name, ok, detail, action = "") => results.push({ name, ok, detail, action });

const run = (cmd, args) =>
  execFileSync(cmd, args, { encoding: "utf8", timeout: 15000, shell: process.platform === "win32" });

// Node
const major = Number(process.versions.node.split(".")[0]);
add("Node.js", major >= 22, process.version, major >= 22 ? "" : "安装 Node 22.18+");

// npx
try {
  add("npx", true, run("npx", ["--version"]).trim(), "");
} catch {
  add("npx", false, "not found", "安装 Node.js（自带 npm/npx）");
}

// ffmpeg
const ffCandidates = ["ffmpeg", "D:\\VideoTools\\ffmpeg\\bin\\ffmpeg.exe"];
let ff = null;
for (const c of ffCandidates) {
  try {
    const out = run(c, ["-version"]);
    ff = { path: c, version: out.split("\n")[0] };
    break;
  } catch {}
}
add(
  "ffmpeg",
  !!ff,
  ff ? `${ff.path} · ${ff.version}` : "not found",
  ff ? "" : "安装 ffmpeg 或加入 PATH",
);

// Chrome / Edge
const browsers = [
  ["Edge", "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"],
  ["Edge", "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"],
  ["Chrome", "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"],
  ["Chrome", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe"],
];
const found = browsers.filter(([, p]) => existsSync(p));
add(
  "Chrome/Edge",
  found.length > 0,
  found.map(([n, p]) => `${n}: ${p}`).join(" | ") || "not found",
  found.length ? "" : "安装 Edge/Chrome，供 Remotion 复用",
);

// openfilm 的 headless Chromium
const msPlaywright = join(process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "ms-playwright");
let ofBrowsers = [];
try {
  ofBrowsers = readdirSync(msPlaywright).filter((n) => n.includes("chromium_headless_shell"));
} catch {}
add(
  "openfilm Chromium",
  ofBrowsers.length > 0,
  ofBrowsers.join(", ") || "not downloaded",
  ofBrowsers.length ? "" : "首次 openfilm 运行会自动下载；国内设置 PLAYWRIGHT_DOWNLOAD_HOST=https://cdn.npmmirror.com/binaries/playwright",
);

// Remotion（只检查，不随客户端打包）
const remotionCandidates = [
  join(process.cwd(), "node_modules", "remotion"),
  join(process.cwd(), "template", "node_modules", "remotion"),
  "D:\\VideoProjects\\remotion-demo\\node_modules\\remotion",
];
const rem = remotionCandidates.find((p) => existsSync(p));
add(
  "Remotion",
  !!rem,
  rem || "not installed",
  rem ? "" : "需要时在模板目录 npm install（不要随商业客户端打包）",
);

if (json) {
  console.log(JSON.stringify(results, null, 2));
} else {
  for (const r of results) {
    console.log(`${r.ok ? "✓" : "✗"} ${r.name.padEnd(18)} ${r.detail}${r.action ? `  → ${r.action}` : ""}`);
  }
}

process.exit(results.every((r) => r.ok) ? 0 : 1);

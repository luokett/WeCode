#!/usr/bin/env node
/**
 * WeCode 品牌资源注入。
 *
 * 为什么用构建期注入而不是直接改官方文件：
 * 官方图标资源（public/logo/icons/、packages/desktop/build/）在版本更新时可能变动，
 * 直接覆盖会让每次合并都产生二进制冲突。这里把我们的图标放在 brand/ 目录，
 * 构建前拷贝到官方位置，官方文件本身保持原样。
 *
 * 用法：node scripts/apply-brand-assets.mjs
 * 挂载点：desktop 的 prepare 阶段（见 packages/desktop/package.json）
 */

import { cpSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, "..");
const brandRoot = join(repoRoot, "brand");

/** 注入映射：品牌资源 → 官方位置 */
const TARGETS = [
  { from: "logo-icons", to: "public/logo/icons", label: "应用图标（多尺寸 PNG + ico/icns）" },
  { from: "desktop-build/icons", to: "packages/desktop/build/icons", label: "桌面端图标目录" },
  { from: "desktop-build/icon.png", to: "packages/desktop/build/icon.png", label: "桌面端主图标" },
  { from: "desktop-build/icon.ico", to: "packages/desktop/build/icon.ico", label: "Windows 图标" },
  { from: "desktop-build/icon.icns", to: "packages/desktop/build/icon.icns", label: "macOS 图标" },
  // 以下三项是 electron-builder 实际引用的资源。曾因漏注入导致打包后图标仍是旧的：
  //   icon_windows.png → resources/icon_windows.png，开发态与打包态的任务栏/窗口图标
  //   icon_installer.ico/.icns → NSIS 安装器与卸载器图标
  {
    from: "desktop-build/icon_windows.png",
    to: "packages/desktop/build/icon_windows.png",
    label: "Windows 窗口/任务栏图标",
  },
  {
    from: "desktop-build/icon_installer.ico",
    to: "packages/desktop/build/icon_installer.ico",
    label: "Windows 安装器图标",
  },
  {
    from: "desktop-build/icon_installer.icns",
    to: "packages/desktop/build/icon_installer.icns",
    label: "macOS 安装器图标",
  },
  {
    from: "desktop-build/icon_installer.png",
    to: "packages/desktop/build/icon_installer.png",
    label: "安装器备用 PNG",
  },
  { from: "icon_512@2x.png", to: "public/icon_512@2x.png", label: "Web 大图标" },
  { from: "web/favicon.ico", to: "packages/web/public/favicon.ico", label: "网站 favicon" },
];

function copyOne(fromRel, toRel, label) {
  const src = join(brandRoot, fromRel);
  const dest = join(repoRoot, toRel);
  if (!existsSync(src)) {
    console.warn(`  [跳过] 品牌资源缺失: brand/${fromRel}`);
    return false;
  }
  mkdirSync(dirname(dest), { recursive: true });
  const isDir = statSync(src).isDirectory();
  cpSync(src, dest, { recursive: isDir, force: true });
  console.log(`  [注入] ${label} → ${toRel}`);
  return true;
}

function main() {
  if (!existsSync(brandRoot)) {
    console.log("[brand] 无 brand/ 目录，跳过品牌注入");
    return;
  }
  console.log("[brand] 注入 WeCode 品牌资源...");
  let ok = 0;
  for (const { from, to, label } of TARGETS) {
    if (copyOne(from, to, label)) ok += 1;
  }
  console.log(`[brand] 完成：${ok}/${TARGETS.length} 项`);
}

main();

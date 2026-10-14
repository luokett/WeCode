import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { joinZCodeDataRoot } from "@zcode/shared";

interface ChromiumHardwareAccelerationApp {
  disableHardwareAcceleration(): void;
}

export function resolveChromiumHardwareAccelerationSettingsFile(
  homePath: string = homedir(),
): string {
  // 必须读**自己的** setting.json，否则会继承官方客户端 ~/.zcode/v2/setting.json
  // 的硬件加速开关。
  //
  // 隔离方案是改目录段名（`.zcode` → `.wecode`）而非改基准目录，所以这里统一用
  // joinZCodeDataRoot(homePath)：隔离态得到 ~/.wecode/v2/setting.json，
  // 非隔离态得到 ~/.zcode/v2/setting.json。刻意不用 getDataBaseDir()：
  // bootstrap 状态按设计只存在于默认家目录，不受自定义数据根影响。
  return joinZCodeDataRoot(homePath, "v2", "setting.json");
}

export function extractBootstrapChromiumHardwareAccelerationEnabled(rawValue: unknown): boolean {
  if (!rawValue || typeof rawValue !== "object" || Array.isArray(rawValue)) {
    return true;
  }

  const enabled = (
    rawValue as {
      desktopChromiumHardwareAccelerationEnabled?: unknown;
    }
  ).desktopChromiumHardwareAccelerationEnabled;
  return typeof enabled === "boolean" ? enabled : true;
}

function readBootstrapChromiumHardwareAccelerationEnabledFromDisk(
  settingsFile: string = resolveChromiumHardwareAccelerationSettingsFile(),
): boolean {
  if (!existsSync(settingsFile)) {
    return true;
  }

  try {
    const raw = readFileSync(settingsFile, "utf-8");
    return extractBootstrapChromiumHardwareAccelerationEnabled(JSON.parse(raw));
  } catch {
    return true;
  }
}

export function applyEarlyChromiumHardwareAccelerationBootstrap(
  app: ChromiumHardwareAccelerationApp,
  rawSettings?: unknown,
): boolean {
  const enabled =
    rawSettings === undefined
      ? readBootstrapChromiumHardwareAccelerationEnabledFromDisk()
      : extractBootstrapChromiumHardwareAccelerationEnabled(rawSettings);
  if (!enabled) {
    // Electron 只能在 app ready 前关闭 Chromium 硬件加速。
    // 因此设置页保存后必须在下一次 main 进程最早期读取并应用，不能等到 whenReady。
    app.disableHardwareAcceleration();
  }
  return enabled;
}

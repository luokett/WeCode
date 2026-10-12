/**
 * WeCode 独立数据目录引导（自有文件；移植官方更新时不要被覆盖）。
 *
 * 问题：WeCode 与用户已装的官方 ZCode 共用 `~/.zcode/v2/`，两者同时运行会写同一份
 * SQLite 与凭据，互相干扰；「额度管理器」切换账号也会改到官方客户端的登录态。
 *
 * 方案：打包版把数据根切到 `~/.wecode`，与官方彻底隔离。
 * - 只对打包版生效：开发态沿用官方引导，便于继承登录态调试
 * - 用户/环境显式指定过数据根时尊重其选择
 * - 不走官方「读 ~/.zcode/v2/setting.json」那条路，避免继承官方客户端的自定义目录
 *
 * 数据最终落点：`{base}/.zcode/v2`。base 设为 `~/.wecode` 后即
 * `~/.wecode/.zcode/v2`——与官方 `~/.zcode/v2` 完全隔离。
 * （不改官方 paths.ts 里硬编码的 `.zcode` 目录名，把官方更新冲突面降到零。）
 */
import { homedir } from "node:os";
import { join } from "node:path";
import { app } from "electron";
import { setDataBaseDir } from "@zcode/services/node";
import { applyEarlyDataBaseDirBootstrap } from "./desktopDataBaseDirBootstrap.js";

/** WeCode 专属数据根目录名（对应官方的 `.zcode`）。 */
export const WECODE_DATA_ROOT_DIR_NAME = ".wecode";

/** WeCode 数据根绝对路径，默认 `~/.wecode`。 */
export function resolveWeCodeDataBaseDir(homePath: string = homedir()): string {
  return join(homePath, WECODE_DATA_ROOT_DIR_NAME);
}

/** 是否启用 WeCode 独立数据目录：仅打包版，且用户未显式指定过。 */
export function isWeCodeDataDirIsolated(): boolean {
  try {
    if (!app.isPackaged) {
      return false;
    }
  } catch {
    // app 不可用时（如单测环境）不改动行为。
    return false;
  }
  // 用户/环境显式指定过数据根时尊重其选择，避免覆盖高级配置。
  if (process.env.ZCODE_DATA_BASE_DIR?.trim()) {
    return false;
  }
  return true;
}

/**
 * WeCode 打包版的 setting.json 路径（`~/.wecode/.zcode/v2/setting.json`）。
 *
 * 供 main 进程最早期引导（硬件加速等）读取**自己的**配置，
 * 而不是官方客户端 `~/.zcode/v2/setting.json`。
 */
export function resolveWeCodeSettingsFilePath(homePath: string = homedir()): string {
  return join(resolveWeCodeDataBaseDir(homePath), ".zcode", "v2", "setting.json");
}

/** 当前生效的数据根：隔离时用 WeCode 目录，否则返回 null 表示沿用官方逻辑。 */
export function resolveActiveWeCodeDataBaseDir(): string | null {
  return isWeCodeDataDirIsolated() ? resolveWeCodeDataBaseDir() : null;
}

/**
 * CLI（zcode.cjs app-server）侧的数据根环境变量。
 *
 * `ZCODE_DATA_BASE_DIR` 只管 services 侧的数据根，CLI 自己认的是官方 env
 * `ZCODE_STORAGE_DIR`（`{storageRoot}/cli` 才是会话库、插件、exec、log 的落点）与
 * `ZCODE_SESSION_DB_PATH`（会话库默认写死 `~/.zcode/cli/db/db.sqlite`）。
 * 不注入这两个键，WeCode 的 app-server 会和官方 ZCode 共用同一个会话库，
 * 于是两边的会话列表互相可见。
 */
export function resolveWeCodeCliStorageEnv(homePath: string = homedir()): Record<string, string> {
  if (!isWeCodeDataDirIsolated()) {
    return {};
  }
  const dataRoot = join(resolveWeCodeDataBaseDir(homePath), ".zcode");
  return {
    ZCODE_STORAGE_DIR: dataRoot,
    ZCODE_SESSION_DB_PATH: join(dataRoot, "cli", "db", "db.sqlite"),
  };
}

/**
 * 启动最早期的数据根引导。
 *
 * 必须早于 logger / crashReporter 建目录，也早于官方从 setting.json 读取自定义目录，
 * 否则日志与 crash dump 会落在两套路径里。
 */
export function applyWeCodeDataDirBootstrap(): void {
  if (isWeCodeDataDirIsolated()) {
    // setDataBaseDir 优先于 env 与 homedir；后续 desktopRuntimeEnv 会据此把
    // ZCODE_DATA_BASE_DIR 下发给 host/agent 子进程，保证全链路同一数据根。
    setDataBaseDir(resolveWeCodeDataBaseDir());
    return;
  }
  // 开发态或用户显式配置：沿用官方引导（读 ~/.zcode/v2/setting.json 的覆盖项）。
  applyEarlyDataBaseDirBootstrap();
}

applyWeCodeDataDirBootstrap();

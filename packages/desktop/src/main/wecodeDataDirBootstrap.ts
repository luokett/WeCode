/**
 * WeCode 独立数据目录引导（自有文件；移植官方更新时不要被覆盖）。
 *
 * 问题：WeCode 与用户已装的官方 ZCode 共用 `~/.zcode/`，两者同时运行会写同一份
 * SQLite 与凭据，互相干扰；「额度管理器」切换账号也会改到官方客户端的登录态。
 *
 * 方案：打包版把**数据根目录段名**从官方写死的 `.zcode` 换成 `.wecode`
 * （通过 ZCODE_DATA_ROOT_DIR_NAME 下发），于是数据落在 `~/.wecode/{v2,cli,...}`。
 *
 * 为什么不是「把基准目录改成 ~/.wecode」：那样官方代码里写死的 `.zcode` 段会
 * 拼在下面，得到 `~/.wecode/.zcode/...`——既难看，又让人以为里面还藏着一套
 * 官方目录。改段名后结构与官方完全同构，只是名字换了：
 *
 *   官方：~/.zcode/{v2,cli,skills,...}
 *   WeCode：~/.wecode/{v2,cli,skills,...}
 *
 * 仍然只对打包版生效：开发态沿用官方引导，便于继承登录态调试；
 * 用户/环境显式指定过数据根（ZCODE_DATA_BASE_DIR）时尊重其选择。
 */
import { homedir } from "node:os";
import { join } from "node:path";
import { app } from "electron";
import { ZCODE_DATA_ROOT_DIR_NAME_ENV } from "@zcode/shared";
import { setDataBaseDir } from "@zcode/services/node";
import { applyEarlyDataBaseDirBootstrap } from "./desktopDataBaseDirBootstrap.js";
import { migrateLegacyNestedDataDir } from "./wecodeDataDirMigration.js";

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
 * WeCode 打包版的 setting.json 路径（`~/.wecode/v2/setting.json`）。
 *
 * 供 main 进程最早期引导（硬件加速等）读取**自己的**配置，
 * 而不是官方客户端 `~/.zcode/v2/setting.json`。
 */
export function resolveWeCodeSettingsFilePath(homePath: string = homedir()): string {
  return join(resolveWeCodeDataBaseDir(homePath), "v2", "setting.json");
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
  const dataRoot = resolveWeCodeDataBaseDir(homePath);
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
 *
 * 注意：这里改的是**目录段名**（`.zcode` → `.wecode`），不调用 setDataBaseDir，
 * 基准目录仍是家目录；services 的 getZCodeDataRootDir() 会据此得到 `~/.wecode`。
 * 这样主进程与 CLI/services 用同一份规则，不会出现一边写 `~/.wecode`、
 * 一边写 `~/.wecode/.zcode` 的路径分裂。
 */
export function applyWeCodeDataDirBootstrap(): void {
  if (isWeCodeDataDirIsolated()) {
    // 旧布局（~/.wecode/.zcode/*）先搬到新布局（~/.wecode/*），
    // 必须在任何路径被读取之前完成，否则会读到空目录。
    migrateLegacyNestedDataDir(resolveWeCodeDataBaseDir());
    process.env[ZCODE_DATA_ROOT_DIR_NAME_ENV] = WECODE_DATA_ROOT_DIR_NAME;
    // 显式清掉可能从 shell 继承的自定义数据根，避免 services 侧 envDataBaseDir
    // 在模块加载时已被捕获成非家目录值，导致 joinZCodeDataRoot 拼到错的地方。
    delete process.env.ZCODE_DATA_BASE_DIR;
    // 显式置空：joinZCodeDataRoot 已带上 `.wecode` 段，无需再叠加基准目录。
    setDataBaseDir(null);
    return;
  }
  // 开发态或用户显式配置：沿用官方引导（读 ~/.zcode/v2/setting.json 的覆盖项）。
  applyEarlyDataBaseDirBootstrap();
}

applyWeCodeDataDirBootstrap();

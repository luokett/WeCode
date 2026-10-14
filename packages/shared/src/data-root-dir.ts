/**
 * 数据根目录段名（官方 `~/.zcode` 里 `.zcode` 这一段）。
 *
 * 官方语义固定是 `.zcode`。WeCode 打包版把它改成 `.wecode`，于是数据落在
 * `~/.wecode/{v2,cli,skills,...}`：既与官方 `~/.zcode` 完全隔离，又不会出现
 * 「`~/.wecode/.zcode`」这种把官方目录名嵌进去的别扭结构。
 *
 * 为什么用环境变量而不是常量：桌面主进程在启动最早期（wecodeDataDirBootstrap）
 * 写入一次，main/services/host/CLI/agent 全链路读写同一个值，保证不会把数据
 * 劈成两套路径（主进程写 `~/.wecode`、CLI 却写 `~/.wecode/.zcode` 这种）。
 */
import { join } from "node:path";

export const ZCODE_DATA_ROOT_DIR_NAME_ENV = "ZCODE_DATA_ROOT_DIR_NAME";

/** 官方默认目录名；未设置环境变量时（开发态、官方客户端）走这个值。 */
export const DEFAULT_ZCODE_DATA_ROOT_DIR_NAME = ".zcode";

/**
 * 解析当前生效的数据根目录段名。
 *
 * - 未设置环境变量 → `.zcode`（官方行为完全不变）
 * - 设为非空字符串 → 用该名字（WeCode 是 `.wecode`）
 * - 显式设为空串 → 不额外加一层
 */
export function resolveZCodeDataRootDirName(
  env: Record<string, string | undefined> = process.env,
): string {
  const raw = env[ZCODE_DATA_ROOT_DIR_NAME_ENV];
  if (raw === undefined) {
    return DEFAULT_ZCODE_DATA_ROOT_DIR_NAME;
  }
  return raw.trim();
}

/**
 * 在给定基准目录下拼出数据根路径（等价官方 `join(baseDir, ".zcode")`）。
 *
 * 所有「用户级数据根」的拼接都应改用这个函数：官方走 `.zcode`，
 * WeCode 通过环境变量走到 `.wecode`，两边代码同一份。
 */
export function joinZCodeDataRoot(
  baseDir: string,
  ...segments: string[]
): string {
  const dirName = resolveZCodeDataRootDirName();
  return join(baseDir, ...(dirName ? [dirName] : []), ...segments);
}

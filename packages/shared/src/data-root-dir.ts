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
 *
 * 为什么路径拼接自己写、不用 `node:path`：本模块会被 `@zcode/shared` 的 barrel
 * 重新导出，而那个 barrel 同时是沙箱 preload 的依赖。沙箱里只允许 require
 * electron / events / timers / url，一旦本模块 import `node:path`，打包产物就会在
 * preload 顶层留下 `require("path")`，preload 加载失败会让整个界面白屏
 * （初始页面一个字都没有）。所以这里只做纯字符串拼接，不碰任何 node 内建模块。
 */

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
 * 平台分隔符。本模块不能 import `node:path`（见文件头注释），但官方语义就是
 * `path.join`，输出必须逐字节一致（单测直接拿 `join(...)` 比对），所以这里按
 * `process.platform` 取。`typeof process` 守卫是防止模块被打到浏览器侧时直接抛错。
 */
const PATH_SEPARATOR =
  typeof process === "undefined" || process.platform !== "win32" ? "/" : "\\";

/** 按 `node:path.join` 的拆段规则：忽略空段与 `.`，两种分隔符一视同仁。 */
function splitPathSegments(value: string): string[] {
  return value.split(/[\\/]+/).filter((piece) => piece.length > 0 && piece !== ".");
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
  const pieces: string[] = [];
  for (const value of [baseDir, dirName, ...segments]) {
    if (!value) continue;
    pieces.push(...splitPathSegments(value));
  }
  if (pieces.length === 0) {
    return "";
  }
  const joined = pieces.join(PATH_SEPARATOR);
  return resolveRootPrefix(baseDir) + joined;
}

/**
 * 拆段后会丢掉的开头分隔符，按情况补回来：
 * - UNC（`\\server\share`）补两个
 * - POSIX 绝对路径（`/home/u`）补一个
 * - Windows 盘符（`C:\Users\x`）不用补，盘符本身就在第一段里
 */
function resolveRootPrefix(baseDir: string): string {
  if (/^[\\/]{2}[^\\/]/.test(baseDir)) {
    return PATH_SEPARATOR + PATH_SEPARATOR;
  }
  if (/^[\\/]/.test(baseDir) && !/^[A-Za-z]:/.test(baseDir)) {
    return PATH_SEPARATOR;
  }
  return "";
}

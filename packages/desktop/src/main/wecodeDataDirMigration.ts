/**
 * WeCode 数据目录一次性迁移（自有文件；无 electron 依赖，便于单测）。
 *
 * 旧版本用「改基准目录」实现隔离，数据落在 `~/.wecode/.zcode/*`；
 * 新版本改成「改目录段名」，数据落到 `~/.wecode/*`。不迁移的话，用户升级后
 * 会看到空的会话列表（数据其实还在旧路径下），登录态也一起丢。
 *
 * 语义：只在目标不存在时搬，绝不覆盖新版本已经写下的数据；同名目录递归合并。
 */
import { existsSync, mkdirSync, readdirSync, renameSync, rmdirSync } from "node:fs";
import { join } from "node:path";

/** 把 srcDir 里 toDir 不存在的子项递归搬过去；已存在的保留目标版本。 */
function mergeDirectoryMissingEntries(srcDir: string, toDir: string): void {
  mkdirSync(toDir, { recursive: true });
  for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
    const from = join(srcDir, entry.name);
    const to = join(toDir, entry.name);
    try {
      if (!existsSync(to)) {
        renameSync(from, to);
      } else if (entry.isDirectory()) {
        mergeDirectoryMissingEntries(from, to);
      }
    } catch {
      // ignore：单个条目失败不影响其余迁移。
    }
  }
}

/**
 * 把旧布局 `{newRoot}/.zcode/*` 搬到 `{newRoot}/*`。
 *
 * @param newRoot 新版数据根（WeCode 是 `~/.wecode`）
 * @returns 是否真的执行了迁移
 */
export function migrateLegacyNestedDataDir(newRoot: string): boolean {
  const legacyRoot = join(newRoot, ".zcode");
  if (!existsSync(legacyRoot)) {
    return false;
  }
  mkdirSync(newRoot, { recursive: true });
  for (const entry of readdirSync(legacyRoot, { withFileTypes: true })) {
    const from = join(legacyRoot, entry.name);
    const to = join(newRoot, entry.name);
    try {
      if (!existsSync(to)) {
        renameSync(from, to);
        continue;
      }
      if (entry.isDirectory()) {
        mergeDirectoryMissingEntries(from, to);
      }
      // 目标是文件且已存在：保留新版本的文件，跳过。
    } catch {
      // 迁移失败不能挡住启动：旧数据仍在，用户可手动搬或重新登录。
    }
  }
  // 旧根被搬空后删掉，避免下次启动重复扫描；非空（例如权限问题）就留原样。
  try {
    rmdirSync(legacyRoot);
  } catch {
    // ignore
  }
  return true;
}

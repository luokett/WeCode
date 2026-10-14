/**
 * WeCode 数据目录一次性迁移（自有文件；无 electron 依赖，便于单测）。
 *
 * 旧版本用「改基准目录」实现隔离，数据落在 `~/.wecode/.zcode/*`；
 * 新版本改成「改目录段名」，数据落到 `~/.wecode/*`。不迁移的话，用户升级后
 * 会看到空的会话列表（数据其实还在旧路径下），登录态也一起丢。
 *
 * 语义：只在目标不存在时搬，绝不覆盖新版本已经写下的数据；同名目录递归合并。
 *
 * 除了搬文件，还要改配置里的旧路径：早期版本的迁移只搬文件、没动
 * `setting.json`，于是 `lastWorkspaceSession` / `recentProjects` 仍写着
 * `~/.wecode/.zcode/workspace/default`。启动时 startupWorkspace 发现该目录不存在，
 * 就退化成「只读恢复」，首屏显示「尚未打开项目」。
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmdirSync,
  writeFileSync,
} from "node:fs";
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
 * @returns 是否真的搬了文件
 */
function moveLegacyNestedDataDir(newRoot: string): boolean {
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

/** 分隔符归一化：比较路径前缀时两种分隔符一视同仁。 */
function normalizePathForCompare(value: string): string {
  return value.replace(/[\\/]+/g, "/").replace(/\/+$/, "");
}

/**
 * 把「就是旧根」或「旧根下的路径」换成新根下的同位置路径；其它字符串原样返回。
 * 只认前缀，避免误伤恰好含 `.zcode` 字样的普通文本（例如日志路径、说明文案）。
 */
function rewriteLegacyRootPrefix(value: string, legacyRoot: string, newRoot: string): string {
  const normalizedValue = normalizePathForCompare(value);
  const normalizedLegacy = normalizePathForCompare(legacyRoot);
  const normalizedNew = normalizePathForCompare(newRoot);
  const lowerValue = normalizedValue.toLowerCase();
  const lowerLegacy = normalizedLegacy.toLowerCase();
  if (lowerValue !== lowerLegacy && !lowerValue.startsWith(`${lowerLegacy}/`)) {
    return value;
  }
  // 用原值里实际出现的分隔符拼回（配置里存的是原生路径：Windows 是 `\`）。
  const separator = value.includes("\\") ? "\\" : "/";
  const rest = normalizedValue.slice(normalizedLegacy.length);
  return (normalizedNew + rest).replace(/\//g, separator);
}

/** 递归改写 JSON 里所有指向旧根的字符串。 */
function rewriteLegacyRootStrings(
  node: unknown,
  legacyRoot: string,
  newRoot: string,
): { value: unknown; changed: boolean } {
  if (typeof node === "string") {
    const rewritten = rewriteLegacyRootPrefix(node, legacyRoot, newRoot);
    return rewritten === node
      ? { value: node, changed: false }
      : { value: rewritten, changed: true };
  }
  if (Array.isArray(node)) {
    let changed = false;
    const value = node.map((entry) => {
      const result = rewriteLegacyRootStrings(entry, legacyRoot, newRoot);
      changed = changed || result.changed;
      return result.value;
    });
    return { value, changed };
  }
  if (node && typeof node === "object") {
    let changed = false;
    const value: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(node as Record<string, unknown>)) {
      const result = rewriteLegacyRootStrings(entry, legacyRoot, newRoot);
      changed = changed || result.changed;
      value[key] = result.value;
    }
    return { value, changed };
  }
  return { value: node, changed: false };
}

/**
 * 把 `{newRoot}/v2/setting.json` 里指向旧根的路径改成新根。
 *
 * @returns 是否真的改写了文件
 */
export function rewriteLegacyWorkspacePathsInSettings(newRoot: string): boolean {
  const settingsFile = join(newRoot, "v2", "setting.json");
  let raw: string;
  try {
    raw = readFileSync(settingsFile, "utf-8");
  } catch {
    return false; // 还没有设置文件，没什么可改
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return false; // 坏文件交给官方引导的兜底逻辑，不在这里修
  }
  const { value, changed } = rewriteLegacyRootStrings(
    parsed,
    join(newRoot, ".zcode"),
    newRoot,
  );
  if (!changed) {
    return false;
  }
  try {
    writeFileSync(settingsFile, `${JSON.stringify(value, null, 2)}\n`, "utf-8");
    return true;
  } catch {
    return false; // 写不进去也不该挡住启动：只是启动回落到只读恢复而已
  }
}

/**
 * 一次性迁移入口：先搬旧布局的文件，再把配置里的旧路径改掉。
 *
 * 改配置这步与「旧目录是否还在」无关：早期版本可能已经搬过文件、却把配置留在旧路径上，
 * 所以每次启动都跑一遍（幂等，读不到或没变化就立刻返回）。
 *
 * @param newRoot 新版数据根（WeCode 是 `~/.wecode`）
 * @returns 是否真的搬了文件
 */
export function migrateLegacyNestedDataDir(newRoot: string): boolean {
  const movedFiles = moveLegacyNestedDataDir(newRoot);
  rewriteLegacyWorkspacePathsInSettings(newRoot);
  return movedFiles;
}

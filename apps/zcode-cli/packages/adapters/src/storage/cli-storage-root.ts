import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { joinZCodeDataRoot } from "@zcode/shared";

/**
 * ZCode 数据根（等价于官方 `~/.zcode`）。
 *
 * 官方 CLI 默认只认 `homedir()`；桌面端可以用官方 env `ZCODE_STORAGE_DIR` 把整棵 CLI 数据
 * 挪到别的数据根（WeCode 借此与官方 ZCode 隔离）。env 直接指向 `.../cli` 时按 CLI 根反推
 * 数据根，语义与 bootstrap 的 `getCliStorageRoot` 保持一致。
 */
export function resolveZCodeDataRoot(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.ZCODE_STORAGE_DIR?.trim();
  if (!configured) {
    return joinZCodeDataRoot(homedir());
  }
  return basename(configured) === "cli" ? dirname(configured) : configured;
}

/** CLI 数据根（`{数据根}/cli`）：会话库、插件、exec、log、rollout 等都挂在它下面。 */
export function resolveCliStorageRoot(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.ZCODE_STORAGE_DIR?.trim();
  if (configured && basename(configured) === "cli") {
    return configured;
  }
  return join(resolveZCodeDataRoot(env), "cli");
}

import { ZCODE_PRODUCT_FLAVOR } from "@zcode/shared";

/**
 * WeCode 更新策略（自有文件；移植官方更新时不要被覆盖）。
 *
 * 背景：打包版一旦挂上**官方** feed，只会把客户端更新回官方 ZCode 并覆盖品牌；
 * 启动期强更 gate 还会请求官方 `/api/v1/client/configs`，命中最低版本要求会直接退出。
 * 因此 WeCode 用**自己的更新源**：Cloudflare R2 桶 `wecode-releases` + 自定义域名
 * `https://dl.luonew.fun`（出流量免费，成本可控）。
 *
 * 发布链路：打包产物 `dist/latest.yml` + 安装包 + blockmap 由
 * `D:\zcode-product\scripts\publish-wecode-release.mjs` 整理并上传（走 wrangler）。
 *
 * 注意：`latest.yml` 里的 `files[].url` 必须是**绝对地址**——更新器的解析基准是
 * manifest 所在域的根（`new URL("/", manifestUrl)`），相对路径会落到域名根目录。
 */
export const WECODE_AUTO_UPDATE_ENABLED = true;
export const WECODE_FORCE_UPDATE_GUARD_ENABLED = false;

/** 更新 manifest 固定地址（R2 桶 wecode-releases 的 latest.yml）。 */
export const WECODE_UPDATE_MANIFEST_URL = "https://dl.luonew.fun/latest.yml";

/** 是否挂载自动更新器（含菜单/托盘/命令入口）。 */
export function isDesktopAutoUpdateEnabled(): boolean {
  return WECODE_AUTO_UPDATE_ENABLED && ZCODE_PRODUCT_FLAVOR === "production";
}

/** 是否启用启动期远端强制升级 gate。 */
export function isForceUpdateGuardEnabled(): boolean {
  return WECODE_FORCE_UPDATE_GUARD_ENABLED && ZCODE_PRODUCT_FLAVOR === "production";
}

/**
 * WeCode 自己的更新源；未启用时返回 undefined，交回官方的启动参数/环境变量覆盖路径
 * （开发态联调用）。
 */
export function resolveWeCodeUpdateFeedSource(): { url: string } | undefined {
  return isDesktopAutoUpdateEnabled() ? { url: WECODE_UPDATE_MANIFEST_URL } : undefined;
}

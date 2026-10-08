import { ZCODE_PRODUCT_FLAVOR } from "@zcode/shared";

/**
 * WeCode 更新策略（自有文件；移植官方更新时不要被覆盖）。
 *
 * WeCode 明确不做自动更新，原因是打包版一旦挂上官方 feed：
 * 1. 官方 manifest 只会分发 ZCode 安装包，更新会把 WeCode 覆盖回官方品牌；
 * 2. 启动期强更 gate 会请求官方 `/api/v1/client/configs`，命中最低版本要求会直接退出客户端。
 *
 * 日后若要自建更新源，只改本文件：把开关置 true 并补上自己的 feed，
 * 官方那几处判定点无需再动。
 */
export const WECODE_AUTO_UPDATE_ENABLED = false;
export const WECODE_FORCE_UPDATE_GUARD_ENABLED = false;

/** 是否挂载自动更新器（含菜单/托盘/命令入口）。 */
export function isDesktopAutoUpdateEnabled(): boolean {
  return WECODE_AUTO_UPDATE_ENABLED && ZCODE_PRODUCT_FLAVOR === "production";
}

/** 是否启用启动期远端强制升级 gate。 */
export function isForceUpdateGuardEnabled(): boolean {
  return WECODE_FORCE_UPDATE_GUARD_ENABLED && ZCODE_PRODUCT_FLAVOR === "production";
}

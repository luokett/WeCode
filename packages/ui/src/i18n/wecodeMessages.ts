/**
 * WeCode 自有文案（覆盖层）。
 *
 * 为什么不写进官方语言包：
 * 官方语言包每次发版都会变动，把我们的文案写进去会导致合并冲突。
 * 这里单独维护，在 IntlProvider 加载时合并进消息表。
 *
 * 新增自有功能的文案请加在这里，不要动 locales/ 下的官方文件。
 */

/** 中文文案 */
export const WECODE_MESSAGES_ZH_CN: Record<string, string> = {
  "settings.accountBilling.title": "账户与充值",
  "settings.accountBilling.changeServer": "更改服务器",
  "settings.accountBilling.openBrowser": "浏览器打开",
  "settings.accountBilling.loadFailed": "面板加载失败",
  "settings.accountBilling.invalidUrl": "地址无效，需以 http:// 或 https:// 开头",
};

/** 英文文案 */
export const WECODE_MESSAGES_EN_US: Record<string, string> = {
  "settings.accountBilling.title": "Account & Billing",
  "settings.accountBilling.changeServer": "Change server",
  "settings.accountBilling.openBrowser": "Open in browser",
  "settings.accountBilling.loadFailed": "Failed to load panel",
  "settings.accountBilling.invalidUrl": "Invalid URL — must start with http:// or https://",
};

/** 按语言取自有文案 */
export function wecodeMessagesFor(locale: "zh-CN" | "en-US"): Record<string, string> {
  return locale === "zh-CN" ? WECODE_MESSAGES_ZH_CN : WECODE_MESSAGES_EN_US;
}

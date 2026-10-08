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

  // 额度管理器（多账号，见 REQUIREMENTS R2）
  "settings.accountVault.title": "额度管理器",
  "settings.accountVault.add": "添加账号",
  "settings.accountVault.adding": "等待浏览器授权…",
  "settings.accountVault.added": "已添加账号「{name}」",
  "settings.accountVault.addTimeout": "未检测到新账号登录完成，请重试",
  "settings.accountVault.addFailed": "添加账号失败，请重试",
  "settings.accountVault.inUse": "使用中",
  "settings.accountVault.current": "当前",
  "settings.accountVault.switch": "切换",
  "settings.accountVault.switched": "已切换到「{name}」",
  "settings.accountVault.switchFailed": "切换账号失败",
  "settings.accountVault.removeTitle": "移除账号",
  "settings.accountVault.removeConfirm": "确定从列表移除「{name}」？凭据会一并删除，可重新登录添加。",
  "settings.accountVault.removeAction": "移除",
  "settings.accountVault.empty": "还没有账号，点「添加账号」登录一个 Z.ai 账号。",
  "settings.accountVault.balanceLoading": "额度查询中…",
  "settings.accountVault.balanceRemaining": "剩余额度 {percent}%",
  "settings.accountVault.balanceExpired": "凭据已过期，需重新登录",
  "settings.accountVault.balanceError": "额度查询失败",
  "settings.accountVault.balanceUnknown": "已开通免费套餐，额度未知",
  "settings.accountVault.noPlan": "无可用免费套餐",
  "settings.accountVault.restart": "重启应用",
  "settings.accountVault.restartHint": "切换后模型请求已使用新账号；重启可同步界面显示。",
  "settings.accountVault.oauthError": "登录失败，请重试",
  "settings.accountVault.riskNotice":
    "多账号共用可能触发官方风控（阈值不公开），账号安全由使用者自行承担。本功能为手动切换，不做自动轮换。",
};

/** 英文文案 */
export const WECODE_MESSAGES_EN_US: Record<string, string> = {
  "settings.accountBilling.title": "Account & Billing",
  "settings.accountBilling.changeServer": "Change server",
  "settings.accountBilling.openBrowser": "Open in browser",
  "settings.accountBilling.loadFailed": "Failed to load panel",
  "settings.accountBilling.invalidUrl": "Invalid URL — must start with http:// or https://",

  // Account vault (multi-account, see REQUIREMENTS R2)
  "settings.accountVault.title": "Quota Manager",
  "settings.accountVault.add": "Add account",
  "settings.accountVault.adding": "Waiting for browser authorization…",
  "settings.accountVault.added": "Added account \"{name}\"",
  "settings.accountVault.addTimeout": "New account login was not detected — please retry",
  "settings.accountVault.addFailed": "Failed to add account — please retry",
  "settings.accountVault.inUse": "In use",
  "settings.accountVault.current": "Current",
  "settings.accountVault.switch": "Switch",
  "settings.accountVault.switched": "Switched to \"{name}\"",
  "settings.accountVault.switchFailed": "Failed to switch account",
  "settings.accountVault.removeTitle": "Remove account",
  "settings.accountVault.removeConfirm":
    "Remove \"{name}\" from the list? Its credentials will be deleted; you can log in again to re-add it.",
  "settings.accountVault.removeAction": "Remove",
  "settings.accountVault.empty": "No accounts yet — click \"Add account\" to sign in a Z.ai account.",
  "settings.accountVault.balanceLoading": "Checking quota…",
  "settings.accountVault.balanceRemaining": "{percent}% quota remaining",
  "settings.accountVault.balanceExpired": "Credentials expired — sign in again",
  "settings.accountVault.balanceError": "Failed to query quota",
  "settings.accountVault.balanceUnknown": "Free plan active, quota unknown",
  "settings.accountVault.noPlan": "No free plan available",
  "settings.accountVault.restart": "Restart app",
  "settings.accountVault.restartHint":
    "Model requests already use the new account; restart to sync the UI display.",
  "settings.accountVault.oauthError": "Login failed — please retry",
  "settings.accountVault.riskNotice":
    "Sharing multiple accounts may trigger official abuse controls (thresholds undisclosed); account safety is the user's own responsibility. This feature switches manually and never rotates automatically.",
};

/** 按语言取自有文案 */
export function wecodeMessagesFor(locale: "zh-CN" | "en-US"): Record<string, string> {
  return locale === "zh-CN" ? WECODE_MESSAGES_ZH_CN : WECODE_MESSAGES_EN_US;
}

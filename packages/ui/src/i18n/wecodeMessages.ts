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
  "settings.accountBilling.loadFailed": "面板加载失败",
  // 账户与充值（原生面板）
  "settings.accountBilling.tabLogin": "登录",
  "settings.accountBilling.tabRegister": "注册",
  "settings.accountBilling.email": "邮箱",
  "settings.accountBilling.password": "密码",
  "settings.accountBilling.passwordHint": "至少 6 个字符",
  "settings.accountBilling.inviteCode": "邀请码",
  "settings.accountBilling.verifyCode": "邮箱验证码",
  "settings.accountBilling.codePlaceholder": "6 位数字",
  "settings.accountBilling.sendCode": "获取验证码",
  "settings.accountBilling.resendIn": "{seconds}s 后重发",
  "settings.accountBilling.codeSent": "验证码已发送，请查收邮箱",
  "settings.accountBilling.emailRequired": "请先填写邮箱",
  "settings.accountBilling.inviteRequired": "请先填写邀请码",
  "settings.accountBilling.login": "登录",
  "settings.accountBilling.register": "注册",
  "settings.accountBilling.emailDisabled": "当前未开放邮箱登录，请联系管理员。",
  "settings.accountBilling.credits": "积分",
  "settings.accountBilling.totalSpent": "累计消费 ",
  "settings.accountBilling.requestsLabel": "请求次数 ",
  "settings.accountBilling.logout": "退出登录",
  "settings.accountBilling.redeemTitle": "兑换码充值",
  "settings.accountBilling.redeem": "兑换",
  "settings.accountBilling.redeemSuccess": "兑换成功，+{amount} 积分，当前余额 {balance}",
  "settings.accountBilling.keysTitle": "API 密钥",
  "settings.accountBilling.newKey": "生成新密钥",
  "settings.accountBilling.newKeyHint": "密钥仅显示这一次，请立即保存：",
  "settings.accountBilling.copy": "复制",
  "settings.accountBilling.copied": "已复制",
  "settings.accountBilling.noKeys": "还没有密钥",
  "settings.accountBilling.revokeTitle": "吊销密钥",
  "settings.accountBilling.revokeConfirm": "确定吊销密钥 {prefix}…？使用该密钥的调用会立即失败。",
  "settings.accountBilling.revokeAction": "吊销",
  "settings.accountBilling.link": "一键接入",
  "settings.accountBilling.linkNow": "接入并开始使用",
  "settings.accountBilling.relink": "重新接入",
  "settings.accountBilling.linkHint": "自动创建模型供应商，无需手动填地址。",
  "settings.accountBilling.linkedHint": "已接入，可直接在模型选择器中使用。",
  "settings.accountBilling.linked": "接入完成，已添加 {count} 个模型。",
  "settings.accountBilling.linkFailed": "接入失败：{error}",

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

  // 欢迎屏（网关账号登录/注册；覆盖官方 login.title/description 里的 ZCode 字样）
  "login.title": "WeCode",
  "login.description": "登录或注册账号，自动完成模型接入",
  "login.wecode.emailPlaceholder": "邮箱",
  "login.wecode.passwordPlaceholder": "密码",
  "login.wecode.submit": "登录并接入",
  "login.wecode.register": "注册并接入",
  "login.wecode.loggingIn": "正在登录…",
  "login.wecode.registering": "正在注册…",
  "login.wecode.provisioning": "正在接入…",
  "login.wecode.fillRequired": "请填写邮箱和密码",
  "login.wecode.codeRequired": "请填写邮箱验证码",
  "login.wecode.provisionFailed":
    "自动接入未完成：{error}。可先进入应用，稍后在「设置 → 账户与充值」中一键接入。",
  "login.wecode.enterAnyway": "直接进入应用",
  "login.wecode.backToGate": "返回 WeCode 账号登录",
};

/** 英文文案 */
export const WECODE_MESSAGES_EN_US: Record<string, string> = {
  "settings.accountBilling.title": "Account & Billing",
  "settings.accountBilling.loadFailed": "Failed to load panel",
  // Account & billing (native panel)
  "settings.accountBilling.tabLogin": "Sign in",
  "settings.accountBilling.tabRegister": "Sign up",
  "settings.accountBilling.email": "Email",
  "settings.accountBilling.password": "Password",
  "settings.accountBilling.passwordHint": "At least 6 characters",
  "settings.accountBilling.inviteCode": "Invite code",
  "settings.accountBilling.verifyCode": "Email code",
  "settings.accountBilling.codePlaceholder": "6 digits",
  "settings.accountBilling.sendCode": "Send code",
  "settings.accountBilling.resendIn": "Resend in {seconds}s",
  "settings.accountBilling.codeSent": "Code sent — check your inbox",
  "settings.accountBilling.emailRequired": "Enter your email first",
  "settings.accountBilling.inviteRequired": "Enter your invite code first",
  "settings.accountBilling.login": "Sign in",
  "settings.accountBilling.register": "Sign up",
  "settings.accountBilling.emailDisabled": "Email sign-in is currently disabled. Contact the administrator.",
  "settings.accountBilling.credits": "credits",
  "settings.accountBilling.totalSpent": "Total spent ",
  "settings.accountBilling.requestsLabel": "Requests ",
  "settings.accountBilling.logout": "Sign out",
  "settings.accountBilling.redeemTitle": "Redeem code",
  "settings.accountBilling.redeem": "Redeem",
  "settings.accountBilling.redeemSuccess": "Redeemed +{amount} credits; balance {balance}",
  "settings.accountBilling.keysTitle": "API keys",
  "settings.accountBilling.newKey": "Generate key",
  "settings.accountBilling.newKeyHint": "This key is shown only once — save it now:",
  "settings.accountBilling.copy": "Copy",
  "settings.accountBilling.copied": "Copied",
  "settings.accountBilling.noKeys": "No keys yet",
  "settings.accountBilling.revokeTitle": "Revoke key",
  "settings.accountBilling.revokeConfirm":
    "Revoke key {prefix}…? Requests using it will fail immediately.",
  "settings.accountBilling.revokeAction": "Revoke",
  "settings.accountBilling.link": "One-click setup",
  "settings.accountBilling.linkNow": "Connect and start using",
  "settings.accountBilling.relink": "Reconnect",
  "settings.accountBilling.linkHint":
    "Creates the model provider automatically — no manual URL entry.",
  "settings.accountBilling.linkedHint": "Connected — usable from the model picker now.",
  "settings.accountBilling.linked": "Connected. Added {count} model(s).",
  "settings.accountBilling.linkFailed": "Setup failed: {error}",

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

  // Welcome screen (gateway account sign-in / sign-up)
  "login.title": "WeCode",
  "login.description": "Sign in or create an account — model access is set up automatically",
  "login.wecode.emailPlaceholder": "Email",
  "login.wecode.passwordPlaceholder": "Password",
  "login.wecode.submit": "Sign in & connect",
  "login.wecode.register": "Sign up & connect",
  "login.wecode.loggingIn": "Signing in…",
  "login.wecode.registering": "Creating account…",
  "login.wecode.provisioning": "Connecting…",
  "login.wecode.fillRequired": "Enter your email and password",
  "login.wecode.codeRequired": "Enter the email verification code",
  "login.wecode.provisionFailed":
    "Auto-connect didn't finish: {error}. You can continue and use \"Account & Billing\" in Settings later.",
  "login.wecode.enterAnyway": "Enter the app anyway",
  "login.wecode.backToGate": "Back to WeCode sign-in",
};

/** 按语言取自有文案 */
export function wecodeMessagesFor(locale: "zh-CN" | "en-US"): Record<string, string> {
  return locale === "zh-CN" ? WECODE_MESSAGES_ZH_CN : WECODE_MESSAGES_EN_US;
}

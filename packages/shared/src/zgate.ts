/**
 * WeCode 计费网关（api.luonew.fun）账户面板的跨进程类型。
 *
 * 为什么放在 shared：这些类型要同时被 host 服务（实现）与渲染层（调用）使用，
 * 通过 RPC 传输，所以必须在共享包定义，不能只在 services 或 ui 里。
 *
 * 网关是自建的 Cloudflare Worker，接口不带 CORS 头，故渲染层不能直连，
 * 统一经 IZGateService 在 host 侧发起请求。
 */

/** 登录/注册返回的会话 */
export interface ZGateSession {
  token: string;
  user: ZGateUser;
}

/** 网关用户信息 */
export interface ZGateUser {
  id: string;
  username: string;
  balance: number;
  total_spent: number;
  status: string;
  created_at?: string;
  email?: string | null;
  invite_code?: string | null;
  wx_nickname?: string | null;
  wx_avatar?: string | null;
}

/** 用量摘要 */
export interface ZGateUsageSummary {
  requests: number;
  input_tokens: number;
  output_tokens: number;
  cost: number;
}

/** 账户概览（用户 + 用量） */
export interface ZGateAccountOverview {
  user: ZGateUser;
  summary: ZGateUsageSummary;
}

/** API 密钥条目 */
export interface ZGateApiKey {
  id: string;
  name?: string | null;
  key_prefix: string;
  status: string;
  created_at?: string;
  last_used_at?: string | null;
}

/** 创建密钥的返回（含明文，仅此一次可见） */
export interface ZGateCreatedApiKey {
  api_key: string;
}

/** 兑换结果 */
export interface ZGateRedeemResult {
  amount: number;
  balance: number;
}

/** 充值档位（管理员后台可改；1 元 = 100 积分 + 每笔赠送） */
export interface ZGateRechargePlan {
  id: string;
  amount_cents: number;
  credits: number;
  bonus: number;
}

/** 半自动支付收款信息（管理员在后台维护） */
export interface ZGateManualPayInfo {
  enabled: boolean;
  /** 文字版收款账号（旧版字段，可能缺省） */
  wechat?: string;
  alipay?: string;
  account_name?: string;
  instructions?: string;
  /** 收款码图片地址（需携带 token 请求，App 侧转 data URL 展示） */
  qr_url?: string | null;
}

/** 充值档位 + 收款信息（/api/user/plans 返回） */
export interface ZGateRechargePlans {
  plans: ZGateRechargePlan[];
  manual_pay: ZGateManualPayInfo;
}

/** 用量记录：按天 + 按模型聚合的一行（客户端「使用记录」用） */
export interface ZGateUsageReportRow {
  /** YYYY-MM-DD（北京时间切天） */
  day: string;
  model: string | null;
  requests: number;
  input_tokens: number;
  /** 其中命中上游缓存的输入 token */
  cached_tokens: number;
  output_tokens: number;
  cost: number;
}

/** 用量聚合结果（days: 查询天数；rows: 天+模型的扁平行，客户端自行按天分组） */
export interface ZGateUsageReport {
  days: number;
  rows: ZGateUsageReportRow[];
}

/** 用户提交的充值申请（线下转账 → 管理员确认到账） */
export interface ZGateRechargeRequest {
  id: string;
  plan_id?: string | null;
  amount_cents: number;
  credits: number;
  /** pending | confirmed | rejected */
  status: string;
  user_note?: string | null;
  admin_note?: string | null;
  created_at?: number;
  settled_at?: number | null;
}

/** 站内消息（管理员发布，App 拉未读并弹窗提醒） */
export interface ZGateAnnouncement {
  id: string;
  title: string;
  body: string;
  created_at: number;
  read: boolean;
}

/** 网关登录方式（用于面板按实际配置渲染） */
export interface ZGateAuthMethods {
  email_enabled: boolean;
  invite_required: boolean;
  mail_configured: boolean;
}

/** 邮箱注册第一步：发验证码 */
export interface ZGateSendCodeInput {
  email: string;
  inviteCode: string;
}

/** 邮箱注册 */
export interface ZGateEmailRegisterInput {
  email: string;
  password: string;
  code: string;
  inviteCode: string;
}

/** 邮箱登录 */
export interface ZGateEmailLoginInput {
  email: string;
  password: string;
}

/** 网关调用结果：失败时带用户可读原因，不抛异常穿透 RPC */
export type ZGateResult<T> = { ok: true; data: T } | { ok: false; error: string };

/** 网关公布的模型条目（/v1/models） */
export interface ZGateModelDescriptor {
  id: string;
  object?: string;
  owned_by?: string;
}

/** 网关地址覆盖（用户可在面板里改） */
export interface ZGateOriginConfig {
  origin: string;
}

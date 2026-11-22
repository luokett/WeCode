/**
 * WeCode 账户中心（New API）跨进程类型。
 *
 * 后端：QuantumNous/new-api v1.0.0-rc.51，域名仍为 https://api.luonew.fun。
 * 额度单位：服务端 quota 以 100 单位 = 1 积分；界面展示时 ÷100 并保留 2 位小数。
 * 这些类型同时被 host 服务（实现）与渲染层（调用）使用，必须放 shared。
 */

/** 网关调用结果：失败时带用户可读原因，不抛异常穿透 RPC */
export type ZGateResult<T> = { ok: true; data: T } | { ok: false; error: string };

/** 账户用户信息（/api/user/self 的子集） */
export interface ZGateUser {
  id: number | string;
  username: string;
  email?: string | null;
  display_name?: string | null;
  group?: string | null;
  status?: string | number | null;
}

/** 登录返回的会话（access_token 由服务内部持有，不在渲染层流转） */
export interface ZGateSession {
  user: ZGateUser;
}

/** 账户概览：额度单位为服务端原始单位（100 单位 = 1 积分） */
export interface ZGateAccountOverview {
  user: ZGateUser;
  quotaUnits: number;
  usedQuotaUnits: number;
  requestCount: number;
}

/** 令牌条目（New API /api/token/ 列表；key 是打码后的，明文需专用接口取） */
export interface ZGateApiToken {
  id: number;
  name: string;
  keyMasked: string;
  unlimitedQuota: boolean;
  expiredTime: number;
  createdTime?: number;
  status?: number;
}

/** 查/建令牌的结果：apiKey 已拼接 "sk-" 前缀，可直接写进 provider 配置 */
export interface ZGateCreatedToken {
  tokenId: number;
  apiKey: string;
}

/** 用量明细：按天 + 按模型聚合的一行（客户端「使用记录」用） */
export interface ZGateUsageReportRow {
  /** YYYY-MM-DD（客户端本地时区切天） */
  day: string;
  model: string | null;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  /** 消耗积分（已 ÷100） */
  costCredits: number;
}

/** 用量聚合结果 */
export interface ZGateUsageReport {
  days: number;
  rows: ZGateUsageReportRow[];
  totalRequests: number;
  totalCredits: number;
  /** 明细超过单页上限，只聚合了最近一批 */
  truncated: boolean;
}

/** 兑换码结果 */
export interface ZGateRedeemResult {
  message: string;
}

/** 网关公布的模型条目（/v1/models） */
export interface ZGateModelDescriptor {
  id: string;
  object?: string;
  owned_by?: string;
}

/** 登录输入：username 传邮箱字符串（New API 的账号名即邮箱） */
export interface ZGateEmailLoginInput {
  email: string;
  password: string;
}

/** 网关地址覆盖（用户可在面板里改；联调时指向预发实例） */
export interface ZGateOriginConfig {
  origin: string;
}

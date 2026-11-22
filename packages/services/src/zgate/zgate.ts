/**
 * WeCode 账户中心服务（自有文件；移植官方更新时不要被覆盖）。
 *
 * 后端：New API（QuantumNous/new-api，域名仍 https://api.luonew.fun）。
 * 鉴权契约（联调实测）：
 * - 登录 POST /api/user/login {username, password} → data.access_token（JWT，15 分钟）
 *   + Set-Cookie: new_api_refresh（host 侧 fetch 不存 cookie，需手动捕获持久化）
 * - 所有 /api/* 请求：Authorization: Bearer <access_token> + New-Api-User: <user_id>
 * - access_token 过期：POST /api/user/auth/refresh（回放 refresh cookie）→ 重放原请求
 * - 模型接口 /v1/*：Authorization: Bearer sk-<48 位账户令牌>
 */
import type {
  ZGateAccountOverview,
  ZGateApiToken,
  ZGateCreatedToken,
  ZGateEmailLoginInput,
  ZGateModelDescriptor,
  ZGateRedeemResult,
  ZGateResult,
  ZGateSession,
  ZGateUsageReport,
} from "@zcode/shared";
import { ServiceChannels } from "@zcode/shared";
import { createServiceDescriptor } from "../descriptors.js";

export interface IZGateService {
  /** 本地是否保存了可用于恢复登录的 refresh 会话（纯本地读取，无网络）。 */
  hasSavedSession(): Promise<boolean>;

  /** 邮箱 + 密码登录（username 传邮箱字符串，账号与网站通用）。 */
  loginByEmail(input: ZGateEmailLoginInput): Promise<ZGateResult<ZGateSession>>;

  /** 退出登录：清本地会话（不动已接入 provider 的模型密钥）。 */
  logout(): Promise<void>;

  /** 账户概览：quota / used_quota / request_count（单位：100 单位 = 1 积分）。 */
  getAccountOverview(): Promise<ZGateResult<ZGateAccountOverview>>;

  /** 模型清单（GET /v1/models；New API 需携带账户令牌）。 */
  listModels(): Promise<ZGateResult<ZGateModelDescriptor[]>>;

  /** 令牌列表（key 打码；明文只能通过 ensureClientToken/专用接口获取）。 */
  listTokens(): Promise<ZGateResult<ZGateApiToken[]>>;

  /**
   * 查/建 WeCode 专用不限额令牌（unlimited_quota=true、expired_time=-1），
   * 取明文并拼接 "sk-" 前缀返回；同时缓存在本地凭据库供 /v1/models 鉴权。
   */
  ensureClientToken(name: string): Promise<ZGateResult<ZGateCreatedToken>>;

  /** 撤销令牌。 */
  revokeToken(tokenId: number): Promise<ZGateResult<{ ok: true }>>;

  /** 站内公告：单条 HTML（无公告时 data=null）。 */
  getNotice(): Promise<ZGateResult<string | null>>;

  /** 用量明细（/api/log/self 聚合；stat 用于总量口径校验）。 */
  getUsageReport(days: number): Promise<ZGateResult<ZGateUsageReport>>;

  /** 兑换码充值（POST /api/user/topup）。 */
  redeemCode(code: string): Promise<ZGateResult<ZGateRedeemResult>>;

  /** 读取当前面板网关地址（用户可覆盖）。 */
  getPanelOrigin(): Promise<string>;

  /** 设置面板网关地址（联调时指向预发实例，正式域名不变）。 */
  setPanelOrigin(origin: string): Promise<ZGateResult<{ origin: string }>>;

  /** 已接入的 provider ID（避免重复创建）。 */
  getLinkedProviderId(): Promise<string | null>;

  /** 记录/清除已接入的 provider ID。 */
  setLinkedProviderId(providerId: string | null): Promise<void>;
}

export const IZGateService = createServiceDescriptor<IZGateService>(ServiceChannels.ZGate);

/**
 * WeCode 计费网关账户服务（自有文件；移植官方更新时不要被覆盖）。
 *
 * 为什么放在 host 侧：网关（Cloudflare Worker）接口不带 CORS 头，渲染进程无法直连；
 * 且用户 token 应加密存本地凭据库。渲染层只经 RPC 调用本服务。
 */
import type {
  ZGateAccountOverview,
  ZGateAnnouncement,
  ZGateApiKey,
  ZGateAuthMethods,
  ZGateCreatedApiKey,
  ZGateEmailLoginInput,
  ZGateEmailRegisterInput,
  ZGateModelDescriptor,
  ZGateRechargePlans,
  ZGateRechargeRequest,
  ZGateRedeemResult,
  ZGateResult,
  ZGateUsageReport,
  ZGateSendCodeInput,
  ZGateSession,
} from "@zcode/shared";
import { ServiceChannels } from "@zcode/shared";
import { createServiceDescriptor } from "../descriptors.js";

export interface IZGateService {
  /** 查询网关当前开放的登录方式（决定面板渲染哪套表单） */
  getAuthMethods(): Promise<ZGateResult<ZGateAuthMethods>>;

  /** 发送邮箱验证码（注册第一步，需邀请码） */
  sendRegisterCode(input: ZGateSendCodeInput): Promise<ZGateResult<{ sent: true }>>;

  /** 邮箱注册（注册成功即登录，返回会话） */
  registerByEmail(input: ZGateEmailRegisterInput): Promise<ZGateResult<ZGateSession>>;

  /** 邮箱登录 */
  loginByEmail(input: ZGateEmailLoginInput): Promise<ZGateResult<ZGateSession>>;

  /** 当前登录状态（从本地凭据读取 token 后查远端；未登录返回 null） */
  getAccountOverview(): Promise<ZGateResult<ZGateAccountOverview | null>>;

  /**
   * 本地是否保存了网关会话 token（纯本地读取，不发请求）。
   *
   * 用途：App 重启时的自动登录判定——有已保存会话就不再强制弹登录页，
   * 会话是否仍有效交给 getAccountOverview 在后台确认（服务端明确否定才清 token）。
   */
  hasSavedSession(): Promise<boolean>;

  /** 兑换码充值 */
  redeemCode(code: string): Promise<ZGateResult<ZGateRedeemResult>>;

  /** 充值档位与收款信息（半自动支付） */
  getRechargePlans(): Promise<ZGateResult<ZGateRechargePlans>>;

  /** 提交充值申请（线下转账后；管理员确认后积分到账。1 元 = 100 积分，无赠送） */
  submitRechargeRequest(input: { amountCents: number; note?: string }): Promise<ZGateResult<{ id: string }>>;

  /** 我的充值申请列表 */
  listMyRechargeRequests(): Promise<ZGateResult<ZGateRechargeRequest[]>>;

  /** 收款码图片（带 token 拉取，返回 data URL 供 <img> 展示） */
  getPayQrDataUrl(): Promise<ZGateResult<string>>;

  /** 站内消息列表（含本人已读状态，最新在前） */
  listAnnouncements(): Promise<ZGateResult<ZGateAnnouncement[]>>;

  /** 标记某条消息已读 */
  markAnnouncementRead(id: string): Promise<ZGateResult<{ ok: true }>>;

  /** 用量记录（按天+按模型聚合；days 1-90，最小 1 天） */
  getUsageSummary(days: number): Promise<ZGateResult<ZGateUsageReport>>;

  /** 密钥列表 */
  listApiKeys(): Promise<ZGateResult<ZGateApiKey[]>>;

  /** 新建密钥（明文仅本次返回） */
  createApiKey(name: string): Promise<ZGateResult<ZGateCreatedApiKey>>;

  /** 吊销密钥 */
  revokeApiKey(id: string): Promise<ZGateResult<{ ok: true }>>;

  /** 退出登录（清本地 token） */
  logout(): Promise<void>;

  /** 读取当前面板网关地址（用户可覆盖） */
  getPanelOrigin(): Promise<string>;

  /** 设置面板网关地址 */
  setPanelOrigin(origin: string): Promise<ZGateResult<{ origin: string }>>;

  /**
   * 拉取网关公布的可用模型清单。
   * 用于「一键接入」时把模型列表写进 provider 配置，避免用户手填模型 ID。
   */
  listModels(): Promise<ZGateResult<ZGateModelDescriptor[]>>;

  /** 记住「已接入的 provider ID」，避免重复一键接入时建出多份配置 */
  getLinkedProviderId(): Promise<string | null>;

  /** 记录/清除「已接入的 provider ID」 */
  setLinkedProviderId(providerId: string | null): Promise<void>;
}

export const IZGateService = createServiceDescriptor<IZGateService>(ServiceChannels.ZGate);

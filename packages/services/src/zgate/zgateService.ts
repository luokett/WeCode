/**
 * WeCode 计费网关账户服务实现（自有文件；移植官方更新时不要被覆盖）。
 *
 * 网关是自建 Cloudflare Worker（默认 https://api.luonew.fun），接口不带 CORS 头，
 * 因此请求在 host 侧发起：复用 host 的 apiClient（代理跟随设置页、有超时与错误分类），
 * token 存本地加密凭据库（credentialService），渲染层不接触明文以外的凭据处理。
 */
import { ApiError, type ApiClient } from "@zcode/shared";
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
  ZGateUsageReport,
  ZGateResult,
  ZGateSendCodeInput,
  ZGateSession,
  ZGateUser,
} from "@zcode/shared";
import type { ICredentialService } from "../credential/credential.js";
import { createServiceLogger } from "../logger/serviceLogger.js";
import type { IZGateService } from "./zgate.js";

const DEFAULT_PANEL_ORIGIN = "https://api.luonew.fun";
/**
 * 网关地址与 token 都存在本地加密凭据库（key-value 语义足够）。
 * 刻意不放进官方 AppSettings：那是严格类型，加字段要改官方文件，徒增合并冲突面。
 */
const PANEL_ORIGIN_CREDENTIAL_KEY = "wecode:zgate:origin";
const ZGATE_TOKEN_KEY = "wecode:zgate:token";
/** 已接入的 provider ID，避免重复「一键接入」建出多份配置 */
const LINKED_PROVIDER_KEY = "wecode:zgate:linkedProvider";
const REQUEST_TIMEOUT_MS = 15_000;
const log = createServiceLogger("zgate");

interface ZGateServiceOptions {
  apiClient: ApiClient;
  credentialService: Pick<ICredentialService, "load" | "save" | "delete">;
  defaultOrigin?: string;
}

/** 网关业务错误（携带 HTTP 状态，便于区分凭据失效） */
class ZGateApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ZGateApiError";
  }
}

/**
 * 网络层失败（host 进程 fetch 不读系统代理，偶发 fetch failed / timeout）。
 * 这类失败必须与「凭据被服务端拒绝」区分：前者要重试且不能清登录态。
 */
function isNetworkFailure(message: string): boolean {
  return /fetch failed|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket hang up|aborted|timeout/i.test(
    message,
  );
}

/** 服务端明确否定凭据（401/403 或会话过期文案），只有这时才清本地 token。 */
function isCredentialRejected(message: string): boolean {
  return /401|403|未登录|会话已过期|token/i.test(message) && !isNetworkFailure(message);
}

function normalizeOrigin(raw: string | undefined): string | null {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function createZGateService(options: ZGateServiceOptions): IZGateService {
  const fallbackOrigin = options.defaultOrigin ?? DEFAULT_PANEL_ORIGIN;

  async function resolveOrigin(): Promise<string> {
    // 优先级：用户设置的地址 > 默认地址。
    try {
      const stored = await options.credentialService.load(PANEL_ORIGIN_CREDENTIAL_KEY);
      const configured = normalizeOrigin(stored ?? undefined);
      if (configured) return configured;
    } catch (error) {
      log.warn(undefined, "读取网关地址失败，使用默认值", { error });
    }
    return normalizeOrigin(fallbackOrigin) ?? DEFAULT_PANEL_ORIGIN;
  }

  async function readToken(): Promise<string | null> {
    const raw = await options.credentialService.load(ZGATE_TOKEN_KEY);
    const token = raw?.trim() ?? "";
    return token || null;
  }

  /** 发起网关请求；把网络/业务错误统一收敛成 ZGateResult */
  async function call<T>(
    path: string,
    init: { method?: string; body?: unknown; token?: string | null } = {},
  ): Promise<ZGateResult<T>> {
    const origin = await resolveOrigin();
    const url = `${origin}${path}`;
    const token = init.token === undefined ? await readToken() : init.token;
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers.authorization = `Bearer ${token}`;

    try {
      const response = await options.apiClient.request(url, {
        method: init.method ?? "GET",
        headers,
        timeoutMs: REQUEST_TIMEOUT_MS,
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      });
      const text = await response.text();
      let payload: unknown = null;
      try {
        payload = text ? JSON.parse(text) : null;
      } catch {
        payload = null;
      }
      if (!response.ok) {
        const message =
          (payload && typeof payload === "object" && "error" in payload
            ? String((payload as { error: unknown }).error)
            : "") || `HTTP ${response.status}`;
        throw new ZGateApiError(message, response.status);
      }
      return { ok: true, data: payload as T };
    } catch (error) {
      const message =
        error instanceof ApiError || error instanceof ZGateApiError
          ? error.message
          : error instanceof Error
            ? error.message
            : String(error);
      log.warn(undefined, "网关请求失败", { path, message });
      return { ok: false, error: message };
    }
  }

  return {
    async getAuthMethods() {
      const res = await call<{
        email_enabled?: boolean;
        invite_required?: boolean;
        mail_configured?: boolean;
      }>("/api/auth/methods", { token: null });
      if (!res.ok) return res;
      return {
        ok: true,
        data: {
          email_enabled: res.data.email_enabled === true,
          invite_required: res.data.invite_required === true,
          mail_configured: res.data.mail_configured === true,
        },
      };
    },

    async sendRegisterCode(input: ZGateSendCodeInput) {
      const res = await call<unknown>("/api/auth/email/send-code", {
        method: "POST",
        body: { email: input.email.trim().toLowerCase(), invite_code: input.inviteCode.trim() },
        token: null,
      });
      return res.ok ? { ok: true, data: { sent: true } } : res;
    },

    async registerByEmail(input: ZGateEmailRegisterInput) {
      const res = await call<{ token?: string; user?: ZGateUser }>("/api/auth/email/register", {
        method: "POST",
        body: {
          email: input.email.trim().toLowerCase(),
          password: input.password,
          code: input.code.trim(),
          invite_code: input.inviteCode.trim(),
        },
        token: null,
      });
      if (!res.ok) return res;
      return persistSession(res.data);
    },

    async loginByEmail(input: ZGateEmailLoginInput) {
      const res = await call<{ token?: string; user?: ZGateUser }>("/api/auth/email/login", {
        method: "POST",
        body: { email: input.email.trim().toLowerCase(), password: input.password },
        token: null,
      });
      if (!res.ok) return res;
      return persistSession(res.data);
    },

    async hasSavedSession() {
      // 只读本地凭据：重启自动登录的判定不能依赖网络（网关偶发抖动时不能把用户踢回登录页）。
      return (await readToken()) !== null;
    },

    async getAccountOverview() {
      const token = await readToken();
      if (!token) return { ok: true, data: null };
      // 网络抖动重试：host 进程的 fetch 不读系统代理，偶发 fetch failed
      // 会让面板误显示「未登录」，这里对网络类错误重试两次再放弃。
      let res = await call<{ user?: ZGateUser; summary?: ZGateAccountOverview["summary"] }>(
        "/api/user/me",
      );
      for (let attempt = 0; attempt < 2 && !res.ok; attempt += 1) {
        if (!isNetworkFailure(res.error)) break;
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        res = await call<{ user?: ZGateUser; summary?: ZGateAccountOverview["summary"] }>(
          "/api/user/me",
        );
      }
      if (!res.ok) {
        // 只有服务端明确否定凭据时才清本地会话；网络失败必须保留，
        // 否则一次抖动就把用户踢成未登录态（用户实际遇到的 bug）。
        if (isCredentialRejected(res.error)) {
          await options.credentialService.delete(ZGATE_TOKEN_KEY);
          return { ok: true, data: null };
        }
        return res;
      }
      if (!res.data?.user) return { ok: true, data: null };
      return {
        ok: true,
        data: {
          user: res.data.user,
          summary:
            res.data.summary ?? { requests: 0, input_tokens: 0, output_tokens: 0, cost: 0 },
        },
      };
    },

    async getRechargePlans() {
      return call<ZGateRechargePlans>("/api/user/plans");
    },

    async submitRechargeRequest(input: { amountCents: number; note?: string }) {
      return call<{ id: string }>("/api/user/recharge-requests", {
        method: "POST",
        body: { amount_cents: Math.round(input.amountCents), note: input.note?.trim() || null },
      });
    },

    async listMyRechargeRequests() {
      const res = await call<{ requests?: ZGateRechargeRequest[] }>("/api/user/recharge-requests");
      return res.ok ? { ok: true, data: res.data.requests ?? [] } : res;
    },

    async getUsageSummary(days: number) {
      const safeDays = Math.min(90, Math.max(1, Math.floor(Number(days) || 7)));
      return call<ZGateUsageReport>(`/api/user/usage/summary?days=${safeDays}`);
    },

    async listAnnouncements() {
      const res = await call<{ announcements?: ZGateAnnouncement[] }>("/api/user/announcements");
      return res.ok ? { ok: true, data: res.data.announcements ?? [] } : res;
    },

    async markAnnouncementRead(id: string) {
      const res = await call<{ ok?: boolean }>(
        `/api/user/announcements/${encodeURIComponent(id)}/read`,
        { method: "POST" },
      );
      return res.ok ? { ok: true, data: { ok: true } } : res;
    },

    async getPayQrDataUrl() {
      // 收款码接口要求登录（防外站盗链），<img> 直连带不了鉴权头，
      // 所以在 host 侧带 token 拉图片并转成 data URL 交给渲染层。
      const token = await readToken();
      if (!token) return { ok: false, error: "未登录" };
      const origin = await resolveOrigin();
      try {
        const response = await options.apiClient.request(`${origin}/api/user/pay-qr`, {
          method: "GET",
          headers: { authorization: `Bearer ${token}` },
          timeoutMs: REQUEST_TIMEOUT_MS,
        });
        if (!response.ok) {
          const text = await response.text();
          let message = `HTTP ${response.status}`;
          try {
            const parsed = JSON.parse(text);
            if (parsed && typeof parsed.error === "string") message = parsed.error;
          } catch {
            /* 非 JSON 错误体，保留状态码文案 */
          }
          return { ok: false, error: message };
        }
        const mime = response.headers.get("content-type") ?? "image/png";
        const bytes = new Uint8Array(await response.arrayBuffer());
        let binary = "";
        const chunkSize = 0x8000;
        for (let i = 0; i < bytes.length; i += chunkSize) {
          binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
        }
        return { ok: true, data: `data:${mime};base64,${btoa(binary)}` };
      } catch (error) {
        const message =
          error instanceof Error ? error.message : String(error);
        log.warn(undefined, "拉取收款码失败", { message });
        return { ok: false, error: message };
      }
    },

    async redeemCode(code: string) {
      return call<ZGateRedeemResult>("/api/user/redeem", {
        method: "POST",
        body: { code: code.trim() },
      });
    },

    async listApiKeys() {
      const res = await call<{ keys?: ZGateApiKey[] }>("/api/user/keys");
      return res.ok ? { ok: true, data: res.data.keys ?? [] } : res;
    },

    async createApiKey(name: string) {
      return call<ZGateCreatedApiKey>("/api/user/keys", {
        method: "POST",
        body: { name: name.trim() || "新密钥" },
      });
    },

    async revokeApiKey(id: string) {
      const res = await call<unknown>(`/api/user/keys/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      return res.ok ? { ok: true, data: { ok: true } } : res;
    },

    async logout() {
      await options.credentialService.delete(ZGATE_TOKEN_KEY);
    },

    async getPanelOrigin() {
      return resolveOrigin();
    },

    async listModels() {
      // /v1/models 是公开接口，不需要 token。
      const res = await call<{ data?: ZGateModelDescriptor[] }>("/v1/models", { token: null });
      if (!res.ok) return res;
      const list = Array.isArray(res.data?.data) ? res.data.data : [];
      return {
        ok: true,
        data: list.filter(
          (item): item is ZGateModelDescriptor =>
            typeof item?.id === "string" && item.id.trim() !== "",
        ),
      };
    },

    async getLinkedProviderId() {
      const raw = await options.credentialService.load(LINKED_PROVIDER_KEY);
      const value = raw?.trim() ?? "";
      return value || null;
    },

    async setLinkedProviderId(providerId: string | null) {
      const value = providerId?.trim() ?? "";
      if (value) {
        await options.credentialService.save(LINKED_PROVIDER_KEY, value);
      } else {
        await options.credentialService.delete(LINKED_PROVIDER_KEY);
      }
    },

    async setPanelOrigin(origin: string) {
      const normalized = normalizeOrigin(origin);
      if (!normalized) {
        return { ok: false, error: "invalid-origin" };
      }
      try {
        await options.credentialService.save(PANEL_ORIGIN_CREDENTIAL_KEY, normalized);
      } catch (error) {
        log.warn(undefined, "写入网关地址失败", { error });
        return { ok: false, error: "save-failed" };
      }
      return { ok: true, data: { origin: normalized } };
    },
  };

  /** 保存会话 token 并返回会话 */
  async function persistSession(payload: {
    token?: string;
    user?: ZGateUser;
  }): Promise<ZGateResult<ZGateSession>> {
    const token = payload.token?.trim() ?? "";
    if (!token || !payload.user) {
      return { ok: false, error: "网关返回的会话无效" };
    }
    await options.credentialService.save(ZGATE_TOKEN_KEY, token);
    return { ok: true, data: { token, user: payload.user } };
  }
}

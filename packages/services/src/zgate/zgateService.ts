/* oxlint-disable eslint(max-lines) -- 单一服务实现：鉴权/refresh/令牌/用量集中在一个适配层，拆分收益低于维护成本。 */
/**
 * WeCode 账户中心服务实现（自有文件；移植官方更新时不要被覆盖）。
 *
 * 后端：New API（QuantumNous/new-api，域名仍 https://api.luonew.fun）。
 * 请求发生在 host 侧（复用 apiClient：跟随设置页代理、有超时与错误分类），
 * refresh cookie / 用户 id / 账户令牌存本地加密凭据库，渲染层不接触明文凭据。
 *
 * 鉴权要点（联调实测）：
 * - 登录：POST /api/user/login {username, password} → data.access_token（JWT 15 分钟）
 *   + Set-Cookie: new_api_refresh；host 的 fetch 不自动存 cookie，这里手动捕获持久化。
 * - /api/*：Authorization: Bearer <access_token> + New-Api-User: <user_id>（缺一即 401）。
 * - 401：POST /api/user/auth/refresh（回放 refresh cookie）→ 重放原请求一次。
 * - /v1/*：Authorization: Bearer sk-<48 位账户令牌>（不是 access_token）。
 */
import type { ApiClient } from "@zcode/shared";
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
  ZGateUsageReportRow,
  ZGateUser,
} from "@zcode/shared";
import type { ICredentialService } from "../credential/credential.js";
import { createServiceLogger } from "../logger/serviceLogger.js";
import type { IZGateService } from "./zgate.js";

// 线路：默认 icestream，api.luonew.fun 兜底；名单受网站 /api/status 的 api_info 调节。
const DEFAULT_PANEL_ORIGIN = "https://icestream.cc.cd";
const FALLBACK_PANEL_ORIGIN = "https://api.luonew.fun";
const WECODE_LINE_ORIGINS: readonly string[] = [DEFAULT_PANEL_ORIGIN, FALLBACK_PANEL_ORIGIN];
const LINE_COOLDOWN_MS = 60_000;

function isWeCodeLineOrigin(origin: string): boolean {
  const normalized = normalizeOrigin(origin);
  return normalized !== null && WECODE_LINE_ORIGINS.includes(normalized);
}

/** 从 /api/status 解析线路名单：icestream 钉第一，网站其余按序，兜底永远在列。 */
function parseLineListFromStatus(payload: unknown): string[] {
  const data = asRecord(asRecord(payload)?.data);
  const apiInfo = data?.api_info;
  const collected: string[] = [];
  if (Array.isArray(apiInfo)) {
    for (const item of apiInfo) {
      const url = asRecord(item)?.url;
      const normalized =
        typeof url === "string" && url.trim().startsWith("https://")
          ? normalizeOrigin(url)
          : null;
      if (normalized && !collected.includes(normalized)) collected.push(normalized);
    }
  }
  const ordered = [
    DEFAULT_PANEL_ORIGIN,
    ...collected.filter((origin) => origin !== DEFAULT_PANEL_ORIGIN),
  ];
  if (!ordered.includes(FALLBACK_PANEL_ORIGIN)) ordered.push(FALLBACK_PANEL_ORIGIN);
  return ordered;
}
const PANEL_ORIGIN_CREDENTIAL_KEY = "wecode:zgate:origin";
/** 登录 refresh cookie（New API: new_api_refresh=<uuid>），持久化以便重启自动恢复 */
const REFRESH_COOKIE_KEY = "wecode:newapi:refresh";
/** 登录用户快照（JSON），用于 refresh 后补 New-Api-User 与界面展示 */
const SESSION_USER_KEY = "wecode:newapi:user";
/** 账户令牌（sk-<48 位>）；/v1/models 鉴权与换钥时用 */
const CLIENT_KEY_KEY = "wecode:newapi:clientKey";
const LINKED_PROVIDER_KEY = "wecode:zgate:linkedProvider";
const REQUEST_TIMEOUT_MS = 15_000;
/** access_token 15 分钟有效，提前 2 分钟主动刷新 */
const ACCESS_REFRESH_MARGIN_MS = 2 * 60_000;
const ACCESS_FALLBACK_TTL_MS = 15 * 60_000;
const USAGE_PAGE_SIZE = 100;
const log = createServiceLogger("zgate");

export interface ZGateServiceOptions {
  apiClient: ApiClient;
  credentialService: ICredentialService;
  defaultOrigin?: string;
}

interface SessionState {
  accessToken: string;
  userId: string;
  expiresAtMs: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function normalizeOrigin(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

function mapUser(raw: unknown): ZGateUser | null {
  const r = asRecord(raw);
  if (!r || r.id === undefined || r.id === null) return null;
  return {
    id: typeof r.id === "number" ? r.id : String(r.id),
    username: typeof r.username === "string" ? r.username : "",
    email: typeof r.email === "string" ? r.email : null,
    display_name: typeof r.display_name === "string" ? r.display_name : null,
    group: typeof r.group === "string" ? r.group : null,
    status: (r.status as string | number | null | undefined) ?? null,
  };
}

/** New API 的 access_expires_at 可能是秒或毫秒，统一归一化成毫秒时间戳。 */
function normalizeExpiry(value: unknown, fallbackMs: number): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return Date.now() + fallbackMs;
  return n < 1e12 ? n * 1000 : n;
}

function readSetCookies(res: Response): string[] {
  const headers = res.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof headers.getSetCookie === "function") {
    return headers.getSetCookie();
  }
  const raw = headers.get("set-cookie");
  return raw ? [raw] : [];
}

/** 从 Set-Cookie 里找出 new_api_refresh，拼回可直接回放的 Cookie 头。 */
function extractRefreshCookie(cookies: readonly string[]): string | null {
  for (const cookie of cookies) {
    const match = /(?:^|[;,\s])new_api_refresh=([^;,\s]+)/.exec(cookie);
    if (match?.[1]) return `new_api_refresh=${match[1]}`;
  }
  return null;
}

function extractErrorMessage(payload: unknown, status: number): string {
  const record = asRecord(payload);
  const error = asRecord(record?.error);
  const message =
    (typeof error?.message === "string" && error.message) ||
    (typeof record?.message === "string" && record.message) ||
    (typeof record?.error === "string" && record.error) ||
    "";
  return message || (status ? `HTTP ${status}` : "请求失败");
}

function toNumber(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function formatLocalDay(ms: number): string {
  const date = new Date(ms);
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

interface BillingDisplayConfig {
  /** 站点 quota_per_unit：多少原始额度 = 1 个展示单位（New API 默认 500000） */
  quotaPerUnit: number;
  /** 展示币种符号；null = 站点关闭了货币展示，按原始额度显示 */
  currencySymbol: string | null;
  /** CNY 展示时的汇率倍数 */
  rate: number;
}

const BILLING_CONFIG_TTL_MS = 5 * 60_000;
let billingConfigCache: { value: BillingDisplayConfig; at: number } | null = null;

function convertQuotaAmount(units: number, config: BillingDisplayConfig): number {
  return round2((units / config.quotaPerUnit) * config.rate);
}

export function createZGateService(options: ZGateServiceOptions): IZGateService {
  const fallbackOrigin = options.defaultOrigin ?? DEFAULT_PANEL_ORIGIN;
  let currentSession: SessionState | null = null;
  let inflightRefresh: Promise<boolean> | null = null;

  // 线路轮换状态（服务单例闭包）：名单受网站调节，成功线路粘住，失败冷却 60 秒。
  let lineList: string[] = [...WECODE_LINE_ORIGINS];
  let stickyOrigin: string | null = null;
  const lineCooldownUntil = new Map<string, number>();

  function resetLineState(): void {
    stickyOrigin = null;
    lineCooldownUntil.clear();
    lineList = [...WECODE_LINE_ORIGINS];
  }

  /** 自设其它域名（联调预发站）只走单条；内置线路走名单轮换。 */
  async function resolveOriginList(): Promise<string[]> {
    let configured: string | null = null;
    try {
      configured = normalizeOrigin(
        await options.credentialService.load(PANEL_ORIGIN_CREDENTIAL_KEY),
      );
    } catch (error) {
      log.warn(undefined, "读取网关地址失败，使用默认值", { error });
    }
    const raw = configured ?? normalizeOrigin(fallbackOrigin) ?? DEFAULT_PANEL_ORIGIN;
    return isWeCodeLineOrigin(raw) ? [...lineList] : [raw];
  }

  async function resolveOrigin(): Promise<string> {
    const list = await resolveOriginList();
    return stickyOrigin && list.includes(stickyOrigin) ? stickyOrigin : (list[0] as string);
  }

  function orderCandidates(origins: string[]): string[] {
    const now = Date.now();
    const usable = origins.filter((origin) => (lineCooldownUntil.get(origin) ?? 0) <= now);
    const pool = usable.length > 0 ? usable : origins;
    return stickyOrigin && pool.includes(stickyOrigin)
      ? [stickyOrigin, ...pool.filter((origin) => origin !== stickyOrigin)]
      : pool;
  }

  async function readCredential(key: string): Promise<string | null> {
    try {
      const raw = await options.credentialService.load(key);
      const value = raw?.trim() ?? "";
      return value || null;
    } catch {
      return null;
    }
  }

  async function saveCredential(key: string, value: string): Promise<void> {
    await options.credentialService.save(key, value);
  }

  async function readCachedUser(): Promise<ZGateUser | null> {
    const raw = await readCredential(SESSION_USER_KEY);
    if (!raw) return null;
    try {
      return mapUser(JSON.parse(raw));
    } catch {
      return null;
    }
  }

  function setSession(next: SessionState | null): void {
    currentSession = next;
  }

  interface RawInit {
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
  }

  /**
   * 极薄的一层 HTTP：拼 origin、序列化 body、解析 JSON，不做鉴权决策。
   * 线路轮换：throw 或 502/503/504/530 且有下一候选时冷却换线重发；
   * /api/status 成功响应顺带刷新网站线路名单。
   */
  async function rawRequest(
    path: string,
    init: RawInit = {},
  ): Promise<{ res: Response; payload: unknown }> {
    const candidates = orderCandidates(await resolveOriginList());
    const headers: Record<string, string> = { "content-type": "application/json" };
    Object.assign(headers, init.headers ?? {});
    let lastResult: { res: Response; payload: unknown } | null = null;
    let lastError: unknown = null;
    for (let i = 0; i < candidates.length; i += 1) {
      const origin = candidates[i] as string;
      const hasNext = i < candidates.length - 1;
      try {
        const res = await options.apiClient.request(`${origin}${path}`, {
          method: init.method ?? "GET",
          headers,
          timeoutMs: REQUEST_TIMEOUT_MS,
          ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        });
        const text = await res.text();
        let payload: unknown = null;
        try {
          payload = text ? JSON.parse(text) : null;
        } catch {
          payload = null;
        }
        if (hasNext && [502, 503, 504, 530].includes(res.status)) {
          lineCooldownUntil.set(origin, Date.now() + LINE_COOLDOWN_MS);
          if (stickyOrigin === origin) stickyOrigin = null;
          lastResult = { res, payload };
          continue;
        }
        // 只有明确成功才粘住：401/403 等业务错误不证明线路健康，
        // 粘住会把后续请求钉在可能被中间盒拦截的线路上。
        if (res.ok) {
          stickyOrigin = origin;
          lineCooldownUntil.delete(origin);
        }
        if (path === "/api/status") {
          lineList = parseLineListFromStatus(payload);
        }
        return { res, payload };
      } catch (error) {
        lineCooldownUntil.set(origin, Date.now() + LINE_COOLDOWN_MS);
        if (stickyOrigin === origin) stickyOrigin = null;
        lastError = error;
        if (!hasNext) break;
      }
    }
    if (lastResult) return lastResult;
    throw lastError instanceof Error ? lastError : new Error(`rawRequest failed: ${path}`);
  }

  /**
   * 读站点展示配置（GET /api/status 公开接口）。
   *
   * 为什么不能写死换算比例：联调站（na）的 quota_per_unit 与生产站不同，
   * 写死 ÷100 会让 app 余额与网站显示相差几个数量级。这里跟随服务端配置，
   * 站上改单位/币种后 app 自动一致。
   */
  async function readBillingDisplayConfig(): Promise<BillingDisplayConfig> {
    if (billingConfigCache && Date.now() - billingConfigCache.at < BILLING_CONFIG_TTL_MS) {
      return billingConfigCache.value;
    }
    let value: BillingDisplayConfig = { quotaPerUnit: 500000, currencySymbol: "$", rate: 1 };
    try {
      const { res, payload } = await rawRequest("/api/status");
      if (res.ok) {
        const data = asRecord(asRecord(payload)?.data) ?? {};
        const perUnit = toNumber(data.quota_per_unit);
        const displayInCurrency = data.display_in_currency !== false;
        const displayType =
          typeof data.quota_display_type === "string" ? data.quota_display_type : "USD";
        const rate = toNumber(data.usd_exchange_rate) || 1;
        const customRate = toNumber(data.custom_currency_exchange_rate) || 1;
        const currencySymbol = !displayInCurrency
          ? null
          : displayType === "CNY"
            ? "¥"
            : displayType === "CUSTOM"
              ? String(data.custom_currency_symbol || "¤")
              : "$";
        value = {
          quotaPerUnit: perUnit > 0 ? perUnit : 500000,
          currencySymbol,
          // CNY 乘美元汇率；CUSTOM（如“积分”）乘自定义货币倍数（1 额度=0.01 积分时该值为 5000）。
          rate: displayType === "CNY" ? rate : displayType === "CUSTOM" ? customRate : 1,
        };
      }
    } catch {
      // 状态接口不可用时按默认比例展示，不影响账户页其他数据。
    }
    billingConfigCache = { value, at: Date.now() };
    return value;
  }

  /** 用 refresh cookie 换新的 access_token（并轮换 refresh cookie）。 */
  async function refreshSession(): Promise<boolean> {
    if (inflightRefresh) return inflightRefresh;
    inflightRefresh = (async () => {
      try {
        const cookie = await readCredential(REFRESH_COOKIE_KEY);
        if (!cookie) {
          setSession(null);
          return false;
        }
        const { res, payload } = await rawRequest("/api/user/auth/refresh", {
          method: "POST",
          headers: { cookie },
        });
        const nextCookie = extractRefreshCookie(readSetCookies(res));
        if (nextCookie) await saveCredential(REFRESH_COOKIE_KEY, nextCookie);
        if (!res.ok) {
          if (res.status === 401 || res.status === 403) {
            log.warn(undefined, "refresh 会话被服务端拒绝，需要重新登录", {
              status: res.status,
            });
            setSession(null);
          }
          return false;
        }
        const envelope = asRecord(payload);
        if (envelope?.success === false) {
          setSession(null);
          return false;
        }
        const data = asRecord(envelope?.data) ?? {};
        const accessToken = typeof data.access_token === "string" ? data.access_token : "";
        if (!accessToken) {
          setSession(null);
          return false;
        }
        const user = mapUser(data.user) ?? (await readCachedUser());
        if (!user) {
          setSession(null);
          return false;
        }
        await saveCredential(SESSION_USER_KEY, JSON.stringify(user));
        setSession({
          accessToken,
          userId: String(user.id),
          expiresAtMs: normalizeExpiry(data.access_expires_at, ACCESS_FALLBACK_TTL_MS),
        });
        return true;
      } catch (error) {
        log.warn(undefined, "刷新登录态失败（网络类，保留会话）", { error });
        return false;
      } finally {
        inflightRefresh = null;
      }
    })();
    return inflightRefresh;
  }

  /** 保证有一个可用的 access_token；快到期时提前刷新。 */
  async function ensureSession(force = false): Promise<boolean> {
    if (
      !force &&
      currentSession &&
      currentSession.expiresAtMs - ACCESS_REFRESH_MARGIN_MS > Date.now()
    ) {
      return true;
    }
    if (!(await readCredential(REFRESH_COOKIE_KEY))) {
      setSession(null);
      return false;
    }
    return refreshSession();
  }

  /** 鉴权请求：401 时用 refresh cookie 换新 token 并重放一次。 */
  async function apiCall<T>(
    path: string,
    init: { method?: string; body?: unknown } = {},
  ): Promise<ZGateResult<T>> {
    let retried = false;
    for (;;) {
      const ok = await ensureSession(retried);
      const session = currentSession;
      if (!ok || !session) {
        return { ok: false, error: "登录已过期，请重新登录" };
      }
      try {
        const { res, payload } = await rawRequest(path, {
          method: init.method,
          body: init.body,
          headers: {
            authorization: `Bearer ${session.accessToken}`,
            "new-api-user": session.userId,
          },
        });
        if (res.status === 401 && !retried) {
          retried = true;
          await ensureSession(true);
          continue;
        }
        if (!res.ok) {
          return { ok: false, error: extractErrorMessage(payload, res.status) };
        }
        const envelope = asRecord(payload);
        if (envelope?.success === false) {
          return {
            ok: false,
            error: (typeof envelope.message === "string" && envelope.message) || "请求失败",
          };
        }
        return {
          ok: true,
          data: (envelope && "data" in envelope ? envelope.data : payload) as T,
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log.warn(undefined, "账户请求失败", { path, message });
        return { ok: false, error: message };
      }
    }
  }

  async function fetchTokenKey(tokenId: number): Promise<ZGateResult<string>> {
    const res = await apiCall<{ key?: unknown }>(`/api/token/${tokenId}/key`, {
      method: "POST",
    });
    if (!res.ok) return res;
    const raw = typeof res.data?.key === "string" ? res.data.key.trim() : "";
    if (!raw) return { ok: false, error: "令牌明文获取失败" };
    return { ok: true, data: raw.startsWith("sk-") ? raw : `sk-${raw}` };
  }

  return {
    async hasSavedSession() {
      // 只读本地凭据：重启自动恢复的判定不能依赖网络。
      return (await readCredential(REFRESH_COOKIE_KEY)) !== null;
    },

    async loginByEmail(input: ZGateEmailLoginInput) {
      try {
        const { res, payload } = await rawRequest("/api/user/login", {
          method: "POST",
          body: { username: input.email.trim(), password: input.password },
        });
        if (!res.ok) {
          return { ok: false, error: extractErrorMessage(payload, res.status) };
        }
        const envelope = asRecord(payload);
        if (envelope?.success === false) {
          return {
            ok: false,
            error:
              (typeof envelope.message === "string" && envelope.message) ||
              "登录失败，请检查账号密码",
          };
        }
        const data = asRecord(envelope?.data) ?? {};
        const user = mapUser(data.user);
        const accessToken = typeof data.access_token === "string" ? data.access_token : "";
        if (!user || !accessToken) {
          return { ok: false, error: "登录响应无效" };
        }
        const refreshCookie = extractRefreshCookie(readSetCookies(res));
        if (refreshCookie) await saveCredential(REFRESH_COOKIE_KEY, refreshCookie);
        await saveCredential(SESSION_USER_KEY, JSON.stringify(user));
        setSession({
          accessToken,
          userId: String(user.id),
          expiresAtMs: normalizeExpiry(data.access_expires_at, ACCESS_FALLBACK_TTL_MS),
        });
        return { ok: true, data: { user } satisfies ZGateSession };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log.warn(undefined, "登录请求失败", { message });
        return { ok: false, error: message };
      }
    },

    async logout() {
      setSession(null);
      await options.credentialService.delete(REFRESH_COOKIE_KEY);
      await options.credentialService.delete(SESSION_USER_KEY);
    },

    async getAccountOverview() {
      const [selfRes, display] = await Promise.all([
        apiCall<Record<string, unknown>>("/api/user/self"),
        readBillingDisplayConfig(),
      ]);
      if (!selfRes.ok) return selfRes;
      const user = mapUser(selfRes.data);
      if (!user) return { ok: false, error: "账户信息无效" };
      await saveCredential(SESSION_USER_KEY, JSON.stringify(user));
      const quotaUnits = toNumber(selfRes.data.quota);
      const usedQuotaUnits = toNumber(selfRes.data.used_quota);
      const overview: ZGateAccountOverview = {
        user,
        quotaUnits,
        usedQuotaUnits,
        requestCount: toNumber(selfRes.data.request_count),
        quotaAmount: convertQuotaAmount(quotaUnits, display),
        usedAmount: convertQuotaAmount(usedQuotaUnits, display),
        currencySymbol: display.currencySymbol,
      };
      return { ok: true, data: overview };
    },

    async listModels() {
      const apiKey = await readCredential(CLIENT_KEY_KEY);
      if (!apiKey) {
        return { ok: false, error: "尚未接入 WeCode（请先登录）" };
      }
      try {
        const { res, payload } = await rawRequest("/v1/models", {
          method: "GET",
          headers: { authorization: `Bearer ${apiKey}` },
        });
        if (!res.ok) {
          const error =
            res.status === 401
              ? "账户令牌已失效，请重新接入"
              : extractErrorMessage(payload, res.status);
          return { ok: false, error };
        }
        const data = asRecord(payload);
        const list = Array.isArray(data?.data) ? (data.data as unknown[]) : [];
        const models = list
          .map((item): ZGateModelDescriptor | null => {
            const record = asRecord(item);
            const id = record && typeof record.id === "string" ? record.id.trim() : "";
            return id
              ? ({ id, object: "model", owned_by: "wecode" } satisfies ZGateModelDescriptor)
              : null;
          })
          .filter((item): item is ZGateModelDescriptor => item !== null);
        return { ok: true, data: models };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log.warn(undefined, "拉取模型清单失败", { message });
        return { ok: false, error: message };
      }
    },

    async listTokens() {
      const res = await apiCall<{ items?: unknown[] }>("/api/token/?p=0&size=100");
      if (!res.ok) return res;
      const items = Array.isArray(res.data?.items) ? res.data.items : [];
      const tokens = items
        .map((item): ZGateApiToken | null => {
          const record = asRecord(item);
          const id = toNumber(record?.id);
          if (!record || !id) return null;
          return {
            id,
            name: typeof record.name === "string" ? record.name : "",
            keyMasked: typeof record.key === "string" ? record.key : "",
            unlimitedQuota: record.unlimited_quota === true,
            expiredTime: toNumber(record.expired_time),
            createdTime: toNumber(record.created_time),
            status: toNumber(record.status),
          } satisfies ZGateApiToken;
        })
        .filter((item): item is ZGateApiToken => item !== null);
      return { ok: true, data: tokens };
    },

    async ensureClientToken(name: string) {
      const trimmedName = name.trim() || "WeCode 客户端";
      const listed = await this.listTokens();
      if (!listed.ok) return listed;
      const existing = listed.data
        .filter((token) => token.name === trimmedName)
        .sort((a, b) => b.id - a.id)[0];
      if (existing) {
        const secret = await fetchTokenKey(existing.id);
        if (secret.ok) {
          await saveCredential(CLIENT_KEY_KEY, secret.data);
          return {
            ok: true,
            data: { tokenId: existing.id, apiKey: secret.data } satisfies ZGateCreatedToken,
          };
        }
      }
      const created = await apiCall<unknown>("/api/token/", {
        method: "POST",
        body: {
          name: trimmedName,
          remain_quota: 0,
          expired_time: -1,
          unlimited_quota: true,
        },
      });
      if (!created.ok) return created;
      const relisted = await this.listTokens();
      if (!relisted.ok) return relisted;
      const createdToken = relisted.data
        .filter((token) => token.name === trimmedName)
        .sort((a, b) => b.id - a.id)[0];
      if (!createdToken) {
        return { ok: false, error: "令牌创建后未找到，请重试" };
      }
      const secret = await fetchTokenKey(createdToken.id);
      if (!secret.ok) return secret;
      await saveCredential(CLIENT_KEY_KEY, secret.data);
      log.info(undefined, "已创建 WeCode 账户令牌", { tokenId: createdToken.id });
      return {
        ok: true,
        data: { tokenId: createdToken.id, apiKey: secret.data } satisfies ZGateCreatedToken,
      };
    },

    async revokeToken(tokenId: number) {
      const res = await apiCall<unknown>(`/api/token/${tokenId}`, { method: "DELETE" });
      if (!res.ok) return res;
      return { ok: true, data: { ok: true } };
    },

    async getNotice() {
      try {
        const { res, payload } = await rawRequest("/api/notice");
        if (!res.ok) {
          return { ok: false, error: extractErrorMessage(payload, res.status) };
        }
        const envelope = asRecord(payload);
        const data = envelope ? envelope.data : payload;
        const html = typeof data === "string" ? data : "";
        return { ok: true, data: html.trim() ? html : null };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        log.warn(undefined, "拉取站内公告失败", { message });
        return { ok: false, error: message };
      }
    },

    async getUsageReport(days: number) {
      const safeDays = Math.min(90, Math.max(1, Math.floor(Number(days) || 7)));
      const startTimestamp = Math.floor(Date.now() / 1000) - safeDays * 86_400;
      const [res, display] = await Promise.all([
        apiCall<{ items?: unknown[]; total?: unknown }>(
          `/api/log/self?p=0&page_size=${USAGE_PAGE_SIZE}&type=2&start_timestamp=${startTimestamp}`,
        ),
        readBillingDisplayConfig(),
      ]);
      if (!res.ok) return res;
      const items = Array.isArray(res.data?.items) ? res.data.items : [];
      interface Accumulator {
        day: string;
        model: string | null;
        requests: number;
        inputTokens: number;
        outputTokens: number;
        quotaUnits: number;
      }
      const buckets = new Map<string, Accumulator>();
      for (const item of items) {
        const record = asRecord(item);
        if (!record) continue;
        const createdAt = toNumber(record.created_at);
        if (createdAt <= 0) continue;
        const day = formatLocalDay(createdAt * 1000);
        const model =
          typeof record.model_name === "string" && record.model_name.trim()
            ? record.model_name.trim()
            : null;
        const key = `${day}\u0000${model ?? ""}`;
        const bucket =
          buckets.get(key) ??
          {
            day,
            model,
            requests: 0,
            inputTokens: 0,
            outputTokens: 0,
            quotaUnits: 0,
          };
        bucket.requests += 1;
        bucket.inputTokens += toNumber(record.prompt_tokens);
        bucket.outputTokens += toNumber(record.completion_tokens);
        bucket.quotaUnits += toNumber(record.quota);
        buckets.set(key, bucket);
      }
      const rows: ZGateUsageReportRow[] = [...buckets.values()]
        .map((bucket) => ({
          day: bucket.day,
          model: bucket.model,
          requests: bucket.requests,
          inputTokens: bucket.inputTokens,
          outputTokens: bucket.outputTokens,
          costAmount: convertQuotaAmount(bucket.quotaUnits, display),
        }))
        .sort((a, b) => (a.day === b.day ? b.costAmount - a.costAmount : a.day < b.day ? 1 : -1));
      const totalRequests = toNumber(res.data?.total) || items.length;
      const totalQuotaUnits = [...buckets.values()].reduce((sum, bucket) => sum + bucket.quotaUnits, 0);
      const report: ZGateUsageReport = {
        days: safeDays,
        rows,
        totalRequests,
        totalAmount: convertQuotaAmount(totalQuotaUnits, display),
        truncated: totalRequests > items.length,
        currencySymbol: display.currencySymbol,
      };
      return { ok: true, data: report };
    },

    async redeemCode(code: string) {
      const trimmed = code.trim();
      if (!trimmed) return { ok: false, error: "请输入兑换码" };
      const res = await apiCall<unknown>("/api/user/topup", {
        method: "POST",
        body: { key: trimmed },
      });
      if (!res.ok) return res;
      return { ok: true, data: { message: "兑换成功" } satisfies ZGateRedeemResult };
    },

    async getPanelOrigin() {
      return resolveOrigin();
    },

    async setPanelOrigin(origin: string) {
      const normalized = normalizeOrigin(origin);
      if (!normalized) return { ok: false, error: "invalid-origin" };
      try {
        await saveCredential(PANEL_ORIGIN_CREDENTIAL_KEY, normalized);
        resetLineState();
        // 换站后展示配置（quota_per_unit/币种）可能不同，强制下次重新读取。
        billingConfigCache = null;
      } catch (error) {
        log.warn(undefined, "写入网关地址失败", { error });
        return { ok: false, error: "save-failed" };
      }
      return { ok: true, data: { origin: normalized } };
    },

    async getLinkedProviderId() {
      const value = await readCredential(LINKED_PROVIDER_KEY);
      return value || null;
    },

    async setLinkedProviderId(providerId: string | null) {
      const value = providerId?.trim() ?? "";
      if (value) {
        await saveCredential(LINKED_PROVIDER_KEY, value);
      } else {
        await options.credentialService.delete(LINKED_PROVIDER_KEY);
      }
    },
  };
}

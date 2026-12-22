/**
 * WeCode 自有站点的多 URL 轮换。
 *
 * 产品规则（见 docs/wecode-endpoints.md）：
 * - 默认先连 icestream.cc.cd；api.luonew.fun 始终在轮换名单内兜底
 *   （icestream 在国内直连会被重置，api 才是国内通的入口）。
 * - URL 名单受网站调节：定期从站点 /api/status 的 api_info 读取，
 *   网站后台增删线路后，软件无需发版即可跟随。
 * - 当前 URL 网络失败或网关错误（502/503/504/530）时，同一请求自动
 *   换下一个 URL 重发；成功过的 URL 粘住优先，失败的 URL 短暂冷却，
 *   避免每个请求都先撞一次死线路。
 * - 只对 WeCode 自有域名生效，用户自建 provider 不受影响。
 */

export const WECODE_BUILTIN_BASE_URLS: readonly string[] = [
  "https://icestream.cc.cd/v1",
  "https://api.luonew.fun/v1",
];

const WECODE_STATUS_PATH = "/api/status";
const REMOTE_REFRESH_INTERVAL_MS = 10 * 60 * 1_000;
const REMOTE_REFRESH_TIMEOUT_MS = 5_000;
const FAILURE_COOLDOWN_MS = 60_000;
const GATEWAY_FAILURE_STATUSES = new Set([502, 503, 504, 530]);
const HOST_HEADER = "host";

export type WeCodeRotationFetch = typeof globalThis.fetch;

export interface WeCodeEndpointRotationOptions {
  readonly fetch: WeCodeRotationFetch;
  readonly now?: () => number;
  readonly refreshIntervalMs?: number;
}

/** 从 New API /api/status 的 api_info 解析线路名单（url + route）。 */
export function parseWeCodeEndpointsFromStatus(payload: unknown): string[] {
  const data = asRecord(asRecord(payload)?.data);
  const apiInfo = data?.api_info;
  if (!Array.isArray(apiInfo)) return [];
  const endpoints: string[] = [];
  for (const entry of apiInfo) {
    const record = asRecord(entry);
    const rawUrl = typeof record?.url === "string" ? record.url.trim() : "";
    if (!rawUrl) continue;
    const route = typeof record?.route === "string" ? record.route.trim() : "";
    const normalized = normalizeEndpoint(rawUrl, route);
    if (normalized && !endpoints.includes(normalized)) endpoints.push(normalized);
  }
  return endpoints;
}

/**
 * 合并网站名单与内置名单：icestream 始终默认第一，网站新增线路紧随其后，
 * api.luonew.fun 始终保留兜底。网站只能增删自有线路，不能把兜底删掉。
 */
export function mergeWeCodeEndpoints(remote: readonly string[]): string[] {
  const [defaultEndpoint, fallbackEndpoint] = WECODE_BUILTIN_BASE_URLS;
  const merged = [defaultEndpoint];
  for (const endpoint of remote) {
    if (!merged.includes(endpoint)) merged.push(endpoint);
  }
  if (!merged.includes(fallbackEndpoint)) merged.push(fallbackEndpoint);
  return merged;
}

export class WeCodeEndpointRotator {
  readonly #fetch: WeCodeRotationFetch;
  readonly #now: () => number;
  readonly #refreshIntervalMs: number;
  #endpoints: string[] = [...WECODE_BUILTIN_BASE_URLS];
  #stickyEndpoint: string | undefined;
  #cooldownUntil = new Map<string, number>();
  #lastRefreshAt = Number.NEGATIVE_INFINITY;
  #refreshInFlight: Promise<void> | null = null;

  constructor(options: WeCodeEndpointRotationOptions) {
    this.#fetch = options.fetch;
    this.#now = options.now ?? Date.now;
    this.#refreshIntervalMs = options.refreshIntervalMs ?? REMOTE_REFRESH_INTERVAL_MS;
  }

  get endpoints(): readonly string[] {
    return this.#endpoints;
  }

  /** 请求 URL 是否属于 WeCode 自有站点（内置或网站下发的域名）。 */
  isWeCodeRequest(requestUrl: string): boolean {
    const parsed = parseHttpsUrl(requestUrl);
    if (!parsed) return false;
    return this.#endpoints.some((endpoint) => new URL(endpoint).host === parsed.host);
  }

  /** 本次请求的尝试顺序：粘住的成功线路优先，冷却中的线路靠后。 */
  attemptOrder(): string[] {
    const now = this.#now();
    const ordered = [...this.#endpoints].sort((a, b) => {
      if (a === this.#stickyEndpoint) return -1;
      if (b === this.#stickyEndpoint) return 1;
      return 0;
    });
    const available = ordered.filter((endpoint) => (this.#cooldownUntil.get(endpoint) ?? 0) <= now);
    return available.length > 0 ? available : ordered;
  }

  markSuccess(endpoint: string): void {
    this.#stickyEndpoint = endpoint;
    this.#cooldownUntil.delete(endpoint);
  }

  markFailure(endpoint: string): void {
    if (this.#stickyEndpoint === endpoint) this.#stickyEndpoint = undefined;
    this.#cooldownUntil.set(endpoint, this.#now() + FAILURE_COOLDOWN_MS);
  }

  /** 后台刷新网站名单；不阻塞当前请求，失败保留现有名单。 */
  refreshInBackground(): void {
    if (this.#refreshInFlight) return;
    if (this.#now() - this.#lastRefreshAt < this.#refreshIntervalMs) return;
    this.#lastRefreshAt = this.#now();
    this.#refreshInFlight = this.#refresh()
      .catch(() => undefined)
      .finally(() => {
        this.#refreshInFlight = null;
      });
  }

  async #refresh(): Promise<void> {
    for (const endpoint of this.attemptOrder()) {
      try {
        const statusUrl = new URL(WECODE_STATUS_PATH, new URL(endpoint).origin);
        const response = await this.#fetch(statusUrl, {
          method: "GET",
          credentials: "omit",
          signal: AbortSignal.timeout(REMOTE_REFRESH_TIMEOUT_MS),
        });
        if (!response.ok) continue;
        const remote = parseWeCodeEndpointsFromStatus(await response.json());
        if (remote.length === 0) continue;
        this.#endpoints = mergeWeCodeEndpoints(remote);
        return;
      } catch {
        // 该线路连状态接口都拿不到，换下一条线路问网站名单。
      }
    }
  }
}

export function createWeCodeEndpointRotationFetch(
  options: WeCodeEndpointRotationOptions,
): WeCodeRotationFetch {
  const rotator = new WeCodeEndpointRotator(options);
  return async (input, init) => {
    const requestUrl = readRequestUrl(input);
    if (!requestUrl || !rotator.isWeCodeRequest(requestUrl)) {
      return await options.fetch(input, init);
    }
    rotator.refreshInBackground();
    const candidates = rotator.attemptOrder();
    let lastError: unknown;
    for (let index = 0; index < candidates.length; index += 1) {
      const endpoint = candidates[index];
      const targetUrl = rewriteToEndpoint(requestUrl, endpoint);
      try {
        const response = await options.fetch(withUrl(input, targetUrl), withoutHostHeader(init));
        const isGatewayFailure = GATEWAY_FAILURE_STATUSES.has(response.status);
        if (isGatewayFailure && index < candidates.length - 1) {
          rotator.markFailure(endpoint);
          void response.body?.cancel().catch(() => undefined);
          continue;
        }
        if (!isGatewayFailure) rotator.markSuccess(endpoint);
        return response;
      } catch (error) {
        // 用户主动取消不是线路故障，不能换线路把已取消的请求重发出去。
        if (init?.signal?.aborted) throw error;
        rotator.markFailure(endpoint);
        lastError = error;
      }
    }
    throw lastError instanceof Error ? lastError : new Error("WeCode 所有线路均不可用");
  };
}

/** 把请求 URL 改写到目标线路：换 origin，/v1 前缀按目标线路的路径重拼。 */
export function rewriteToEndpoint(requestUrl: string, endpointBaseUrl: string): string {
  const request = new URL(requestUrl);
  const endpoint = new URL(endpointBaseUrl);
  const endpointPath = endpoint.pathname.replace(/\/+$/u, "");
  const suffix = request.pathname.startsWith("/v1/")
    ? request.pathname.slice("/v1".length)
    : request.pathname === "/v1"
      ? ""
      : request.pathname;
  const target = new URL(endpoint.origin);
  target.pathname = `${endpointPath}${suffix}` || "/";
  target.search = request.search;
  return target.href;
}

function normalizeEndpoint(rawUrl: string, route: string): string | undefined {
  const parsed = parseHttpsUrl(rawUrl);
  if (!parsed || parsed.username || parsed.password) return undefined;
  const basePath = parsed.pathname.replace(/\/+$/u, "");
  const routePath = route && route !== "/" ? `/${route.replace(/^\/+|\/+$/gu, "")}` : "";
  const path = basePath.endsWith(routePath) && routePath ? basePath : `${basePath}${routePath}`;
  return `${parsed.origin}${path || "/v1"}`;
}

function parseHttpsUrl(value: string): URL | undefined {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url : undefined;
  } catch {
    return undefined;
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function readRequestUrl(input: Parameters<WeCodeRotationFetch>[0]): string | undefined {
  try {
    if (input instanceof Request) return input.url;
    if (input instanceof URL) return input.href;
    return new URL(String(input)).href;
  } catch {
    return undefined;
  }
}

function withUrl(
  input: Parameters<WeCodeRotationFetch>[0],
  url: string,
): Parameters<WeCodeRotationFetch>[0] {
  // Request 的 body 只能消费一次；每次尝试都从原 Request 克隆，
  // 否则第一条线路失败后第二条线路会拿到已消费的 body。
  if (input instanceof Request) return new Request(url, input.clone());
  if (input instanceof URL) return new URL(url);
  return url;
}

function withoutHostHeader(
  init: Parameters<WeCodeRotationFetch>[1],
): Parameters<WeCodeRotationFetch>[1] {
  if (!init?.headers) return init;
  const headers = new Headers(init.headers);
  if (!headers.has(HOST_HEADER)) return init;
  headers.delete(HOST_HEADER);
  return { ...init, headers };
}

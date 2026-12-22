// wecode-endpoint-rotation.ts
// 自包含、无外部依赖：模型请求 fetch 包装 + 纯逻辑（可被 zgate 复用思路）。

export const WECODE_DEFAULT_ORIGIN = "https://icestream.cc.cd";
export const WECODE_FALLBACK_ORIGIN = "https://api.luonew.fun";

const FAILOVER_STATUSES = new Set([502, 503, 504, 530]);
const COOLDOWN_MS = 60_000;

/** 只取 http(s) origin（scheme://host[:port]），非法返回 null。 */
function toOrigin(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname) return null;
    return u.origin;
  } catch {
    return null;
  }
}

/** 从 /api/status 的 JSON 解析 data.api_info[].url，去重保序；非法输入返回 []。 */
export function parseApiInfoOrigins(payload: unknown): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  try {
    const root = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
    const data =
      root?.data && typeof root.data === "object" ? (root.data as Record<string, unknown>) : root;
    const info = data?.api_info;
    if (!Array.isArray(info)) return [];
    for (const item of info) {
      const url =
        item && typeof item === "object" ? (item as Record<string, unknown>).url : undefined;
      const origin = toOrigin(url);
      if (origin && !seen.has(origin)) {
        seen.add(origin);
        out.push(origin);
      }
    }
  } catch {
    return [];
  }
  return out;
}

/**
 * 合并线路顺序（产品要求：默认第一永远 icestream）：
 *  1) 默认 icestream 第一；
 *  2) 网站名单中其余线路（按网站序，排除 icestream）依次跟随；
 *  3) 兜底 api.luonew.fun 永远在名单内，若网站已含则沿用其位置，否则追加到最后。
 * 因此网站把 api 放第一、icestream 放第二时，仍以 icestream 为默认第一，
 * 网站新增的其它线路按网站序排在 icestream 之后，兜底不重复。
 */
export function mergeEndpointOrigins(siteOrigins: readonly string[]): string[] {
  // icestream 钉第一；其余按网站序（含兜底在网站中的位置）；兜底不在网站名单时追加末尾，删不掉。
  const result: string[] = [WECODE_DEFAULT_ORIGIN];
  const seen = new Set<string>([WECODE_DEFAULT_ORIGIN]);
  if (Array.isArray(siteOrigins)) {
    for (const raw of siteOrigins) {
      const origin = toOrigin(raw);
      if (origin && !seen.has(origin)) {
        seen.add(origin);
        result.push(origin);
      }
    }
  }
  if (!seen.has(WECODE_FALLBACK_ORIGIN)) {
    result.push(WECODE_FALLBACK_ORIGIN);
  }
  return result;
}

function sameHostname(requestHost: string, list: readonly string[]): boolean {
  for (const origin of list) {
    try {
      if (new URL(origin).hostname === requestHost) return true;
    } catch {
      /* ignore */
    }
  }
  return false;
}

function replaceOrigin(url: URL, origin: string): URL {
  const target = new URL(origin);
  const next = new URL(url.toString());
  next.protocol = target.protocol;
  next.host = target.host;
  return next;
}

type RotationOptions = {
  fetch: typeof globalThis.fetch;
  refreshIntervalMs?: number;
  now?: () => number;
};

// 模块级单例：多个 provider 共用同一份线路状态（粘住/冷却/名单），
// 否则每个 provider 各自试错、各自冷却，轮换效果打折。
const rotationState = {
  origins: mergeEndpointOrigins([]),
  sticky: null as string | null,
  cooldownUntil: new Map<string, number>(),
  lastRefreshAt: Number.NEGATIVE_INFINITY,
  refreshing: false,
};
let rotationNow: () => number = () => Date.now();
let rotationRefreshIntervalMs = 10 * 60_000;

export function __resetWeCodeEndpointRotationForTest(): void {
  rotationState.origins = mergeEndpointOrigins([]);
  rotationState.sticky = null;
  rotationState.cooldownUntil.clear();
  rotationState.lastRefreshAt = Number.NEGATIVE_INFINITY;
  rotationState.refreshing = false;
  rotationNow = () => Date.now();
  rotationRefreshIntervalMs = 10 * 60_000;
}

/** 后台刷新网站线路名单（fire-and-forget）：失败保留旧名单，不阻塞当前请求。 */
function maybeRefreshOrigins(baseFetch: typeof globalThis.fetch): void {
  const now = rotationNow();
  if (rotationState.refreshing || now - rotationState.lastRefreshAt < rotationRefreshIntervalMs) {
    return;
  }
  rotationState.refreshing = true;
  rotationState.lastRefreshAt = now;
  const target = rotationState.sticky ?? rotationState.origins[0] ?? WECODE_DEFAULT_ORIGIN;
  void (async () => {
    try {
      const signal =
        typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
          ? AbortSignal.timeout(8_000)
          : undefined;
      const res = await baseFetch(`${target}/api/status`, signal ? { signal } : undefined);
      if (!res.ok) return;
      const payload: unknown = await res.json().catch(() => null);
      const siteOrigins = parseApiInfoOrigins(payload);
      if (siteOrigins.length > 0) {
        rotationState.origins = mergeEndpointOrigins(siteOrigins);
      }
    } catch {
      // 刷新失败保留旧名单，下个周期再试。
    } finally {
      rotationState.refreshing = false;
    }
  })();
}

function orderCandidates(): string[] {
  const t = rotationNow();
  const ready = rotationState.origins.filter(
    (origin) => (rotationState.cooldownUntil.get(origin) ?? 0) <= t,
  );
  if (ready.length === 0) return rotationState.origins.slice();
  const sticky = rotationState.sticky;
  return sticky && ready.includes(sticky)
    ? [sticky, ...ready.filter((origin) => origin !== sticky)]
    : ready;
}

export function createWeCodeEndpointRotationFetch(
  options: RotationOptions,
): typeof globalThis.fetch {
  const baseFetch = options.fetch;
  if (options.now) rotationNow = options.now;
  if (typeof options.refreshIntervalMs === "number") {
    rotationRefreshIntervalMs = options.refreshIntervalMs;
  }

  return async function wecodeRotationFetch(input, init) {
    let parsed: URL | null = null;
    try {
      if (typeof input === "string" || input instanceof URL) {
        parsed = new URL(input.toString());
      } else if (input instanceof Request) {
        parsed = new URL(input.url);
      }
    } catch {
      parsed = null;
    }
    if (!parsed || !sameHostname(parsed.hostname, rotationState.origins)) {
      return baseFetch(input, init);
    }

    maybeRefreshOrigins(baseFetch);

    const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    if (signal?.aborted) {
      throw signal.reason ?? new DOMException("Aborted", "AbortError");
    }

    // 流式 body 不可重放：只尝试第一候选。Request 输入先 clone 缓冲。
    const streamBody =
      typeof ReadableStream !== "undefined" && init?.body instanceof ReadableStream;
    let bufferedBody: ArrayBuffer | undefined;
    if (input instanceof Request && input.method !== "GET" && input.method !== "HEAD") {
      bufferedBody = await input.clone().arrayBuffer();
    }

    const baseHeaders = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    );
    baseHeaders.delete("host");

    const candidates = orderCandidates();
    let lastError: unknown;
    for (let i = 0; i < candidates.length; i++) {
      const origin = candidates[i] as string;
      const candidateUrl = replaceOrigin(parsed, origin);
      const perInit: RequestInit = {
        ...(init ?? {}),
        method: init?.method ?? (input instanceof Request ? input.method : undefined),
        headers: new Headers(baseHeaders),
        signal,
      };
      if (bufferedBody !== undefined) perInit.body = bufferedBody;
      try {
        const resp = await baseFetch(candidateUrl.toString(), perInit);
        if (FAILOVER_STATUSES.has(resp.status) && i < candidates.length - 1 && !streamBody) {
          rotationState.cooldownUntil.set(origin, rotationNow() + COOLDOWN_MS);
          // 还有下一候选才丢弃响应体；最后候选原样返回，调用方还要读。
          try {
            await resp.body?.cancel();
          } catch {
            /* ignore */
          }
          continue;
        }
        // 只有明确成功才粘住，业务 4xx 不证明线路健康。
        if (resp.ok) {
          rotationState.sticky = origin;
        }
        return resp;
      } catch (err) {
        // 用户取消不轮换；signal 未 aborted 的 AbortError 按网络失败轮换。
        if (signal?.aborted || streamBody || i === candidates.length - 1) {
          throw err;
        }
        rotationState.cooldownUntil.set(origin, rotationNow() + COOLDOWN_MS);
        lastError = err;
      }
    }
    throw lastError ?? new TypeError("wecode: all endpoints failed");
  };
}

import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  createWeCodeEndpointRotationFetch,
  mergeEndpointOrigins,
  parseApiInfoOrigins,
  __resetWeCodeEndpointRotationForTest,
} from "../src/model/wecode-endpoint-rotation.js";

const ICESTREAM = "https://icestream.cc.cd";
const FALLBACK = "https://api.luonew.fun";
const STATUS_OK = () =>
  new Response(
    JSON.stringify({ data: { api_info: [{ url: ICESTREAM }, { url: FALLBACK }] } }),
    { status: 200 }
  );

type Rec = { url: string; init?: RequestInit };

function makeFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: Rec[] = [];
  const fn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, init });
    if (url.endsWith("/api/status")) return STATUS_OK();
    return handler(url, init);
  });
  return { fn: fn as unknown as typeof fetch, calls };
}

const flush = async () => {
  await Promise.resolve();
  await new Promise((r) => setImmediate(r));
  await Promise.resolve();
};

beforeEach(() => {
  __resetWeCodeEndpointRotationForTest();
});

describe("parseApiInfoOrigins", () => {
  it("解析 data.api_info[].url，去重保序", () => {
    const out = parseApiInfoOrigins({
      data: {
        api_info: [
          { url: "https://a.com/x" },
          { url: "https://b.com" },
          { url: "https://a.com/other" },
          { url: "not a url" },
          { nope: 1 },
        ],
      },
    });
    expect(out).toEqual(["https://a.com", "https://b.com"]);
  });

  it("非法 payload 返回空数组", () => {
    expect(parseApiInfoOrigins(null)).toEqual([]);
    expect(parseApiInfoOrigins({})).toEqual([]);
    expect(parseApiInfoOrigins({ data: { api_info: "x" } })).toEqual([]);
    expect(parseApiInfoOrigins("xxx")).toEqual([]);
  });
});

describe("mergeEndpointOrigins", () => {
  it("空名单也保留 icestream 与兜底", () => {
    expect(mergeEndpointOrigins([])).toEqual([ICESTREAM, FALLBACK]);
  });

  it("网站把 api 放第一仍 icestream 第一", () => {
    expect(mergeEndpointOrigins([FALLBACK, "https://c.com", ICESTREAM])).toEqual([
      ICESTREAM,
      FALLBACK,
      "https://c.com",
    ]);
  });

  it("兜底不可被删除且保留网站新增线路", () => {
    expect(mergeEndpointOrigins(["https://new.com"])).toEqual([
      ICESTREAM,
      "https://new.com",
      FALLBACK,
    ]);
  });
});

describe("createWeCodeEndpointRotationFetch", () => {
  it("icestream throw 后切到 api 成功", async () => {
    const { fn, calls } = makeFetch((url) => {
      if (url.startsWith(ICESTREAM)) throw new Error("boom");
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    const wf = createWeCodeEndpointRotationFetch({ fetch: fn, now: () => 0 });
    const res = await wf(`${ICESTREAM}/v1/chat`, { method: "POST" });
    expect(res.status).toBe(200);
    await flush();
    const origins = calls
      .filter((c) => !c.url.endsWith("/api/status"))
      .map((c) => new URL(c.url).origin);
    expect(origins).toEqual([ICESTREAM, FALLBACK]);
  });

  it("icestream 530 后切到 api 成功", async () => {
    const { fn, calls } = makeFetch((url) => {
      if (url.startsWith(ICESTREAM)) return new Response("bad", { status: 530 });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    const wf = createWeCodeEndpointRotationFetch({ fetch: fn, now: () => 0 });
    const res = await wf(`${ICESTREAM}/v1/x`);
    expect(res.status).toBe(200);
    const origins = calls
      .filter((c) => !c.url.endsWith("/api/status"))
      .map((c) => new URL(c.url).origin);
    expect(origins).toEqual([ICESTREAM, FALLBACK]);
  });

  it("成功粘住：后续请求直接走 api，冷却过后依然粘住", async () => {
    let t = 0;
    const { fn, calls } = makeFetch((url) => {
      if (url.startsWith(ICESTREAM)) return new Response("bad", { status: 530 });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    const wf = createWeCodeEndpointRotationFetch({
      fetch: fn,
      now: () => t,
      refreshIntervalMs: 1e9,
    });
    await wf(`${ICESTREAM}/a`);
    calls.length = 0;
    await wf(`${ICESTREAM}/b`);
    let origins = calls
      .filter((c) => !c.url.endsWith("/api/status"))
      .map((c) => new URL(c.url).origin);
    expect(origins).toEqual([FALLBACK]);

    calls.length = 0;
    t = 120_000;
    await wf(`${ICESTREAM}/c`);
    origins = calls
      .filter((c) => !c.url.endsWith("/api/status"))
      .map((c) => new URL(c.url).origin);
    expect(origins).toEqual([FALLBACK]);
  });

  it("非 WeCode 域名透传", async () => {
    const { fn, calls } = makeFetch(() => new Response("{}", { status: 200 }));
    const wf = createWeCodeEndpointRotationFetch({ fetch: fn, now: () => 0 });
    const res = await wf("https://example.com/api");
    expect(res.status).toBe(200);
    expect(calls.length).toBe(1);
    expect(calls[0].url).toBe("https://example.com/api");
  });

  it("signal 已 aborted：拒绝且不调用底层 fetch", async () => {
    const { fn, calls } = makeFetch(() => new Response("{}", { status: 200 }));
    const wf = createWeCodeEndpointRotationFetch({ fetch: fn, now: () => 0 });
    const ac = new AbortController();
    ac.abort();
    await expect(wf(`${ICESTREAM}/v1`, { signal: ac.signal })).rejects.toThrow();
    expect(calls.filter((c) => !c.url.endsWith("/api/status")).length).toBe(0);
  });

  it("全部失败返回最后响应且 body 可读", async () => {
    const { fn } = makeFetch((url) => {
      const body = url.startsWith(ICESTREAM) ? "icestream-down" : "api-down";
      return new Response(body, { status: 530 });
    });
    const wf = createWeCodeEndpointRotationFetch({ fetch: fn, now: () => 0 });
    const res = await wf(`${ICESTREAM}/v1`);
    expect(res.status).toBe(530);
    expect(await res.text()).toBe("api-down");
  });
});

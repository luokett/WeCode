/**
 * WeCode 多账号额度查询（自有文件；移植官方更新时不要被覆盖）。
 *
 * 用途：给「额度管理器」面板查询**指定账号**（非当前登录账号）的 Start Plan 免费额度。
 *
 * 为什么必须放在 host 侧：
 * 官方 billing/balance 接口不带 CORS 头，渲染进程无法直连；且凭据解密只在 host 侧。
 * 本模块只接受一个 authorization 字符串，不读全局凭据，因此可以查询任意账号。
 */
import type { ApiClient } from "@zcode/shared";
import {
  buildZaiStartPlanBalanceUrl,
  fetchZaiStartPlanBalanceEnvelope,
  type ZaiStartPlanBalanceEnvelope,
} from "../model-provider/zaiStartPlanBilling.js";

/** billing/balance 返回的单个额度桶 */
type RawBalance = NonNullable<
  NonNullable<ZaiStartPlanBalanceEnvelope["data"]>["balances"]
>[number];

/** 单个额度桶的摘要（跨进程可序列化） */
export interface WeCodeAccountBalanceBucket {
  /** 桶名（如 "GLM-4.7"），可能为空 */
  name: string;
  totalUnits: number | null;
  usedUnits: number | null;
  availableUnits: number | null;
  /** 剩余百分比 0-100；无法计算时为 null */
  remainingPercent: number | null;
  /** 能力标签（model:xxx 等） */
  capabilities: string[];
  periodEnd: number | null;
}

/** 一个账号的额度查询结果 */
export interface WeCodeAccountBalanceResult {
  /** 查询是否成功拿到业务数据 */
  ok: boolean;
  /** 失败原因（ok=false 时） */
  error?: string;
  /** 账号是否处于未认证/凭据失效状态 */
  unauthenticated?: boolean;
  /** 是否有生效中的 Start Plan */
  hasActiveStartPlan: boolean;
  /** 额度桶列表 */
  buckets: WeCodeAccountBalanceBucket[];
  /** 全部桶里最高的剩余百分比（面板用于快速展示）；无数据为 null */
  primaryRemainingPercent: number | null;
}

/** 额度查询请求（跨进程契约） */
export interface WeCodeAccountBalanceRequest {
  /**
   * 账号凭据：形如 `Bearer <zcodeJwtToken>`。
   * 由调用方从保险库取出该账号的 JWT 后拼好，host 侧不读全局凭据。
   */
  authorization: string;
}

function toNumberOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function hasActivePlan(payload: ZaiStartPlanBalanceEnvelope): boolean {
  return (payload.data?.plans ?? []).some(
    (plan) => plan.status?.trim().toLowerCase() === "active",
  );
}

function toBucket(balance: RawBalance): WeCodeAccountBalanceBucket {
  const total = toNumberOrNull(balance.total_units);
  const available = toNumberOrNull(balance.available_units);
  const remainingPercent =
    total !== null && total > 0 && available !== null
      ? Math.max(0, Math.min(100, (available / total) * 100))
      : null;

  return {
    name: balance.show_name?.trim() ?? "",
    totalUnits: total,
    usedUnits: toNumberOrNull(balance.used_units),
    availableUnits: available,
    remainingPercent,
    capabilities: (balance.capabilities ?? []).map((item) => item.trim()).filter(Boolean),
    periodEnd: toNumberOrNull(balance.period_end),
  };
}

/**
 * 查询指定 authorization 对应账号的 Start Plan 额度。
 *
 * @param authorization 形如 `Bearer <zcodeJwtToken>`
 */
export async function queryWeCodeAccountBalance(
  apiClient: ApiClient,
  authorization: string,
): Promise<WeCodeAccountBalanceResult> {
  const token = authorization.trim();
  if (!token) {
    return {
      ok: false,
      error: "missing-authorization",
      unauthenticated: true,
      hasActiveStartPlan: false,
      buckets: [],
      primaryRemainingPercent: null,
    };
  }

  let payload: ZaiStartPlanBalanceEnvelope;
  try {
    payload = await fetchZaiStartPlanBalanceEnvelope(apiClient, token);
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      hasActiveStartPlan: false,
      buckets: [],
      primaryRemainingPercent: null,
    };
  }

  // 业务 envelope 非 0 表示凭据失效或无权访问，按未认证处理。
  if (payload.code !== undefined && payload.code !== 0) {
    return {
      ok: false,
      error: payload.msg?.trim() || `balance-code-${payload.code}`,
      unauthenticated: true,
      hasActiveStartPlan: false,
      buckets: [],
      primaryRemainingPercent: null,
    };
  }

  const buckets = (payload.data?.balances ?? []).map(toBucket);
  const percents = buckets
    .map((bucket) => bucket.remainingPercent)
    .filter((value): value is number => value !== null);

  return {
    ok: true,
    hasActiveStartPlan: hasActivePlan(payload),
    buckets,
    primaryRemainingPercent: percents.length > 0 ? Math.max(...percents) : null,
  };
}

/** 供日志/诊断使用的接口地址（不发起请求）。 */
export function weCodeAccountBalanceUrl(): string {
  return buildZaiStartPlanBalanceUrl();
}

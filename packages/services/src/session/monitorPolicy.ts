/**
 * 监控判定规则（A 期：纯规则，不调 LLM）。
 *
 * 设计约束全部来自已知的坑：
 * - **"在等用户"绝不能催**：会话停下来有两种完全不同的原因——意外中断/出错（该催），
 *   和等主人确认权限/回答问题（催了就是替主人做决定，可能烧钱甚至做出破坏性操作）。
 *   待处理交互必须**优先**判跳过，且优先于"终态"判断。
 * - **只认终态**：completedInterrupted / error。running 的会话可能只是慢，不催。
 * - **静默窗口**：刚结束的 turn 后面可能还有下一轮，太早催会打断正常节奏。
 * - **冷却与限流**：同一会话冷却期内只提醒一次；每小时有上限（防刷屏与成本失控）。
 * - **纯函数 + 注入时钟**：好测、可复现；host 侧只负责喂数据与执行动作。
 *
 * 这里只做"该不该提醒"的判断，不做发送；A 期发送由主人一键确认。
 */

export interface MonitorPolicyConfig {
  /** 静默多久才算"疑似卡住"（默认 10 分钟） */
  quietMs?: number;
  /** 同一会话的提醒冷却（默认 30 分钟） */
  cooldownMs?: number;
  /** 同一会话每小时最多提醒几次（默认 3） */
  maxNoticesPerHour?: number;
}

const DEFAULT_QUIET_MS = 10 * 60_000;
const DEFAULT_COOLDOWN_MS = 30 * 60_000;
const DEFAULT_MAX_NOTICES_PER_HOUR = 3;
const HOUR_MS = 60 * 60_000;

/** 判定所需的最小事实集（host 侧从 sessions-index 的 SessionSummary 映射过来） */
export interface MonitorSessionFacts {
  sessionId: string;
  /** SessionSummary.phase：draft/prewarming/running/completedSuccess/completedInterrupted/error */
  phase: string;
  /**
   * 用户主动归档（会话已收进归档区）。
   *
   * ⚠ 不要用 sessions-index 的 `sessionEnded`：它的语义是"当前轮已收口"
   * （`sessionEnded = phase !== "error"`，product-projection.ts），**中断时也是 true**。
   * 拿它当"已完成"会把最该监控的"中断"场景整个排除掉（实测踩过）。
   */
  archived?: boolean;
  /** 有没有待处理的交互（权限请求 / AskUserQuestion / 等输入） */
  hasPendingInteraction?: boolean;
  /** 最后一次活动时间（毫秒时间戳） */
  lastActivityAt?: number;
  /** 便于人工阅读的标题（可选，只用于生成提醒文案） */
  title?: string;
}

export type MonitorSkipCode =
  | "archived"
  | "awaiting_user"
  | "not_terminal"
  | "still_active"
  | "cooling_down"
  | "hourly_cap";

export type MonitorNoticeReason = "interrupted" | "error";

export type MonitorDecision =
  | {
      action: "notify";
      sessionId: string;
      reason: MonitorNoticeReason;
      /** 已静默多久（毫秒） */
      quietMs: number;
      title?: string;
    }
  | { action: "skip"; sessionId: string; code: MonitorSkipCode };

/**
 * 判定一个会话是否值得提醒主人（A 期只提醒，不自动催跑）。
 *
 * `recentNoticeAt` 是该会话最近的提醒时间戳（由 SessionNoticeLedger 提供），
 * 用于冷却与每小时上限。判定顺序即优先级：结束 → 等用户 → 非终态 → 静默 → 冷却 → 限流。
 */
export function evaluateMonitorSession(input: {
  facts: MonitorSessionFacts;
  now: number;
  config?: MonitorPolicyConfig;
  recentNoticeAt?: readonly number[];
}): MonitorDecision {
  const { facts, now, recentNoticeAt = [] } = input;
  const quietMs = input.config?.quietMs ?? DEFAULT_QUIET_MS;
  const cooldownMs = input.config?.cooldownMs ?? DEFAULT_COOLDOWN_MS;
  const maxNoticesPerHour = input.config?.maxNoticesPerHour ?? DEFAULT_MAX_NOTICES_PER_HOUR;
  const skip = (code: MonitorSkipCode): MonitorDecision => ({
    action: "skip",
    sessionId: facts.sessionId,
    code,
  });

  // 用户主动归档的会话不该被催（这是"用户关了它"，不是"它卡住了"）。
  if (facts.archived === true) return skip("archived");
  // 等主人：绝对不能催。这一条必须先于终态判断——终态 + 待交互 = 在等回答。
  if (facts.hasPendingInteraction === true) return skip("awaiting_user");

  const reason: MonitorNoticeReason | undefined =
    facts.phase === "completedInterrupted"
      ? "interrupted"
      : facts.phase === "error"
        ? "error"
        : undefined;
  if (reason === undefined) return skip("not_terminal");

  // 静默窗口：刚停下的会话可能马上还会继续，太早提醒是噪音。
  const idleMs = facts.lastActivityAt === undefined ? Number.POSITIVE_INFINITY : now - facts.lastActivityAt;
  if (idleMs < quietMs) return skip("still_active");

  // 冷却：同一会话短时间内只提醒一次。
  const lastNotice = recentNoticeAt.reduce<number | undefined>(
    (max, at) => (max === undefined || at > max ? at : max),
    undefined,
  );
  if (lastNotice !== undefined && now - lastNotice < cooldownMs) return skip("cooling_down");

  // 每小时上限：防刷屏，也防"一直催"变成成本黑洞。
  const lastHour = recentNoticeAt.filter((at) => now - at < HOUR_MS);
  if (lastHour.length >= maxNoticesPerHour) return skip("hourly_cap");

  return {
    action: "notify",
    sessionId: facts.sessionId,
    reason,
    quietMs: Number.isFinite(idleMs) ? idleMs : 0,
    ...(facts.title ? { title: facts.title } : {}),
  };
}

/** 生成给主人看的证据文案（A 期：判定必须可审计，不只给一个结论） */
export function describeMonitorNotice(decision: MonitorDecision): string {
  if (decision.action === "skip") {
    const label: Record<MonitorSkipCode, string> = {
      archived: "会话已被归档",
      awaiting_user: "正在等主人回答，不能催",
      not_terminal: "会话不在终态（可能在正常运行）",
      still_active: "仍在静默观察窗口内",
      cooling_down: "冷却期内已提醒过",
      hourly_cap: "本小时提醒次数已达上限",
    };
    return `${decision.sessionId}：${label[decision.code]}`;
  }
  const minutes = Math.max(1, Math.round(decision.quietMs / 60_000));
  const reason = decision.reason === "interrupted" ? "运行被中断" : "运行出错";
  const name = decision.title ? `「${decision.title}」` : decision.sessionId;
  return `${name} ${reason}，已静默 ${minutes} 分钟，建议提醒它继续。`;
}

/**
 * 提醒账本：按会话记录提醒时间，提供冷却与限流所需的窗口。
 * 放在内存里即可——重启后最坏是多提醒一次，不值得为它落盘。
 */
export class SessionNoticeLedger {
  private readonly bySession = new Map<string, number[]>();

  record(sessionId: string, at: number): void {
    const list = this.bySession.get(sessionId) ?? [];
    list.push(at);
    this.bySession.set(sessionId, list);
  }

  /** 该会话过去 windowMs 内的提醒时间戳 */
  recent(sessionId: string, now: number, windowMs = HOUR_MS): number[] {
    return (this.bySession.get(sessionId) ?? []).filter((at) => now - at < windowMs);
  }

  /** 清理过期记录，避免长跑进程内存缓慢增长 */
  prune(now: number, keepMs = 24 * HOUR_MS): void {
    for (const [sessionId, list] of this.bySession) {
      const kept = list.filter((at) => now - at < keepMs);
      if (kept.length === 0) this.bySession.delete(sessionId);
      else this.bySession.set(sessionId, kept);
    }
  }

  clear(): void {
    this.bySession.clear();
  }
}

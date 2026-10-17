import {
  SessionNoticeLedger,
  describeMonitorNotice,
  evaluateMonitorSession,
  type MonitorPolicyConfig,
  type MonitorSessionFacts,
} from "@zcode/services";

/**
 * 渲染层的监控建议聚合（纯逻辑，不依赖 React，便于单测）。
 *
 * 数据来自会话列表项（WindowHostControllerTaskListItem）：`activity.phase` 是**原始 phase**
 * （能区分 completedInterrupted 与 completedSuccess），`pendingInteraction` 表示"正在等主人"，
 * `activity.lastActivityAt`/`updatedAt` 提供静默时长。
 *
 * A 期只产出"建议"，不发送。判定的"绝不能催"规则全部在 `evaluateMonitorSession` 里。
 */

/** 只取判定需要的最小字段，避免把 UI 组件绑死在 host 内部类型上 */
export interface MonitorTaskLike {
  taskId: string;
  title?: string;
  workspacePath?: string;
  workspaceIdentity?: string;
  archived?: boolean;
  pendingInteraction?: unknown;
  status?: "running" | "completed" | "error";
  updatedAt?: number;
  activity?: {
    phase?: string;
    lastActivityAt?: number;
    pendingInteractions?: unknown;
  };
}

export interface MonitorSuggestion {
  sessionId: string;
  title?: string;
  workspacePath?: string;
  workspaceIdentity?: string;
  reason: "interrupted" | "error";
  quietMs: number;
  /** 判定证据（会话/原因/静默多久），用于面板展示，便于主人核对 */
  evidence: string;
  /** 建议预填到该会话输入框的文案（由主人按下发送；A 期不代发） */
  nudgeText: string;
}

/** 预填文案：既推动继续，又明确"不要假设已同意任何待确认操作"。 */
export function buildNudgeText(input: { reason: "interrupted" | "error" }): string {
  const lead =
    input.reason === "error"
      ? "上一步运行出错了，请检查错误并从失败处继续。"
      : "上一步运行被中断了，请从断开的地方继续完成这个任务。";
  return [
    lead,
    "如果停下是因为缺少信息或权限，请明确说明你需要什么，不要假设我已经同意任何待确认的操作。",
    "完成后用一句话报告结果与仍然存在的风险。",
  ].join("\n");
}

/** 列表项 → 判定事实。phase 优先取 live activity 的原始 phase。 */
export function buildMonitorFacts(task: MonitorTaskLike): MonitorSessionFacts {
  const phase =
    task.activity?.phase ??
    (task.status === "error" ? "error" : task.status === "running" ? "running" : "completedSuccess");
  const pendingInteractions = task.activity?.pendingInteractions;
  return {
    sessionId: task.taskId,
    phase,
    sessionEnded: task.archived === true,
    hasPendingInteraction:
      task.pendingInteraction !== undefined && task.pendingInteraction !== null
        ? true
        : Array.isArray(pendingInteractions)
          ? pendingInteractions.length > 0
          : false,
    lastActivityAt: task.activity?.lastActivityAt ?? task.updatedAt,
    ...(task.title ? { title: task.title } : {}),
  };
}

/**
 * 对整张列表做一次判定，返回"值得提醒主人"的建议。
 * `ledger` 由调用方持有（冷却/限流）；这里只读不写——真正的"已提醒"由 UI 在用户处理时记录，
 * 避免"只是展示面板"就把冷却额度消耗掉。
 */
export function evaluateMonitorSuggestions(input: {
  tasks: readonly MonitorTaskLike[];
  now: number;
  ledger: SessionNoticeLedger;
  config?: MonitorPolicyConfig;
}): { suggestions: MonitorSuggestion[]; considered: number } {
  const suggestions: MonitorSuggestion[] = [];
  for (const task of input.tasks) {
    const facts = buildMonitorFacts(task);
    const decision = evaluateMonitorSession({
      facts,
      now: input.now,
      config: input.config,
      recentNoticeAt: input.ledger.recent(facts.sessionId, input.now),
    });
    if (decision.action !== "notify") continue;
    suggestions.push({
      sessionId: decision.sessionId,
      ...(decision.title ? { title: decision.title } : {}),
      ...(task.workspacePath ? { workspacePath: task.workspacePath } : {}),
      ...(task.workspaceIdentity ? { workspaceIdentity: task.workspaceIdentity } : {}),
      reason: decision.reason,
      quietMs: decision.quietMs,
      evidence: describeMonitorNotice(decision),
      nudgeText: buildNudgeText({ reason: decision.reason }),
    });
  }
  return { suggestions, considered: input.tasks.length };
}

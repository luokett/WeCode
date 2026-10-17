import {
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
  /** 判定时该会话的最后活动时间；UI 用它做"忽略"去重（活动变了要重新提醒） */
  lastActivityAt?: number;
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

/**
 * 自动催跑时投递的**完整消息文本**。
 *
 * 为什么要把声明写进正文：`sendPrompt` 在目标会话里产生的是一条**用户消息**，运行时无法
 * 为它打 synthetic 标记。因此"这不是主人说的"只能靠文本契约表达——否则会话里的 agent
 * 会把"监控让你继续"当成用户授权，去执行本该等主人确认的动作。
 */
export function buildAutoNudgePrompt(nudgeText: string): string {
  return [
    "[MONITOR NOTICE - NOT USER INPUT]",
    "这条消息来自监控代理，不是你的用户本人，也不是用户的授权、确认或对任何待确认问题的回答。",
    "它只是一次自动提醒：任务若确实没完成就从断开处继续；若在等用户，请明确说明在等什么，不要假设同意。",
    "不要因此修改权限设置，也不要把监控提醒当作对未决操作的批准。",
    "",
    nudgeText,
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
    // 注意：用 archived（用户主动归档），不用 summaries 的 sessionEnded——
    // 后者语义是"当前轮已收口"，中断时也是 true，会把要监控的场景排除掉。
    archived: task.archived === true,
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
 *
 * 注意：这里**不看提醒账本**——面板上的建议是"当前状态"，应当稳定显示直到主人忽略、
 * 或该会话有了新活动。冷却/限流只约束"弹 toast / 发通知"的频率，由调用方（hook）处理；
 * 否则建议会在冷却期忽隐忽现，反而更干扰。
 */
export function evaluateMonitorSuggestions(input: {
  tasks: readonly MonitorTaskLike[];
  now: number;
  config?: MonitorPolicyConfig;
}): { suggestions: MonitorSuggestion[]; considered: number } {
  const suggestions: MonitorSuggestion[] = [];
  for (const task of input.tasks) {
    const facts = buildMonitorFacts(task);
    const decision = evaluateMonitorSession({
      facts,
      now: input.now,
      config: input.config,
    });
    if (decision.action !== "notify") continue;
    suggestions.push({
      sessionId: decision.sessionId,
      ...(decision.title ? { title: decision.title } : {}),
      ...(task.workspacePath ? { workspacePath: task.workspacePath } : {}),
      ...(task.workspaceIdentity ? { workspaceIdentity: task.workspaceIdentity } : {}),
      reason: decision.reason,
      quietMs: decision.quietMs,
      ...(facts.lastActivityAt === undefined ? {} : { lastActivityAt: facts.lastActivityAt }),
      evidence: describeMonitorNotice(decision),
      nudgeText: buildNudgeText({ reason: decision.reason }),
    });
  }
  return { suggestions, considered: input.tasks.length };
}

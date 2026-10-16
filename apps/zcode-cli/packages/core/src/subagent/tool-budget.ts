// ============================================================
// Subagent Tool-Call Budget
// ============================================================
//
// 为什么需要这件东西：`maxTurns` 在这条路径上是**死配置**——`runtime/methods/subagent.ts`
// 把它的默认值（4）写进子运行时配置，但全仓没有任何地方读它来停止子智能体（唯一读到
// 它的地方是记忆抽取的循环）。于是子智能体可以无限跑下去：实测一个只读探查子智能体跑了
// 96 次 / 210 次工具调用，分别烧掉 317 万 / 1500 万 token、24 分钟 / 104 分钟——因为每次
// 工具调用都是一次模型请求，而请求里要重发已经累积的上下文，成本是"轮次 × 上下文"的乘法。
//
// 这里的做法：按**已完成的工具调用数**计预算（比"轮次"更准，因为一轮里可以并行多个调用）。
//   - 到软预算：向子智能体注入一条"立即收尾"的引导消息——保住它已经查到的东西，
//     而不是把它掐掉。这是治"跑太久"的主手段。
//   - 到硬预算：直接停（安全阀）。硬停可能丢掉部分结论，所以它只是兜底，正常不该触发。
//
// 预算来源：profile 的 maxTurns 若显式给了，就按它当"工具调用预算"用（这是唯一还活着的
// 用户可调旋钮，`.zcode/agents/*.md` frontmatter 可写）；否则按智能体类型给默认值。

export interface SubagentToolBudget {
  /** 到这条线就注入"收尾"引导 */
  soft: number;
  /** 到这条线直接停（安全阀） */
  hard: number;
}

/** 只读探查型：它该快——拿不到就报"已知 + 未知"，不该继续穷举。 */
const EXPLORE_BUDGET: SubagentToolBudget = { soft: 24, hard: 56 };
/** 通用型：要能真干活（写文件、跑构建），给足余量。 */
const GENERAL_BUDGET: SubagentToolBudget = { soft: 60, hard: 128 };

export function resolveSubagentToolBudget(input: {
  agentType: string;
  /** profile.maxTurns 显式值；未配置时为 undefined（不要用配置层那个默认 4） */
  configuredMaxTurns?: number;
}): SubagentToolBudget {
  const isExplore = input.agentType.trim().toLowerCase() === "explore";
  const fallback = isExplore ? EXPLORE_BUDGET : GENERAL_BUDGET;
  if (input.configuredMaxTurns === undefined || !Number.isFinite(input.configuredMaxTurns)) {
    return fallback;
  }
  const soft = Math.max(4, Math.floor(input.configuredMaxTurns));
  return { soft, hard: Math.max(soft + 8, Math.round(soft * 2)) };
}

/** 到达软预算时注入的收尾指令（英文，与其它子智能体提示词同一语言）。 */
export function buildBudgetWrapUpMessage(used: number, budget: SubagentToolBudget): string {
  return [
    `[Tool budget] You have used ${used} tool calls (soft budget ${budget.soft}).`,
    "Stop searching and report now: what you have established, the concrete evidence you already hold (file:line), and what remains unknown.",
    "Do not start new searches or read new files unless a single call is strictly required to make the report usable.",
  ].join(" ");
}

/**
 * 每个子智能体一个的计数器。放在闭包里而不是模块级 Map：
 * 一次运行的计数不该泄漏到下一次，也不需要清理。
 */
export function createSubagentToolBudgetCounter(budget: SubagentToolBudget) {
  let used = 0;
  let wrapUpSent = false;
  return {
    /** 记一次已完成的工具调用，返回本次应执行的动作 */
    count(): { used: number; wrapUp: boolean; stop: boolean } {
      used += 1;
      if (used >= budget.hard) return { used, wrapUp: false, stop: true };
      if (used >= budget.soft && !wrapUpSent) {
        wrapUpSent = true;
        return { used, wrapUp: true, stop: false };
      }
      return { used, wrapUp: false, stop: false };
    },
    get used() {
      return used;
    },
  };
}

export type SubagentToolBudgetCounter = ReturnType<typeof createSubagentToolBudgetCounter>;

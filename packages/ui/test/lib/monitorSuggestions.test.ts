import { describe, expect, it } from "vitest";
import { SessionNoticeLedger } from "@zcode/services";
import {
  buildMonitorFacts,
  buildNudgeText,
  evaluateMonitorSuggestions,
  type MonitorTaskLike,
} from "@/lib/monitorSuggestions.js";

/**
 * 监控建议聚合的测试：这是"面板上会出现什么"的唯一逻辑出口。
 * 重点仍是"绝不能催"——面板多一条误报，主人就会多一次被打断。
 */

const NOW = 1_800_000_000_000;
const MIN = 60_000;

const task = (overrides: Partial<MonitorTaskLike> = {}): MonitorTaskLike => ({
  taskId: "sess_1",
  title: "乡野片渲染",
  workspacePath: "/repo",
  status: "completed",
  updatedAt: NOW - 20 * MIN,
  activity: { phase: "completedInterrupted", lastActivityAt: NOW - 20 * MIN },
  ...overrides,
});

describe("列表项 → 判定事实", () => {
  it("优先用 live activity 的原始 phase（能区分 completedInterrupted 与 completedSuccess）", () => {
    expect(buildMonitorFacts(task()).phase).toBe("completedInterrupted");
    expect(buildMonitorFacts(task({ activity: { phase: "error" } })).phase).toBe("error");
  });

  it("没有 activity 时按 status 退化映射", () => {
    expect(buildMonitorFacts(task({ activity: undefined, status: "error" })).phase).toBe("error");
    expect(buildMonitorFacts(task({ activity: undefined, status: "running" })).phase).toBe("running");
    expect(buildMonitorFacts(task({ activity: undefined, status: "completed" })).phase).toBe(
      "completedSuccess",
    );
  });

  it("待处理交互两种形态都识别（meta 摘要 / activity 列表）", () => {
    expect(buildMonitorFacts(task({ pendingInteraction: { kind: "permission" } })).hasPendingInteraction).toBe(true);
    expect(buildMonitorFacts(task({ activity: { phase: "running", pendingInteractions: [{ kind: "tool" }] } })).hasPendingInteraction).toBe(true);
    expect(buildMonitorFacts(task({ activity: { phase: "running", pendingInteractions: [] } })).hasPendingInteraction).toBe(false);
    expect(buildMonitorFacts(task()).hasPendingInteraction).toBe(false);
  });

  it("归档视为已收尾；活动时间缺失时退化到 updatedAt", () => {
    expect(buildMonitorFacts(task({ archived: true })).sessionEnded).toBe(true);
    expect(buildMonitorFacts(task({ activity: { phase: "error" }, updatedAt: 123 })).lastActivityAt).toBe(123);
  });
});

describe("整表判定", () => {
  const evaluate = (
    tasks: MonitorTaskLike[],
    ledger = new SessionNoticeLedger(),
  ) => evaluateMonitorSuggestions({ tasks, now: NOW, ledger });

  it("中断 + 静默超窗 → 一条建议，带证据与预填文案", () => {
    const { suggestions, considered } = evaluate([task()]);
    expect(considered).toBe(1);
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0]).toMatchObject({ sessionId: "sess_1", reason: "interrupted" });
    expect(suggestions[0].evidence).toContain("20");
    expect(suggestions[0].evidence).toContain("运行被中断");
    expect(suggestions[0].nudgeText).toContain("继续完成这个任务");
    expect(suggestions[0].nudgeText).toContain("不要假设我已经同意");
  });

  it("在等主人 / 运行中 / 已归档 → 不出建议", () => {
    const { suggestions } = evaluate([
      task({ taskId: "a", pendingInteraction: { kind: "permission" } }),
      task({ taskId: "b", activity: { phase: "running", lastActivityAt: NOW - 30 * MIN } }),
      task({ taskId: "c", archived: true }),
    ]);
    expect(suggestions).toEqual([]);
  });

  it("冷却期内已提醒过 → 不再重复建议", () => {
    const ledger = new SessionNoticeLedger();
    ledger.record("sess_1", NOW - 5 * MIN);
    const { suggestions } = evaluate([task()], ledger);
    expect(suggestions).toEqual([]);
  });

  it("出错会话的建议文案走 error 分支", () => {
    const { suggestions } = evaluate([task({ activity: { phase: "error", lastActivityAt: NOW - 30 * MIN } })]);
    expect(suggestions[0].reason).toBe("error");
    expect(suggestions[0].nudgeText).toContain("出错了");
  });

  it("多个可疑会话各出一条，互不影响", () => {
    const { suggestions } = evaluate([
      task({ taskId: "a", updatedAt: NOW - 30 * MIN, activity: { phase: "completedInterrupted", lastActivityAt: NOW - 30 * MIN } }),
      task({ taskId: "b", updatedAt: NOW - 40 * MIN, activity: { phase: "error", lastActivityAt: NOW - 40 * MIN } }),
    ]);
    expect(suggestions.map((s) => s.sessionId)).toEqual(["a", "b"]);
  });
});

describe("预填文案", () => {
  it("明确要求说明缺什么、不许假设授权、完成后报告风险", () => {
    for (const reason of ["interrupted", "error"] as const) {
      const text = buildNudgeText({ reason });
      expect(text).toContain("不要假设我已经同意");
      expect(text).toContain("报告结果");
    }
  });
});

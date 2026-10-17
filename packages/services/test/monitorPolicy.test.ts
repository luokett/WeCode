import { describe, expect, it } from "vitest";
import {
  SessionNoticeLedger,
  describeMonitorNotice,
  evaluateMonitorSession,
  type MonitorSessionFacts,
} from "../src/session/monitorPolicy.js";

/**
 * 监控判定规则的测试。A 期不调 LLM，所以每条规则都必须是可复现的纯逻辑；
 * 这里锁住的是"什么情况下**绝不能**催"——比"什么时候该催"更重要。
 */

const NOW = 1_800_000_000_000;
const MIN = 60_000;
const base: MonitorSessionFacts = {
  sessionId: "sess_1",
  phase: "completedInterrupted",
  lastActivityAt: NOW - 15 * MIN,
};

const evaluate = (facts: Partial<MonitorSessionFacts>, recentNoticeAt?: number[]) =>
  evaluateMonitorSession({ facts: { ...base, ...facts }, now: NOW, recentNoticeAt });

describe("绝不该催的情况", () => {
  it("正在等主人回答：即使处于中断终态也不催（这条最危险）", () => {
    const decision = evaluate({ hasPendingInteraction: true });
    expect(decision).toEqual({ action: "skip", sessionId: "sess_1", code: "awaiting_user" });
  });

  it("运行中但卡在权限/提问上：同样不催", () => {
    const decision = evaluate({ phase: "running", hasPendingInteraction: true });
    expect(decision).toMatchObject({ action: "skip", code: "awaiting_user" });
  });

  it("用户主动归档：不催（注意不是 sessionEnded——中断时它也是 true）", () => {
    const decision = evaluate({ archived: true });
    expect(decision).toMatchObject({ action: "skip", code: "archived" });
  });

  it("中断终态不会被 sessionEnded 语义误杀（回归：它的真实语义是当前轮已收口）", () => {
    // 生产里 interrupted 的 sessionEnded 为 true；这里显式模拟"事实里没有 archived"，
    // 判定必须仍然给 notify——否则最该监控的场景会被整个排除。
    const decision = evaluate({ phase: "completedInterrupted" });
    expect(decision).toMatchObject({ action: "notify", reason: "interrupted" });
  });

  it("非终态（可能在正常运行/只是慢）：不催", () => {
    for (const phase of ["draft", "prewarming", "running", "completedSuccess"]) {
      expect(evaluate({ phase })).toMatchObject({ action: "skip", code: "not_terminal" });
    }
  });

  it("还在静默观察窗口内：不催（刚停下的 turn 后面可能还有下一轮）", () => {
    const decision = evaluate({ lastActivityAt: NOW - 2 * MIN });
    expect(decision).toMatchObject({ action: "skip", code: "still_active" });
  });

  it("冷却期内已提醒过：不重复催", () => {
    const decision = evaluate({}, [NOW - 5 * MIN]);
    expect(decision).toMatchObject({ action: "skip", code: "cooling_down" });
  });

  it("本小时提醒已达上限：不再催（防刷屏与成本失控）", () => {
    const decision = evaluate({}, [NOW - 40 * MIN, NOW - 35 * MIN, NOW - 32 * MIN]);
    expect(decision).toMatchObject({ action: "skip", code: "hourly_cap" });
  });
});

describe("该提醒的情况", () => {
  it("中断终态 + 静默超窗 + 无待交互 → 提醒，并给出静默时长", () => {
    const decision = evaluate({});
    expect(decision).toMatchObject({ action: "notify", reason: "interrupted" });
    if (decision.action === "notify") expect(decision.quietMs).toBe(15 * MIN);
  });

  it("出错终态同样提醒，原因区分开", () => {
    expect(evaluate({ phase: "error" })).toMatchObject({ action: "notify", reason: "error" });
  });

  it("超过冷却期后可以再次提醒", () => {
    const decision = evaluate({}, [NOW - 31 * MIN]);
    expect(decision).toMatchObject({ action: "notify" });
  });

  it("没有 lastActivityAt 时按静默无限久处理（不因缺字段而漏报）", () => {
    const decision = evaluate({ lastActivityAt: undefined });
    expect(decision).toMatchObject({ action: "notify" });
    if (decision.action === "notify") expect(decision.quietMs).toBe(0);
  });
});

describe("证据文案可审计", () => {
  it("提醒文案给出会话、原因、静默多久", () => {
    const text = describeMonitorNotice({
      action: "notify",
      sessionId: "sess_1",
      reason: "interrupted",
      quietMs: 15 * MIN,
      title: "乡野片渲染",
    });
    expect(text).toContain("「乡野片渲染」");
    expect(text).toContain("运行被中断");
    expect(text).toContain("15 分钟");
  });

  it("跳过也要说明原因（便于主人核对判定是否合理）", () => {
    expect(describeMonitorNotice({ action: "skip", sessionId: "s", code: "awaiting_user" })).toContain(
      "不能催",
    );
    expect(describeMonitorNotice({ action: "skip", sessionId: "s", code: "hourly_cap" })).toContain(
      "上限",
    );
  });
});

describe("提醒账本", () => {
  it("记录与按窗口取最近提醒；过期清理不误删窗口内的记录", () => {
    const ledger = new SessionNoticeLedger();
    ledger.record("a", NOW - 50 * MIN);
    ledger.record("a", NOW - 5 * MIN);
    ledger.record("b", NOW - 5 * MIN);

    expect(ledger.recent("a", NOW)).toHaveLength(2);
    expect(ledger.recent("a", NOW, 10 * MIN)).toHaveLength(1);
    expect(ledger.recent("missing", NOW)).toEqual([]);

    // 清理窗口 30 分钟：50 分钟前的那条被清掉，5 分钟前的保留
    ledger.prune(NOW, 30 * MIN);
    expect(ledger.recent("a", NOW)).toHaveLength(1);
    expect(ledger.recent("b", NOW)).toHaveLength(1);

    ledger.clear();
    expect(ledger.recent("a", NOW)).toEqual([]);
  });

  it("账本与判定联动：刚记过就进入冷却", () => {
    const ledger = new SessionNoticeLedger();
    ledger.record("sess_1", NOW - MIN);
    const decision = evaluateMonitorSession({
      facts: base,
      now: NOW,
      recentNoticeAt: ledger.recent("sess_1", NOW),
    });
    expect(decision).toMatchObject({ action: "skip", code: "cooling_down" });
  });
});

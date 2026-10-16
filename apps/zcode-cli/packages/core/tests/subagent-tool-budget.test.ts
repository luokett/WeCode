import { expect, it } from "vitest";
import {
  buildBudgetWrapUpMessage,
  createSubagentToolBudgetCounter,
  resolveSubagentToolBudget,
} from "../src/subagent/tool-budget.js";

/**
 * 工具调用预算的回归测试。
 *
 * 背景：`maxTurns` 在子智能体这条路径上没有消费点（写进 child 配置但没人读），
 * 于是子智能体可以无限跑——实测一个只读探查子智能体跑了 210 次工具调用、烧掉 1500 万
 * token。这套预算就是那条缺失的"够用就停"的边界：软预算引导收尾、硬预算兜底停止。
 */

it("Explore 与通用型拿到不同的默认预算（探查该快、通用要能干活）", () => {
  const explore = resolveSubagentToolBudget({ agentType: "Explore" });
  const general = resolveSubagentToolBudget({ agentType: "general-purpose" });
  expect(explore.soft).toBeLessThan(general.soft);
  expect(explore.hard).toBeGreaterThan(explore.soft);
  expect(general.hard).toBeGreaterThan(general.soft);
});

it("agentType 大小写不敏感，未知类型走通用预算", () => {
  expect(resolveSubagentToolBudget({ agentType: "explore" }).soft).toBe(
    resolveSubagentToolBudget({ agentType: "EXPLORE" }).soft,
  );
  expect(resolveSubagentToolBudget({ agentType: "custom-thing" }).soft).toBe(
    resolveSubagentToolBudget({ agentType: "general-purpose" }).soft,
  );
});

it("profile 显式给的 maxTurns 变成软预算（唯一还活着的用户旋钮），硬预算自动放大", () => {
  const budget = resolveSubagentToolBudget({ agentType: "Explore", configuredMaxTurns: 10 });
  expect(budget.soft).toBe(10);
  expect(budget.hard).toBe(20);
  // 极小值也要保底，避免把子智能体掐在一两次调用上
  expect(resolveSubagentToolBudget({ agentType: "Explore", configuredMaxTurns: 1 }).soft).toBe(4);
});

it("计数：软预算只提醒一次，之后继续计数直到硬预算才喊停", () => {
  const counter = createSubagentToolBudgetCounter({ soft: 3, hard: 6 });
  expect(counter.count()).toEqual({ used: 1, wrapUp: false, stop: false });
  expect(counter.count()).toEqual({ used: 2, wrapUp: false, stop: false });
  expect(counter.count()).toEqual({ used: 3, wrapUp: true, stop: false });
  expect(counter.count()).toEqual({ used: 4, wrapUp: false, stop: false });
  expect(counter.count()).toEqual({ used: 5, wrapUp: false, stop: false });
  expect(counter.count()).toEqual({ used: 6, wrapUp: false, stop: true });
  // 越过硬预算后不再重复喊停（调用方已停止；继续计数只为记账）
  expect(counter.count()).toEqual({ used: 7, wrapUp: false, stop: true });
  expect(counter.used).toBe(7);
});

it("软硬预算相等时不会既不提醒也不停止", () => {
  const counter = createSubagentToolBudgetCounter({ soft: 2, hard: 2 });
  expect(counter.count()).toEqual({ used: 1, wrapUp: false, stop: false });
  // 同一格同时到软硬预算：先按"停"处理（安全阀优先），不能既不发提醒也不停
  expect(counter.count()).toEqual({ used: 2, wrapUp: false, stop: true });
});

it("收尾指令包含用量、预算与「别再开新搜索」的明确要求", () => {
  const message = buildBudgetWrapUpMessage(24, { soft: 24, hard: 56 });
  expect(message).toContain("24 tool calls");
  expect(message).toContain("soft budget 24");
  expect(message).toContain("report now");
  expect(message).toContain("Do not start new searches");
});

import { expect, it } from "vitest";
import {
  mapTurnHeaderOrigin,
  mapUserInputOrigin,
} from "../src/zcode-protocol-v4/projection-rows.js";

/**
 * monitor 来源在 UI 投影里的归属。
 *
 * `mapUserInputOrigin` 有 `default → "realUser"`：如果新增的 "monitor" 不显式处理，
 * 监控消息会在 transcript 里被画成**主人自己说的话**——这正是最危险的那类错误
 * （用户会以为自己授权过）。这里锁死：monitor 必须是 synthetic，不能是 realUser。
 */
it("monitor 来源映射为 synthetic，绝不落到 realUser", () => {
  expect(mapUserInputOrigin("monitor")).toBe("synthetic");
  // 对照：真实用户仍归 realUser；背景任务/目标续跑保持原映射
  expect(mapUserInputOrigin(undefined)).toBe("realUser");
  expect(mapUserInputOrigin("background_task")).toBe("backgroundResult");
  expect(mapUserInputOrigin("goal-continuation")).toBe("goalContinuation");
});

it("monitor 发出的新轮不被标成 backgroundResult（没有背景任务产物可展示）", () => {
  // turnHeader 的 origin 影响轮头样式；monitor 是"用户点了一键催跑"，
  // 语义上仍由用户动作发起，因此保持 userInput，而 userInput row 自己是 synthetic。
  expect(mapTurnHeaderOrigin("monitor")).toBe("userInput");
  expect(mapTurnHeaderOrigin("background_task")).toBe("backgroundResult");
});

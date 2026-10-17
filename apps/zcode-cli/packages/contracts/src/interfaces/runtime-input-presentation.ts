import { z } from "zod";

/** 来源和实际消费形态的单一标记；缺失的旧历史不追溯转换。 */
export const RuntimeInputPresentationSchema = z.enum([
  "user_steer",
  "coordinator_steer",
  "coordinator_input",
  "subagent_reply_steer",
  "subagent_reply",
  "task_notification_steer",
  "task_notification",
  // 监控代理：`_steer` 是会话正在跑时的中途引导，另一个是会话空闲时排成新一轮。
  // 提示词模板必须明确"这不是主人的指令"，否则等于替主人做决定。
  "monitor_steer",
  "monitor_note",
]);
export type RuntimeInputPresentation = z.infer<typeof RuntimeInputPresentationSchema>;

export function parseRuntimeInputPresentation(
  value: unknown,
): RuntimeInputPresentation | undefined {
  const result = RuntimeInputPresentationSchema.safeParse(value);
  return result.success ? result.data : undefined;
}

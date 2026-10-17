import { useCallback, useMemo } from "react";
import { AlertTriangle, Copy, X } from "lucide-react";
import type { ZCodeTaskMeta } from "@zcode/shared";
import type { MonitorPolicyConfig } from "@zcode/services";
import { Button } from "@/components/ui/button.js";
import { toast } from "@/components/ui/toast.js";
import { useZCodeIntl } from "@/i18n/IntlProvider.js";
import { useMonitorSuggestions } from "@/hooks/useMonitorSuggestions.js";
import type { MonitorSuggestion } from "@/lib/monitorSuggestions.js";
import { getTaskListRowActivity } from "@/v4/taskListRowActivity.js";

/**
 * 验收/调试用的策略覆盖：`localStorage["wecode.monitor.quietMs"] = "1000"` 可把静默窗口
 * 从默认 10 分钟降到 1 秒，方便立刻看到监控条（不写界面上，避免变成常规设置）。
 */
function readDevPolicyConfig(): MonitorPolicyConfig | undefined {
  try {
    const raw = localStorage.getItem("wecode.monitor.quietMs");
    if (raw === null) return undefined;
    const quietMs = Number(raw);
    return Number.isFinite(quietMs) && quietMs >= 0 ? { quietMs } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * 侧栏监控条（A 期）：只提示"哪个会话疑似中断/出错"，不代发消息。
 *
 * 为什么动作是"打开 + 复制"而不是"一键发送"：渲染层没有跨会话发送通道（windowControllerService
 * 只有 list/delete/mutate），而 A 期的边界本来就是主人确认。由主人按下发送既零冒充风险，
 * 也避免把"agent 能替主人发消息"的能力提前放出来。
 */
export function MonitorSuggestionStrip({
  tasks,
  onOpenSession,
}: {
  tasks: readonly ZCodeTaskMeta[];
  onOpenSession?: (taskId: string) => void;
}) {
  const { intl } = useZCodeIntl();
  const devPolicyConfig = useMemo(readDevPolicyConfig, []);
  // 把 sidecar activity 摊平成判定输入（lib 不依赖 host 内部字段名）
  const facts = useMemo(
    () =>
      tasks.map((task) => {
        const activity = getTaskListRowActivity(task);
        return {
          taskId: task.taskId,
          title: task.title,
          workspacePath: task.workspacePath,
          workspaceIdentity: task.workspaceIdentity,
          status: task.status,
          pendingInteraction: task.pendingInteraction,
          updatedAt: task.updatedAt,
          ...(activity ? { activity } : {}),
        };
      }),
    [tasks],
  );
  const { suggestions, dismiss } = useMonitorSuggestions({ tasks: facts, config: devPolicyConfig });

  const copy = useCallback(
    async (suggestion: MonitorSuggestion) => {
      try {
        await navigator.clipboard.writeText(suggestion.nudgeText);
        toast(intl.formatMessage({ id: "monitor.copyDone" }));
      } catch {
        toast(intl.formatMessage({ id: "monitor.copyFailed" }));
      }
    },
    [intl],
  );

  if (suggestions.length === 0) {
    // 验收诊断：即使没有建议也留一条隐藏的"判定输入"快照，便于现场用 DOM 查
    // 它实际看到的 phase / 待交互 / 最后活动时间（不参与布局，不影响界面）。
    return (
      <div
        data-testid="monitor-debug"
        hidden
        data-facts={JSON.stringify(
          facts.map((fact) => ({
            id: fact.taskId.slice(-8),
            phase: fact.activity?.phase ?? null,
            status: fact.status ?? null,
            pending: Boolean(fact.pendingInteraction),
            pendingList: Array.isArray(fact.activity?.pendingInteractions)
              ? fact.activity?.pendingInteractions.length
              : 0,
            at: fact.activity?.lastActivityAt ?? fact.updatedAt ?? null,
          })),
        )}
        data-suggestions="0"
      />
    );
  }

  return (
    <div
      className="mx-2 my-1.5 rounded-lg border border-warning/30 bg-warning/10 px-2 py-1.5"
      data-testid="monitor-suggestion-strip"
    >
      <div
        data-testid="monitor-debug"
        hidden
        data-suggestions={String(suggestions.length)}
        data-facts={JSON.stringify(
          facts.map((fact) => ({
            id: fact.taskId.slice(-8),
            phase: fact.activity?.phase ?? null,
            status: fact.status ?? null,
            pending: Boolean(fact.pendingInteraction),
            at: fact.activity?.lastActivityAt ?? fact.updatedAt ?? null,
          })),
        )}
      />
      <div className="flex items-center gap-1.5 text-ui-caption font-medium text-warning">
        <AlertTriangle className="size-3 shrink-0" />
        <span>{intl.formatMessage({ id: "monitor.title" }, { count: suggestions.length })}</span>
      </div>
      <ul className="mt-1 space-y-1">
        {suggestions.map((suggestion) => (
          <li
            key={suggestion.sessionId}
            className="rounded-md bg-surface px-1.5 py-1"
            title={suggestion.evidence}
            data-testid="monitor-suggestion-row"
          >
            <p className="truncate text-ui-caption text-foreground">
              {suggestion.title ?? suggestion.sessionId}
            </p>
            <p className="mt-0.5 truncate text-ui-caption text-foreground-subtle">
              {suggestion.evidence}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={onOpenSession === undefined}
                onClick={() => onOpenSession?.(suggestion.sessionId)}
              >
                {intl.formatMessage({ id: "monitor.open" })}
              </Button>
              <Button type="button" variant="ghost" size="xs" onClick={() => void copy(suggestion)}>
                <Copy data-icon="inline-start" />
                {intl.formatMessage({ id: "monitor.copy" })}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="ml-auto text-foreground-subtle"
                onClick={() => dismiss(suggestion)}
                aria-label={intl.formatMessage({ id: "monitor.dismiss" })}
              >
                <X className="size-2.5" />
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

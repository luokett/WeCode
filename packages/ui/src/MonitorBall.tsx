import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Radar, Send, X } from "lucide-react";
import type { ZCodeTaskMeta } from "@zcode/shared";
import type { MonitorPolicyConfig } from "@zcode/services";
import { Button } from "@/components/ui/button.js";
import { toast } from "@/components/ui/toast.js";
import { useBaseWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { useMonitorSuggestions } from "@/hooks/useMonitorSuggestions.js";
import { buildAutoNudgePrompt, type MonitorSuggestion } from "@/lib/monitorSuggestions.js";
import { getTaskListRowActivity } from "@/v4/taskListRowActivity.js";

/**
 * 监控悬浮球（A+ 期）：应用内常驻，点开是对话框；可在开启后**自动督促**。
 *
 * 自动督促怎么做到的：渲染层没有"给别的会话发消息"的通道，这次补了一条
 * `windowControllerService.mutateTask({ kind: "send-prompt" })` → host 侧
 * `taskService.sendPrompt`。因为 sendPrompt 产生的是**用户消息**，运行时无法给它打
 * synthetic（monitor）标记，所以投递文本自带 "[MONITOR NOTICE - NOT USER INPUT]" 声明，
 * 明确"不是用户、不是授权、不许据此提权"——这是这套自动化能安全运行的前提。
 *
 * 自动督促的三道闸门：
 *   1) 只处理规则判定为"疑似中断/出错"的建议（等用户 / 运行中 / 归档一律不碰）
 *   2) 同一会话每小时最多 2 次自动催跑，且两次之间至少间隔 10 分钟
 *   3) 主人可随时关掉总开关（localStorage 持久化）
 */

const AUTO_STORAGE_KEY = "wecode.monitor.auto";
const AUTO_MAX_PER_HOUR = 2;
const AUTO_MIN_GAP_MS = 10 * 60_000;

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

interface MonitorLogEntry {
  at: number;
  text: string;
  tone: "auto" | "error";
}

export function MonitorBall({
  tasks,
  onOpenSession,
}: {
  tasks: readonly ZCodeTaskMeta[];
  onOpenSession?: (taskId: string) => void;
}) {
  const { windowControllerService } = useBaseWorkspaceServices();
  const policyConfig = useMemo(readDevPolicyConfig, []);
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
  const { suggestions, dismiss } = useMonitorSuggestions({ tasks: facts, config: policyConfig });

  const [open, setOpen] = useState(false);
  const [auto, setAuto] = useState(() => {
    try {
      return localStorage.getItem(AUTO_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [log, setLog] = useState<MonitorLogEntry[]>([]);
  const nudgedAtRef = useRef(new Map<string, number[]>());

  const toggleAuto = useCallback(() => {
    setAuto((current) => {
      const next = !current;
      try {
        localStorage.setItem(AUTO_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // 忽略存储失败：本次会话内仍然生效
      }
      return next;
    });
  }, []);

  const appendLog = useCallback((entry: MonitorLogEntry) => {
    setLog((current) => [entry, ...current].slice(0, 20));
  }, []);

  /** 手动/自动共用：把一条建议投递到目标会话 */
  const nudge = useCallback(
    async (suggestion: MonitorSuggestion, manual: boolean): Promise<boolean> => {
      if (!windowControllerService) return false;
      if (!suggestion.workspacePath) {
        appendLog({ at: Date.now(), text: `投递失败：缺少工作区路径（${suggestion.sessionId}）`, tone: "error" });
        return false;
      }
      try {
        await windowControllerService.mutateTask({
          address: {
            workspacePath: suggestion.workspacePath,
            ...(suggestion.workspaceIdentity
              ? { workspaceIdentity: suggestion.workspaceIdentity }
              : {}),
            taskId: suggestion.sessionId,
          },
          mutation: {
            kind: "send-prompt",
            content: buildAutoNudgePrompt(suggestion.nudgeText),
            clientLabel: manual ? "monitor (manual)" : "monitor (auto)",
          },
        });
        appendLog({
          at: Date.now(),
          text: `${manual ? "手动" : "自动"}催跑：${suggestion.title ?? suggestion.sessionId}`,
          tone: "auto",
        });
        return true;
      } catch (error) {
        appendLog({
          at: Date.now(),
          text: `催跑失败：${String(error).slice(0, 100)}`,
          tone: "error",
        });
        return false;
      }
    },
    [appendLog, windowControllerService],
  );

  const manualNudge = useCallback(
    (suggestion: MonitorSuggestion) => {
      void nudge(suggestion, true).then((ok) => {
        if (ok) toast("已提醒该会话继续");
      });
    },
    [nudge],
  );

  // 自动督促：到点、有额度、有间隔，才投递
  useEffect(() => {
    if (!auto || !windowControllerService) return;
    const now = Date.now();
    for (const suggestion of suggestions) {
      const history = (nudgedAtRef.current.get(suggestion.sessionId) ?? []).filter(
        (at) => now - at < 60 * 60_000,
      );
      if (history.length >= AUTO_MAX_PER_HOUR) continue;
      const last = history.at(-1);
      if (last !== undefined && now - last < AUTO_MIN_GAP_MS) continue;
      history.push(now);
      nudgedAtRef.current.set(suggestion.sessionId, history);
      void nudge(suggestion, false);
    }
  }, [auto, nudge, suggestions, windowControllerService]);

  const count = suggestions.length;

  return (
    <>
      {open ? (
        <div
          className="fixed bottom-24 right-6 z-50 flex max-h-[70vh] w-[380px] flex-col overflow-hidden rounded-xl border border-border bg-background shadow-2xl"
          data-testid="monitor-panel"
        >
          <div className="flex items-center gap-2 border-b border-border px-3 py-2">
            <Radar className="size-4 text-warning" />
            <span className="text-ui-base font-medium">监控</span>
            <span className="text-ui-caption text-foreground-subtle">{count} 待处理</span>
            <button
              type="button"
              className={`ml-auto rounded-full px-2 py-0.5 text-ui-caption ${auto ? "bg-warning/20 text-warning" : "bg-surface-hover text-foreground-subtle"}`}
              onClick={toggleAuto}
              data-testid="monitor-auto-toggle"
            >
              {auto ? "自动督促：开" : "自动督促：关"}
            </button>
            <Button type="button" variant="ghost" size="icon-xs" onClick={() => setOpen(false)} aria-label="关闭">
              <X />
            </Button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
            {count === 0 ? (
              <p className="py-6 text-center text-ui-caption text-foreground-subtle">
                没有需要关注的会话。中断、出错且静默超过阈值时会出现在这里。
              </p>
            ) : (
              <ul className="space-y-2">
                {suggestions.map((suggestion) => (
                  <li key={suggestion.sessionId} className="rounded-lg border border-border px-2 py-1.5" data-testid="monitor-suggestion-row">
                    <p className="truncate text-ui-base text-foreground">{suggestion.title ?? suggestion.sessionId}</p>
                    <p className="mt-0.5 text-ui-caption text-foreground-subtle">{suggestion.evidence}</p>
                    <div className="mt-1.5 flex items-center gap-1">
                      <Button type="button" variant="secondary" size="xs" disabled={!onOpenSession} onClick={() => onOpenSession?.(suggestion.sessionId)}>
                        打开
                      </Button>
                      <Button type="button" variant="warning" size="xs" onClick={() => manualNudge(suggestion)}>
                        <Send data-icon="inline-start" />
                        立即催跑
                      </Button>
                      <Button type="button" variant="ghost" size="xs" className="ml-auto text-foreground-subtle" onClick={() => dismiss(suggestion)}>
                        忽略
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {log.length > 0 ? (
              <div className="mt-3 border-t border-border pt-2">
                <p className="text-ui-caption font-medium text-foreground-subtle">最近动作</p>
                <ul className="mt-1 space-y-1">
                  {log.map((entry) => (
                    <li key={`${entry.at}-${entry.text}`} className={`text-ui-caption ${entry.tone === "error" ? "text-destructive" : "text-foreground-subtle"}`}>
                      {new Date(entry.at).toLocaleTimeString()} · {entry.text}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>

          <div className="border-t border-border px-3 py-1.5 text-ui-caption text-foreground-subtle">
            自动督促只处理"中断/出错且无人等待"的会话；每会话每小时最多 {AUTO_MAX_PER_HOUR} 次。
          </div>
        </div>
      ) : null}

      <button
        type="button"
        className="fixed bottom-6 right-6 z-50 flex size-11 items-center justify-center rounded-full border border-border bg-background shadow-xl hover:bg-surface-hover"
        onClick={() => setOpen((current) => !current)}
        aria-label="监控"
        data-testid="monitor-ball"
      >
        {count > 0 ? (
          <AlertTriangle className="size-5 text-warning" />
        ) : (
          <Radar className="size-5 text-foreground-subtle" />
        )}
        {count > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 flex size-4 items-center justify-center rounded-full bg-warning text-[9px] font-semibold text-warning-foreground">
            {count > 9 ? "9+" : count}
          </span>
        ) : null}
      </button>
    </>
  );
}

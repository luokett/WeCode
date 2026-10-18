import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { AlertTriangle, GripVertical, Radar, Send, X } from "lucide-react";
import {
  ZCODE_AGENT_PROVIDER,
  generateTraceId,
  type ModelSelection,
  type ZCodeTaskMeta,
} from "@zcode/shared";
import type { MonitorPolicyConfig, MoniOverview } from "@zcode/services";
import { Button } from "@/components/ui/button.js";
import { toast } from "@/components/ui/toast.js";
import { useBaseWorkspaceServices } from "@/hooks/useWorkspaceServices.js";
import { useMonitorSuggestions } from "@/hooks/useMonitorSuggestions.js";
import { useModelSelectionView } from "@/hooks/useModelSelectionView.js";
import { useOrchestration } from "@/hooks/useOrchestration.js";
import { useSettings } from "@/hooks/useSettingService.js";
import { buildRegistryModelSelectGroups } from "@/lib/modelSelectionGroups.js";
import { buildAutoNudgePrompt, type MonitorSuggestion } from "@/lib/monitorSuggestions.js";
import {
  filterModelSelectionViewForWeCode,
  syncWeCodeGatewayModels,
} from "@/lib/wecodeZGateProvision.js";
import { decodeCustomModelValue } from "@/lib/zcodeCustomModelValue.js";
import { getTaskListRowActivity } from "@/v4/taskListRowActivity.js";

/**
 * moni —— 应用内的全局替身（悬浮球 + 对话框）。
 *
 * 能做什么：
 * - 看到**所有工作区**的会话状态（running / 等待用户 / 中断 / 出错 / 完成）；
 * - 判定"疑似中断/出错且无人等待"的会话，可手动或自动投递催跑；
 * - 有自己的模型选择（后续"moni 对话"用），可拖动、位置记忆。
 *
 * 自动督促怎么投递：`mutateTask({ kind: "send-prompt" })` → host `taskService.sendPrompt`。
 * 因为 sendPrompt 产生的是**用户消息**，运行时无法打 synthetic(monitor) 标记，所以投递文本
 * 自带 "[MONITOR NOTICE - NOT USER INPUT]" 声明——这是自动化能安全运行的前提。
 *
 * 自动督促的三道闸门：只碰中断/出错的会话；每会话每小时 ≤2 次、间隔 ≥10 分钟；总开关默认关。
 */

interface MonitorBallWindowBridge {
  pushState(state: unknown): void;
  onAction(callback: (action: {
    type?: string;
    sessionId?: string;
    workspacePath?: string;
    value?: string;
    text?: string;
    mode?: string;
    concurrency?: number;
  }) => void): () => void;
  onOrchestrationTick?: (callback: () => void) => () => void;
}
function monitorBallBridge(): MonitorBallWindowBridge | undefined {
  return (window as unknown as { monitorBall?: MonitorBallWindowBridge }).monitorBall;
}

const AUTO_KEY = "wecode.monitor.auto";
const QUIET_KEY = "wecode.monitor.quietMs";
const POS_KEY = "wecode.monitor.ballPos";
const MODEL_KEY = "wecode.monitor.model";
const MODEL_VERSION_KEY = "wecode.monitor.modelVersion";
const MODEL_VERSION = "2";
const TASK_KEY = "wecode.monitor.taskId";
const TASK_WORKSPACE_KEY = "wecode.monitor.taskWorkspace";
const TASK_IDS_KEY = "wecode.monitor.taskIds";
const AUTO_MAX_PER_HOUR = 2;
const AUTO_MIN_GAP_MS = 10 * 60_000;
const BALL_SIZE = 44;

function readDevPolicyConfig(): MonitorPolicyConfig | undefined {
  try {
    const raw = localStorage.getItem(QUIET_KEY);
    if (raw === null) return undefined;
    const quietMs = Number(raw);
    return Number.isFinite(quietMs) && quietMs >= 0 ? { quietMs } : undefined;
  } catch {
    return undefined;
  }
}

function describeAge(at: number): string {
  const diff = Date.now() - at;
  if (!Number.isFinite(diff) || diff < 0) return "刚刚";
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  return `${Math.floor(diff / 86_400_000)} 天前`;
}

function splitModelValue(value: string): { providerId: string; modelId: string } | null {
  const slash = value.indexOf("/");
  if (slash <= 0 || slash >= value.length - 1) return null;
  return { providerId: value.slice(0, slash), modelId: value.slice(slash + 1) };
}

function readStoredPosition(): { x: number; y: number } | null {
  try {
    const raw = localStorage.getItem(POS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { x?: unknown; y?: unknown };
    if (typeof parsed.x !== "number" || typeof parsed.y !== "number") return null;
    return {
      x: Math.min(Math.max(8, parsed.x), Math.max(8, window.innerWidth - BALL_SIZE - 8)),
      y: Math.min(Math.max(8, parsed.y), Math.max(8, window.innerHeight - BALL_SIZE - 8)),
    };
  } catch {
    return null;
  }
}

interface ArchivedSessionView {
  sessionId: string;
  title: string;
  updatedAt: number;
}

interface MonitorLogEntry {
  at: number;
  text: string;
  tone: "auto" | "error";}

export function MonitorBall({
  tasks,
  workspacePath,
  workspaceIdentity,
  onOpenSession,
}: {
  tasks: readonly ZCodeTaskMeta[];
  workspacePath: string;
  workspaceIdentity?: string;
  onOpenSession?: (taskId: string, targetWorkspacePath?: string) => void;
}) {
  const {
    windowControllerService,
    zcodeTaskService,
    providerSettingsService,
    zgateService,
  } = useBaseWorkspaceServices();
  const { settings: appSettings } = useSettings();
  // moni 的对话固定放在应用自有的 moni 工作区（侧栏里是独立项目）。
  // 识别默认工作区 .../.wecode/workspace/<name>，取同级 moni；识别不到就用当前工作区。
  const moniWorkspacePath = useMemo(() => {
    const candidates = [
      ...(appSettings?.lastWorkspaceSession ?? []).map((entry) => entry.workspacePath),
      workspacePath,
    ].filter((value): value is string => typeof value === "string");
    const base = candidates.find((value) =>
      /[\\/]\.wecode[\\/]workspace[\\/][^\\/]+$/i.test(value),
    );
    if (!base) return workspacePath;
    const separator = base.includes("\\") ? "\\" : "/";
    return `${base.slice(0, base.lastIndexOf(separator))}${separator}moni`;
  }, [appSettings?.lastWorkspaceSession, workspacePath]);
  const policyConfig = useMemo(readDevPolicyConfig, []);
  // moni 自己的对话不参与监控/催促，否则它会把自己当成待处理会话。
  // 旧会话可能已失效并重建，所以记录全部历史 id。
  const [monitorTaskIds, setMonitorTaskIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(TASK_IDS_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      const ids = Array.isArray(parsed)
        ? parsed.filter((value): value is string => typeof value === "string")
        : [];
      const current = localStorage.getItem(TASK_KEY);
      if (current && !ids.includes(current)) ids.push(current);
      return ids;
    } catch {
      return [];
    }
  });
  const rememberMonitorTask = useCallback((taskId: string) => {
    setMonitorTaskIds((previous) => {
      if (previous.includes(taskId)) return previous;
      const next = [...previous, taskId];
      try {
        localStorage.setItem(TASK_IDS_KEY, JSON.stringify(next));
      } catch {
        // 存不住只影响重启后的过滤，不影响对话。
      }
      return next;
    });
  }, []);

  // 胶囊面板只展示 moni 已接管的会话（host 侧上限 4）及最近动作。
  const [moniOverview, setMoniOverview] = useState<MoniOverview | null>(null);
  useEffect(() => {
    if (!windowControllerService) return;
    let cancelled = false;
    let loading = false;
    const load = async () => {
      // 首次快照初始化可能超过轮询间隔，避免请求叠加。
      if (loading) return;
      loading = true;
      try {
        const next = await windowControllerService.getMoniOverview();
        if (!cancelled) setMoniOverview(next);
      } catch {
        // host 尚未就绪时保留上一次数据，面板不清空。
      } finally {
        loading = false;
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [windowControllerService]);

  // 旧会话（已归档）：moni 有权限把它们重新取消归档并打开。
  const [archivedSessions, setArchivedSessions] = useState<ArchivedSessionView[]>([]);
  const refreshArchivedSessions = useCallback(async () => {
    if (!windowControllerService) return;
    try {
      const result = await windowControllerService.listTaskList({
        kind: "archived",
        workspaceScopes: [
          { workspacePath, ...(workspaceIdentity ? { workspaceIdentity } : {}) },
        ],
        sortBy: "updated",
        limit: 40,
      });
      setArchivedSessions(
        result.items.map((item) => ({
          sessionId: item.taskId,
          title: item.title.trim() || item.taskId,
          updatedAt: item.updatedAt,
        })),
      );
    } catch {
      // 归档列表读失败不影响主列表，旧会话入口暂时为空。
    }
  }, [windowControllerService, workspaceIdentity, workspacePath]);
  useEffect(() => {
    void refreshArchivedSessions();
  }, [refreshArchivedSessions]);
  useEffect(() => {
    const onFocus = () => void refreshArchivedSessions();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refreshArchivedSessions]);
  const facts = useMemo(
    () =>
      tasks
        .filter((task) => !monitorTaskIds.includes(task.taskId))
        .map((task) => {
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
    [monitorTaskIds, tasks],
  );
  const { suggestions, dismiss } = useMonitorSuggestions({ tasks: facts, config: policyConfig });

  // ── 全局概览（"统领全局"的可见形态）──────────────────────────────
  const overview = useMemo(() => {
    let running = 0;
    let waiting = 0;
    let failed = 0;
    let interrupted = 0;
    for (const fact of facts) {
      const phase = fact.activity?.phase ?? "";
      const pending =
        fact.pendingInteraction != null ||
        (Array.isArray(fact.activity?.pendingInteractions) &&
          fact.activity.pendingInteractions.length > 0);
      if (pending) waiting += 1;
      else if (phase === "running" || phase === "prewarming") running += 1;
      else if (phase === "error") failed += 1;
      else if (phase === "completedInterrupted") interrupted += 1;
    }
    return { total: facts.length, running, waiting, failed, interrupted };
  }, [facts]);

  // 桌面面板的会话列表：按最近更新排序，最多 40 条。
  const sessionViews = useMemo(
    () =>
      facts
        .map((fact) => {
          const pending =
            fact.pendingInteraction != null ||
            (Array.isArray(fact.activity?.pendingInteractions) &&
              fact.activity.pendingInteractions.length > 0);
          return {
            sessionId: fact.taskId,
            ...(fact.title ? { title: fact.title } : {}),
            phase: fact.activity?.phase ?? "",
            pending,
            updatedAt: fact.updatedAt,
          };
        })
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 40),
    [facts],
  );

  // ── moni 自己的模型（与普通会话同一套列表/过滤）────────────────
  const modelRead = useModelSelectionView(workspacePath, null, workspaceIdentity);
  // 和普通会话一样：按 WeCode 网关清单过滤模型，并在挂载/窗口聚焦时同步网关新增模型。
  const [gatewayTick, setGatewayTick] = useState(0);
  const runWeCodeGatewaySync = useCallback(
    (force: boolean) => {
      void syncWeCodeGatewayModels({ zgateService, providerSettingsService, force })
        .then((result) => {
          if (result.synced) setGatewayTick((value) => value + 1);
        })
        .catch(() => undefined);
    },
    [providerSettingsService, zgateService],
  );
  useEffect(() => {
    runWeCodeGatewaySync(false);
  }, [runWeCodeGatewaySync]);
  useEffect(() => {
    const onFocus = () => runWeCodeGatewaySync(false);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [runWeCodeGatewaySync]);

  const modelView = useMemo(() => {
    if (modelRead.state.status !== "ready") return null;
    void gatewayTick;
    return filterModelSelectionViewForWeCode(modelRead.state.view);
  }, [gatewayTick, modelRead.state]);

  const modelOptions = useMemo(() => {
    if (!modelView) return [];
    // 直接复用普通会话的模型分组构建器：同样的 provider/api 过滤、同样的模型集合。
    return buildRegistryModelSelectGroups(ZCODE_AGENT_PROVIDER, modelView).flatMap((group) =>
      group.items.flatMap((item) => {
        const decoded = decodeCustomModelValue(item.value);
        if (!decoded?.providerId || !decoded.modelName) return [];
        return [
          {
            value: `${decoded.providerId}/${decoded.modelName}`,
            label: `${group.label}/${item.name}`,
          },
        ];
      }),
    );
  }, [modelView]);

  // 最近一个真实会话用过的模型（已证明可用），用来兜底默认值和推理档位。
  const recentModelTask = useMemo(
    () =>
      [...tasks]
        .filter((task) => !monitorTaskIds.includes(task.taskId) && task.model !== undefined)
        .sort((a, b) => b.updatedAt - a.updatedAt)[0],
    [monitorTaskIds, tasks],
  );

  // 完整 ModelSelection = 模型 + 推理档位（协议强制要求档位）。
  const resolveSelectionForModel = useCallback(
    (providerId: string, modelId: string, preferredLevel?: string): ModelSelection | undefined => {
      if (!modelView) return undefined;
      const model = modelView.providers
        .find((provider) => provider.providerId === providerId)
        ?.models.find((candidate) => candidate.modelId === modelId);
      const levels = model?.config.optionSpecs.reasoningLevel.values ?? [];
      const level =
        preferredLevel && levels.includes(preferredLevel)
          ? preferredLevel
          : levels[levels.length - 1];
      return level ? { providerId, modelId, options: { reasoningLevel: level } } : undefined;
    },
    [modelView],
  );

  // 没选模型时：跟随最近成功会话的模型；再退到 app 首选/列表第一项。
  const defaultModelSelection = useMemo(() => {
    if (!modelView) return undefined;
    const recentParts = recentModelTask?.model ? splitModelValue(recentModelTask.model) : null;
    if (recentParts) {
      const selection = resolveSelectionForModel(
        recentParts.providerId,
        recentParts.modelId,
        recentModelTask?.thoughtLevel,
      );
      if (selection) return selection;
    }
    const preferred = modelView.preferredSelection;
    if (preferred?.options?.reasoningLevel) return preferred;
    const first = modelOptions[0];
    if (!first) return undefined;
    const parts = splitModelValue(first.value);
    return parts ? resolveSelectionForModel(parts.providerId, parts.modelId) : undefined;
  }, [modelOptions, modelView, recentModelTask, resolveSelectionForModel]);

  const [monitorModel, setMonitorModel] = useState<string>(() => {
    try {
      // 模型列表从“档位拆条”改为“和普通会话一致（一模型一条）”，
      // 旧版本存的值一次性清掉，统一回落到“跟随当前会话”。
      if (localStorage.getItem(MODEL_VERSION_KEY) !== MODEL_VERSION) {
        localStorage.setItem(MODEL_VERSION_KEY, MODEL_VERSION);
        localStorage.removeItem(MODEL_KEY);
        return "";
      }
      const stored = localStorage.getItem(MODEL_KEY) ?? "";
      const migrated = stored.includes("|") ? stored.replace("|", "/") : stored;
      return migrated.includes("$") ? migrated.slice(0, migrated.indexOf("$")) : migrated;
    } catch {
      return "";
    }
  });
  const selectedModelSelection = useMemo(() => {
    if (!monitorModel) return defaultModelSelection;
    const parts = splitModelValue(monitorModel);
    if (!parts) return defaultModelSelection;
    // 与最近成功会话同一模型时沿用它的档位，否则用该模型的最高档。
    const recentLevel =
      recentModelTask?.model === monitorModel ? recentModelTask.thoughtLevel : undefined;
    return (
      resolveSelectionForModel(parts.providerId, parts.modelId, recentLevel) ??
      defaultModelSelection
    );
  }, [defaultModelSelection, monitorModel, recentModelTask, resolveSelectionForModel]);
  const chooseMonitorModel = useCallback((value: string) => {
    setMonitorModel(value);
    try {
      localStorage.setItem(MODEL_KEY, value);
    } catch {
      // 忽略存储失败：本次会话内仍然生效
    }
  }, []);

  const [open, setOpen] = useState(false);
  const [auto, setAuto] = useState(() => {
    try {
      return localStorage.getItem(AUTO_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [log, setLog] = useState<MonitorLogEntry[]>([]);
  const nudgedAtRef = useRef(new Map<string, number[]>());

  // ── 拖动：位置持久化，拖动结束不算点击 ─────────────────────────
  const [pos, setPos] = useState(readStoredPosition);
  const dragRef = useRef<{ dx: number; dy: number; startX: number; startY: number; moved: boolean } | null>(
    null,
  );
  const onPointerDown = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    const rect = event.currentTarget.getBoundingClientRect();
    dragRef.current = {
      dx: event.clientX - rect.left,
      dy: event.clientY - rect.top,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
    };
  }, []);
  const onPointerMove = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 4) drag.moved = true;
    const x = Math.min(Math.max(8, event.clientX - drag.dx), window.innerWidth - BALL_SIZE - 8);
    const y = Math.min(Math.max(8, event.clientY - drag.dy), window.innerHeight - BALL_SIZE - 8);
    setPos({ x: Math.round(x), y: Math.round(y) });
  }, []);
  const onPointerUp = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      const drag = dragRef.current;
      dragRef.current = null;
      event.currentTarget.releasePointerCapture?.(event.pointerId);
      if (!drag) return;
      if (drag.moved) {
        setPos((current) => {
          if (current) {
            try {
              localStorage.setItem(POS_KEY, JSON.stringify(current));
            } catch {
              // 忽略
            }
          }
          return current;
        });
      } else {
        setOpen((current) => !current);
      }
    },
    [],
  );

  const toggleAuto = useCallback(() => {
    setAuto((current) => {
      const next = !current;
      try {
        localStorage.setItem(AUTO_KEY, next ? "1" : "0");
      } catch {
        // 忽略
      }
      return next;
    });
  }, []);

  const appendLog = useCallback((entry: MonitorLogEntry) => {
    setLog((current) => [entry, ...current].slice(0, 20));
  }, []);

  const orchestrationLog = useCallback(
    (text: string, tone: "auto" | "error") => {
      appendLog({ at: Date.now(), text, tone });
    },
    [appendLog],
  );

  // 编排器：需求 → 计划 → 确认 → 并行派发 → 巡检/督促/升级。
  const orchestration = useOrchestration({
    workspacePath,
    ...(workspaceIdentity ? { workspaceIdentity } : {}),
    moniWorkspacePath,
    ...(selectedModelSelection ? { modelSelection: selectedModelSelection } : {}),
    zcodeTaskService,
    ...(windowControllerService ? { windowControllerService } : {}),
    onLog: orchestrationLog,
  });

  // 打开一个已归档会话：先取消归档，再走正常的打开流程。
  const openArchivedSession = useCallback(
    async (sessionId: string): Promise<boolean> => {
      if (!windowControllerService) return false;
      const target = archivedSessions.find((item) => item.sessionId === sessionId);
      if (!target) return false;
      try {
        await windowControllerService.mutateTask({
          address: {
            workspacePath,
            ...(workspaceIdentity ? { workspaceIdentity } : {}),
            taskId: sessionId,
          },
          mutation: { kind: "archive", archived: false },
        });
      } catch (error) {
        toast(`打开旧会话失败：${String(error).slice(0, 80)}`);
        return false;
      }
      setArchivedSessions((previous) => previous.filter((item) => item.sessionId !== sessionId));
      appendLog({ at: Date.now(), text: `打开旧会话：${target.title.slice(0, 40)}`, tone: "auto" });
      onOpenSession?.(sessionId);
      return true;
    },
    [appendLog, archivedSessions, onOpenSession, windowControllerService, workspaceIdentity, workspacePath],
  );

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
            ...(suggestion.workspaceIdentity ? { workspaceIdentity: suggestion.workspaceIdentity } : {}),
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
        appendLog({ at: Date.now(), text: `催跑失败：${String(error).slice(0, 100)}`, tone: "error" });
        return false;
      }
    },
    [appendLog, windowControllerService],
  );

  const manualNudge = useCallback(
    (suggestion: MonitorSuggestion) => {
      void nudge(suggestion, true).then((ok) => {
        if (ok) toast("moni：已提醒该会话继续");
      });
    },
    [nudge],
  );

  // ── moni 专属对话 ─────────────────────────────────────────────
  // 第一次提问时建一个专属会话（标题来自首条问题），之后复用；每次把全部会话快照
  // 附在问题后面，让回答有全局上下文。会话是真普通会话，用户可在主窗口继续追问。
  const askMoni = useCallback(
    async (text: string) => {
      // 编排：/dispatch <需求> 或 “派发：<需求>” → 先拆解计划，等主人确认后再派发。
      const dispatchMatch = text.match(/^(?:\/dispatch|派发)[：:\s]*(.+)$/iu);
      if (dispatchMatch?.[1]) {
        void orchestration.requestPlan(dispatchMatch[1].trim());
        return;
      }
      // 实权指令：直接说“打开/继续/恢复 <会话名>”，moni 自己去找并打开（含已归档）。
      const openCommand = text.match(/^(?:帮我)?(打开|继续|恢复|开启)(?:一下)?[：:\s]*(.+)$/u);
      if (openCommand) {
        const keyword = openCommand[2]?.trim() ?? "";
        if (keyword.length > 0) {
          const needle = keyword.toLowerCase();
          const matches = [
            ...sessionViews
              .filter((session) =>
                (session.title ?? session.sessionId).toLowerCase().includes(needle),
              )
              .map((session) => ({
                sessionId: session.sessionId,
                title: session.title ?? session.sessionId,
                archived: false,
              })),
            ...archivedSessions
              .filter((session) => session.title.toLowerCase().includes(needle))
              .map((session) => ({
                sessionId: session.sessionId,
                title: session.title,
                archived: true,
              })),
          ];
          if (matches.length === 1) {
            const match = matches[0];
            if (match) {
              if (match.archived) await openArchivedSession(match.sessionId);
              else onOpenSession?.(match.sessionId);
              appendLog({
                at: Date.now(),
                text: `moni：已打开 ${match.title.slice(0, 30)}`,
                tone: "auto",
              });
              return;
            }
          }
          if (matches.length > 1) {
            toast(
              `匹配到 ${matches.length} 个会话，请说得更具体：${matches
                .slice(0, 3)
                .map((match) => match.title.slice(0, 18))
                .join("、")}`,
            );
            return;
          }
        }
      }
      const modelSelection = selectedModelSelection;
      const snapshot =
        sessionViews.length > 0
          ? sessionViews
              .slice(0, 40)
              .map((session) => {
                const phase = session.pending
                  ? "等用户回复"
                  : session.phase === "running" || session.phase === "prewarming"
                    ? "运行中"
                    : session.phase === "error"
                      ? "出错"
                      : session.phase === "completedInterrupted"
                        ? "已中断"
                        : "空闲";
                return `- ${session.title ?? session.sessionId}：${phase}，最近更新 ${describeAge(session.updatedAt)}`;
              })
              .join("\n")
          : "- （当前没有会话）";
      const content = [
        text,
        "",
        "——",
        "你是moni，第三级编排器，可以直接指挥普通会话来完成任务。",
        "当前会话快照（仅作参考；实时状态以工具结果为准）：",
        snapshot,
        "",
        "可用工具：moni_session_list / moni_session_adopt / moni_session_release / moni_session_ask / moni_session_send / moni_session_status / moni_session_reply / moni_session_nudge。",
        "需要操作或与普通会话对话时，必须先调用工具，不要声称没有权限，也不要只凭快照回答。",
        "接管已有会话：先 session_list 找到它，再 session_adopt（最多同时接管 4 个，超出先用 session_release 释放）；发任务/追问用 session_ask；长任务用 session_send，之后用 session_status / session_reply 查看。",
        "你的接管情况、当前正在对话的会话和最近动作会显示在胶囊面板。",
        "不要修改文件；不要替主人批准权限；删除、改权限、跨项目改动、连续失败等重大决策先停下来问主人。",
      ].join("\n");

      const createSession = async (): Promise<{
        taskId: string;
        traceId: ReturnType<typeof generateTraceId>;
        workspacePath: string;
      }> => {
        const payload = {
          ...(modelSelection ? { modelSelection } : {}),
          // 无界面建会话：空 session 在首条输入 admission 内再持久化，避免留下空任务。
          deferPersistenceUntilFirstPrompt: true,
        };
        // moni 的对话固定落到独立项目（本地工作区，不带别的工作区 identity）；
        // 目录/工作区尚未就绪时回落到当前工作区。
        let createdAt = moniWorkspacePath;
        let created;
        try {
          created = await zcodeTaskService.createTask({
            workspacePath: moniWorkspacePath,
            ...payload,
          });
        } catch (error) {
          if (moniWorkspacePath === workspacePath) throw error;
          createdAt = workspacePath;
          created = await zcodeTaskService.createTask({
            workspacePath,
            ...(workspaceIdentity ? { workspaceIdentity } : {}),
            ...payload,
          });
        }
        try {
          localStorage.setItem(TASK_KEY, created.taskId);
          localStorage.setItem(TASK_WORKSPACE_KEY, createdAt);
        } catch {
          // 存不住最多下次重建。
        }
        rememberMonitorTask(created.taskId);
        return { taskId: created.taskId, traceId: created.traceId, workspacePath: createdAt };
      };

      const send = async (
        taskId: string,
        traceId: ReturnType<typeof generateTraceId>,
      ): Promise<void> => {
        await zcodeTaskService.sendPrompt({
          taskId,
          traceId,
          clientId: "monitor",
          clientLabel: "monitor (chat)",
          ...(modelSelection ? { modelSelection } : {}),
          content,
        });
      };

      try {
        let taskId = "";
        let openedWorkspacePath = moniWorkspacePath;
        try {
          taskId = localStorage.getItem(TASK_KEY) ?? "";
          openedWorkspacePath = localStorage.getItem(TASK_WORKSPACE_KEY) ?? moniWorkspacePath;
        } catch {
          taskId = "";
        }
        // 重命名前的 xiaow 任务没有 moni 工具：清掉绑定，按 moni 工作区重建。
        if (openedWorkspacePath.split("\\").join("/").toLowerCase().endsWith("/xiaow")) {
          try {
            localStorage.removeItem(TASK_KEY);
            localStorage.removeItem(TASK_WORKSPACE_KEY);
          } catch {
            // ignore
          }
          taskId = "";
          openedWorkspacePath = moniWorkspacePath;
        }
        let traceId: ReturnType<typeof generateTraceId> | undefined;
        if (taskId.length === 0) {
          const created = await createSession();
          taskId = created.taskId;
          traceId = created.traceId;
          openedWorkspacePath = created.workspacePath;
        }
        try {
          await send(taskId, traceId ?? generateTraceId(taskId));
        } catch (error) {
          // 旧会话可能已被回收（sessionNotFound）：重建一次再发，避免moni 永久卡死。
          if (!/sessionNotFound/i.test(String(error))) throw error;
          try {
            localStorage.removeItem(TASK_KEY);
          } catch {
            // ignore
          }
          const created = await createSession();
          taskId = created.taskId;
          openedWorkspacePath = created.workspacePath;
          await send(taskId, created.traceId);
        }
        appendLog({ at: Date.now(), text: `moni 对话：${text.slice(0, 40)}`, tone: "auto" });
        onOpenSession?.(taskId, openedWorkspacePath);
      } catch (error) {
        toast(`moni 暂时无法回答：${String(error).slice(0, 100)}`);
        appendLog({ at: Date.now(), text: `moni 对话失败：${String(error).slice(0, 80)}`, tone: "error" });
      }
    },
    [
      appendLog,
      archivedSessions,
      onOpenSession,
      openArchivedSession,
      orchestration.requestPlan,
      rememberMonitorTask,
      selectedModelSelection,
      sessionViews,
      workspaceIdentity,
      workspacePath,
      moniWorkspacePath,
      zcodeTaskService,
    ],
  );

  // 主进程每 10s 唤醒一次巡检，避免主窗口最小化后渲染层定时器被节流。
  useEffect(() => {
    const bridge = monitorBallBridge();
    return bridge?.onOrchestrationTick?.(() => {
      void orchestration.tickNow();
    });
  }, [orchestration.tickNow]);

  // 桌面悬浮球（独立置顶窗口）：推送状态过去，并接收它转发回来的动作。
  // 存在桌面窗口时，应用内的球不再显示（避免出现两个moni）。
  const desktopBall = monitorBallBridge();
  useEffect(() => {
    desktopBall?.pushState({
      suggestions: suggestions.map((suggestion) => ({
        sessionId: suggestion.sessionId,
        ...(suggestion.title ? { title: suggestion.title } : {}),
        evidence: suggestion.evidence,
        nudgeText: suggestion.nudgeText,
      })),
      sessions: sessionViews,
      archived: archivedSessions,
      moni: moniOverview,
      plan: orchestration.plan,
      planning: orchestration.planning,
      dispatchWarnings: orchestration.warnings,
      orchestration: orchestration.state,
      overview,
      auto,
      models: modelOptions,
      model: monitorModel,
      theme: document.documentElement.classList.contains("dark") ? "dark" : "light",
      log,
    });
  }, [
    archivedSessions,
    auto,
    desktopBall,
    log,
    modelOptions,
    moniOverview,
    monitorModel,
    orchestration.plan,
    orchestration.planning,
    orchestration.state,
    orchestration.warnings,
    overview,
    sessionViews,
    suggestions,
  ]);
  useEffect(() => {
    if (!desktopBall) return;
    return desktopBall.onAction((action) => {
      if (action.type === "toggle-auto") {
        toggleAuto();
        return;
      }
      if (action.type === "set-model" && typeof action.value === "string") {
        chooseMonitorModel(action.value);
        return;
      }
      if (action.type === "nudge-all") {
        void (async () => {
          let ok = 0;
          for (const suggestion of suggestions) {
            if (await nudge(suggestion, true)) ok += 1;
          }
          if (ok > 0) toast(`moni：已提醒 ${ok} 个会话`);
        })();
        return;
      }
      if (action.type === "ask" && typeof action.text === "string" && action.text.trim().length > 0) {
        void askMoni(action.text.trim());
        return;
      }
      if (action.type === "open-session" && typeof action.sessionId === "string") {
        onOpenSession?.(action.sessionId, action.workspacePath);
        return;
      }
      if (action.type === "dispatch-confirm") {
        void orchestration.confirmDispatch({
          mode: action.mode === "auto" ? "auto" : "build",
          concurrency: typeof action.concurrency === "number" ? action.concurrency : 4,
        });
        return;
      }
      if (action.type === "dispatch-cancel") {
        orchestration.cancelPlan();
        return;
      }
      if (action.type === "orchestration-cancel") {
        orchestration.cancelOrchestration();
        return;
      }
      if (action.type === "open-archived" && typeof action.sessionId === "string") {
        void openArchivedSession(action.sessionId);
        return;
      }
      const target = suggestions.find((suggestion) => suggestion.sessionId === action.sessionId);
      if (!target) return;
      if (action.type === "nudge") manualNudge(target);
      else if (action.type === "dismiss") dismiss(target);
      else if (action.type === "open") onOpenSession?.(target.sessionId);
    });
  }, [
    askMoni,
    chooseMonitorModel,
    desktopBall,
    dismiss,
    manualNudge,
    nudge,
    onOpenSession,
    openArchivedSession,
    orchestration.cancelOrchestration,
    orchestration.cancelPlan,
    orchestration.confirmDispatch,
    suggestions,
    toggleAuto,
  ]);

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
  if (desktopBall) return null;
  const anchoredByDrag = pos !== null;
  // 面板永远贴着球：默认向左上展开；贴边时自动翻转（左/右、上/下）
  // 默认停在窗口顶部居中（"桌面最上方"），面板向下展开；拖动后按屏幕边缘自动翻转
  const panelRightAligned = !anchoredByDrag || pos.x + BALL_SIZE > 400;
  const panelOpensUp = anchoredByDrag && pos.y > 460;
  const panelSideStyle: React.CSSProperties = {
    width: 400,
    ...(panelRightAligned ? { right: 0 } : { left: 0 }),
    ...(panelOpensUp ? { bottom: BALL_SIZE + 10 } : { top: BALL_SIZE + 10 }),
  };

  return (
    <div
      className={anchoredByDrag ? "" : "fixed left-1/2 top-3 z-50 -translate-x-1/2"}
      style={anchoredByDrag ? { position: "fixed", left: pos.x, top: pos.y, zIndex: 50 } : undefined}
    >
      {open ? (
        <div
          className="absolute z-50 flex max-h-[min(70vh,560px)] flex-col overflow-hidden rounded-2xl border border-border/80 bg-background/98 shadow-[0_18px_50px_-12px_rgba(0,0,0,0.45)] backdrop-blur"
          style={panelSideStyle}
          data-testid="monitor-panel"
        >
          <div className="flex items-center gap-2.5 border-b border-border/70 px-3.5 py-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-warning/15 text-ui-base font-semibold text-warning">
              moni
            </span>
            <div className="min-w-0">
              <p className="text-ui-base font-semibold leading-tight">全局监控</p>
              <p className="mt-0.5 truncate text-ui-caption text-foreground-subtle">
                会话 {overview.total} · 运行 {overview.running} · 等用户 {overview.waiting} · 中断 {overview.interrupted} · 出错 {overview.failed}
              </p>
            </div>
            <button
              type="button"
              className={`ml-auto shrink-0 rounded-full px-2 py-0.5 text-ui-caption ${auto ? "bg-warning/20 text-warning" : "bg-surface-hover text-foreground-subtle"}`}
              onClick={toggleAuto}
              data-testid="monitor-auto-toggle"
            >
              {auto ? "自动督促：开" : "自动督促：关"}
            </button>
            <Button type="button" variant="ghost" size="icon-xs" onClick={() => setOpen(false)} aria-label="关闭">
              <X />
            </Button>
          </div>

          <div className="flex items-center gap-2 border-b border-border px-3 py-1.5">
            <span className="shrink-0 text-ui-caption text-foreground-subtle">moni 的模型</span>
            <select
              className="min-w-0 flex-1 truncate rounded border border-border bg-background px-1.5 py-0.5 text-ui-caption"
              value={monitorModel}
              onChange={(event) => chooseMonitorModel(event.target.value)}
              data-testid="monitor-model-select"
            >
              <option value="">跟随当前会话</option>
              {modelOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
            {count === 0 ? (
              <p className="py-6 text-center text-ui-caption text-foreground-subtle">
                moni 正在看着全部会话。中断、出错且无人等待的会话会出现在这里。
              </p>
            ) : (
              <ul className="space-y-2">
                {suggestions.map((suggestion) => (
                  <li
                    key={suggestion.sessionId}
                    className="rounded-lg border border-border px-2 py-1.5"
                    data-testid="monitor-suggestion-row"
                  >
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
                <p className="text-ui-caption font-medium text-foreground-subtle">moni 最近动作</p>
                <ul className="mt-1 space-y-1">
                  {log.map((entry) => (
                    <li
                      key={`${entry.at}-${entry.text}`}
                      className={`text-ui-caption ${entry.tone === "error" ? "text-destructive" : "text-foreground-subtle"}`}
                    >
                      {new Date(entry.at).toLocaleTimeString()} · {entry.text}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>

          <div className="border-t border-border/70 px-3.5 py-1.5 text-ui-caption text-foreground-subtle">
            只碰"中断/出错且无人等待"的会话 · 每会话每小时 ≤{AUTO_MAX_PER_HOUR} 次 · 拖动小球可移位
          </div>
        </div>
      ) : null}

      <button
        type="button"
        className="relative flex size-11 items-center justify-center rounded-full border border-border bg-background shadow-xl hover:bg-surface-hover"
        style={{ width: BALL_SIZE, height: BALL_SIZE }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        aria-label="moni（拖动可移动位置，点击打开监控）"
        data-testid="monitor-ball"
      >
        {count > 0 ? (
          <AlertTriangle className="size-5 text-warning" />
        ) : (
          <span className="flex flex-col items-center gap-0.5">
            <Radar className="size-4 text-foreground-subtle" />
            <span className="text-[8px] font-semibold leading-none text-foreground-subtle">moni</span>
          </span>
        )}
        <GripVertical className="absolute -bottom-0.5 right-0.5 size-2.5 text-foreground-subtle/40" aria-hidden />
        {count > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 flex size-4 items-center justify-center rounded-full bg-warning text-[9px] font-semibold text-warning-foreground">
            {count > 9 ? "9+" : count}
          </span>
        ) : null}
      </button>
    </div>
  );
}

/**
 * moni 的编排器（P1）：需求 → 结构化计划 → 主人确认 → 同工作区并行派发 → 巡检/督促/升级。
 *
 * 设计边界（与主人确认过）：
 * - 模块跑在同一个工作区，靠“文件不重叠”约束并行；计划卡片会提示重叠。
 * - 权限模式由主人显式选择：build（遇到权限停下等人）或 auto（无人值守）。
 * - 并发上限 4。
 * - 完成判定看模块会话最后一条回复里的 [[MODULE_DONE]] / [[MODULE_BLOCKED]] 标记，
 *   不额外调用模型；未达标/中断按次数督促，超过次数转为“需要主人决定”。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  generateTraceId,
  type ModelSelection,
  type ZCodeTaskMeta,
} from "@zcode/shared";
import type { IWindowControllerService, IZCodeTaskService } from "@zcode/services";

const STORAGE_KEY = "wecode.monitor.orchestration.v1";
const MAX_MODULES = 8;
const MAX_ATTEMPTS = 3;
const MAX_CONCURRENCY = 4;
const CHECK_INTERVAL_MS = 10_000;
const NUDGE_GAP_MS = 60_000;
const PLAN_TIMEOUT_MS = 120_000;

export interface DispatchModuleSpec {
  id: string;
  title: string;
  goal: string;
  scope: string;
  files: string[];
  acceptance: string[];
  dependsOn: string[];
}

export interface DispatchPlan {
  goal: string;
  concurrency: number;
  modules: DispatchModuleSpec[];
}

export type OrchestrationModuleStatus = "queued" | "running" | "review" | "done" | "blocked";

export interface OrchestrationModuleState extends DispatchModuleSpec {
  sessionId?: string;
  status: OrchestrationModuleStatus;
  attempts: number;
  lastActionAt: number;
  lastReport?: string;
}

export interface OrchestrationState {
  goal: string;
  workspacePath: string;
  workspaceIdentity?: string;
  mode: "build" | "auto";
  concurrency: number;
  createdAt: number;
  modules: OrchestrationModuleState[];
}

export interface OrchestrationController {
  plan: DispatchPlan | null;
  planning: boolean;
  warnings: string[];
  state: OrchestrationState | null;
  requestPlan: (requirement: string) => Promise<void>;
  confirmDispatch: (options: { mode: "build" | "auto"; concurrency: number }) => Promise<void>;
  cancelPlan: () => void;
  cancelOrchestration: () => void;
  /** 主进程定时唤醒：渲染层被节流时仍能巡检。 */
  tickNow: () => Promise<void>;
}

export function useOrchestration(params: {
  workspacePath: string;
  workspaceIdentity?: string;
  moniWorkspacePath: string;
  modelSelection?: ModelSelection;
  zcodeTaskService: IZCodeTaskService;
  windowControllerService?: IWindowControllerService;
  onLog: (text: string, tone: "auto" | "error") => void;
}): OrchestrationController {
  const {
    workspacePath,
    workspaceIdentity,
    moniWorkspacePath,
    modelSelection,
    zcodeTaskService,
    windowControllerService,
    onLog,
  } = params;

  const [plan, setPlan] = useState<DispatchPlan | null>(null);
  const [planning, setPlanning] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [state, setState] = useState<OrchestrationState | null>(() => readStoredState());

  const stateRef = useRef<OrchestrationState | null>(state);
  const checkingRef = useRef(false);

  const persist = useCallback((next: OrchestrationState | null) => {
    stateRef.current = next;
    setState(next);
    try {
      if (next) localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // 存储失败只影响重启恢复。
    }
  }, []);

  const createMoniTask = useCallback(async (): Promise<{ taskId: string; workspacePath: string }> => {
    const created = await zcodeTaskService.createTask({
      workspacePath: moniWorkspacePath,
      ...(modelSelection ? { modelSelection } : {}),
      // 同 MonitorBall：走 V4 createSession，让 orchestrator MCP 随会话创建一起持久化。
      v4Create: true,
    });
    try {
      localStorage.setItem("wecode.monitor.taskId", created.taskId);
      localStorage.setItem("wecode.monitor.taskWorkspace", moniWorkspacePath);
    } catch {
      // ignore
    }
    return { taskId: created.taskId, workspacePath: moniWorkspacePath };
  }, [modelSelection, moniWorkspacePath, zcodeTaskService]);

  const ensureMoniTask = useCallback(async (): Promise<{ taskId: string; workspacePath: string }> => {
    try {
      const taskId = localStorage.getItem("wecode.monitor.taskId") ?? "";
      const savedPath = localStorage.getItem("wecode.monitor.taskWorkspace") ?? "";
      if (savedPath.split("\\").join("/").toLowerCase().endsWith("/xiaow")) {
        localStorage.removeItem("wecode.monitor.taskId");
        localStorage.removeItem("wecode.monitor.taskWorkspace");
      } else if (taskId.length > 0) {
        return { taskId, workspacePath: savedPath || moniWorkspacePath };
      }
    } catch {
      // fall through to create
    }
    return createMoniTask();
  }, [createMoniTask, moniWorkspacePath]);

  const requestPlan = useCallback(
    async (requirement: string) => {
      const text = requirement.trim();
      if (text.length === 0 || planning) return;
      setPlanning(true);
      setPlan(null);
      setWarnings([]);
      try {
        let task = await ensureMoniTask();
        let sentAt = Date.now();
        const sendPlan = (targetTaskId: string) =>
          zcodeTaskService.sendPrompt({
            taskId: targetTaskId,
            traceId: generateTraceId(targetTaskId),
            clientId: "monitor",
            clientLabel: "monitor (orchestrator)",
            // 只约束 moni 自己的规划会话；下面派给模块的普通会话仍可用子智能体干活。
            toolDenylist: ["Agent"],
            content: buildPlanRequest(text),
          });
        try {
          await sendPlan(task.taskId);
        } catch (error) {
          // moni 的旧会话可能已被回收：重建一次再发。
          if (!/sessionNotFound/i.test(String(error))) throw error;
          try {
            localStorage.removeItem("wecode.monitor.taskId");
            localStorage.removeItem("wecode.monitor.taskWorkspace");
          } catch {
            // ignore
          }
          task = await createMoniTask();
          sentAt = Date.now();
          await sendPlan(task.taskId);
        }
        const nextPlan = await waitForPlan({
          taskId: task.taskId,
          workspacePath: task.workspacePath,
          sentAt,
          zcodeTaskService,
        });
        setPlan(nextPlan);
        setWarnings(findOverlaps(nextPlan.modules));
        onLog(`计划已生成：${nextPlan.modules.length} 个模块`, "auto");
      } catch (error) {
        onLog(`拆解失败：${String(error).slice(0, 120)}`, "error");
      } finally {
        setPlanning(false);
      }
    },
    [createMoniTask, ensureMoniTask, onLog, planning, zcodeTaskService],
  );

  const startQueued = useCallback(
    async (current: OrchestrationState): Promise<OrchestrationState> => {
      const next: OrchestrationState = {
        ...current,
        modules: current.modules.map((module) => ({ ...module })),
      };
      let running = next.modules.filter((module) => module.status === "running").length;
      for (const module of next.modules) {
        if (running >= next.concurrency) break;
        if (module.status !== "queued") continue;
        const dependencies = module.dependsOn
          .map((id) => next.modules.find((candidate) => candidate.id === id))
          .filter((candidate): candidate is OrchestrationModuleState => candidate !== undefined);
        if (dependencies.some((dependency) => dependency.status === "blocked")) {
          module.status = "blocked";
          module.lastReport = "依赖模块失败";
          onLog(`模块「${module.title}」因依赖失败被阻塞`, "error");
          continue;
        }
        if (dependencies.some((dependency) => dependency.status !== "done")) continue;
        try {
          const created = await zcodeTaskService.createTask({
            workspacePath: next.workspacePath,
            ...(next.workspaceIdentity ? { workspaceIdentity: next.workspaceIdentity } : {}),
            ...(modelSelection ? { modelSelection } : {}),
            mode: next.mode,
            deferPersistenceUntilFirstPrompt: true,
          });
          await zcodeTaskService.sendPrompt({
            taskId: created.taskId,
            traceId: created.traceId,
            clientId: "monitor",
            clientLabel: "monitor (orchestrator)",
            content: buildModulePrompt(next, module),
          });
          module.sessionId = created.taskId;
          module.status = "running";
          module.attempts = 0;
          module.lastActionAt = Date.now();
          running += 1;
          onLog(`已派发模块：${module.title}`, "auto");
        } catch (error) {
          module.status = "blocked";
          module.lastReport = `派发失败：${String(error).slice(0, 80)}`;
          onLog(`模块「${module.title}」派发失败`, "error");
        }
      }
      return next;
    },
    [modelSelection, onLog, zcodeTaskService],
  );

  const confirmDispatch = useCallback(
    async (options: { mode: "build" | "auto"; concurrency: number }) => {
      if (!plan) return;
      const concurrency = Math.min(Math.max(1, options.concurrency), MAX_CONCURRENCY);
      const initial: OrchestrationState = {
        goal: plan.goal,
        workspacePath,
        ...(workspaceIdentity ? { workspaceIdentity } : {}),
        mode: options.mode,
        concurrency,
        createdAt: Date.now(),
        modules: plan.modules.map((module) => ({
          ...module,
          status: "queued",
          attempts: 0,
          lastActionAt: 0,
        })),
      };
      setPlan(null);
      setWarnings([]);
      // 先把“排队中”落下去，面板立即可见；再逐个建会话派发。
      persist(initial);
      const next = await startQueued(initial);
      persist(next);
    },
    [persist, plan, startQueued, workspaceIdentity, workspacePath],
  );

  const cancelPlan = useCallback(() => {
    setPlan(null);
    setWarnings([]);
  }, []);

  const cancelOrchestration = useCallback(() => {
    const current = stateRef.current;
    if (current) {
      onLog(`已取消编排：${current.goal.slice(0, 40)}`, "error");
    }
    persist(null);
  }, [onLog, persist]);

  const nudgeModule = useCallback(
    async (module: OrchestrationModuleState, reason: string) => {
      if (!module.sessionId) return;
      const current = stateRef.current;
      if (!current || !windowControllerService) return;
      try {
        await windowControllerService.mutateTask({
          address: {
            workspacePath: current.workspacePath,
            ...(current.workspaceIdentity ? { workspaceIdentity: current.workspaceIdentity } : {}),
            taskId: module.sessionId,
          },
          mutation: {
            kind: "send-prompt",
            content: buildOrchestratorNudge(module, reason),
            clientLabel: "monitor (orchestrator)",
          },
        });
        module.attempts += 1;
        module.lastActionAt = Date.now();
        module.status = "running";
        onLog(`督促模块：${module.title}（第 ${module.attempts} 次）`, "auto");
      } catch (error) {
        module.status = "blocked";
        module.lastReport = `督促失败：${String(error).slice(0, 80)}`;
        onLog(`模块「${module.title}」督促失败`, "error");
      }
    },
    [onLog, windowControllerService],
  );

  // ── 巡检：启动排队模块、检查完成/失败、按需督促 ─────────────────
  const getModuleSnapshot = useCallback(
    async (taskId: string, targetWorkspacePath: string, targetWorkspaceIdentity?: string) => {
      const read = () =>
        zcodeTaskService.getTaskSnapshot({
          taskId,
          workspacePath: targetWorkspacePath,
          ...(targetWorkspaceIdentity ? { workspaceIdentity: targetWorkspaceIdentity } : {}),
          messageLimit: 20,
          byteBudget: 120_000,
        });
      try {
        return await read();
      } catch {
        // 应用重启后 workspace agent 可能是停的：先恢复会话，再读快照。
        try {
          await zcodeTaskService.resumeTask({
            taskId,
            workspacePath: targetWorkspacePath,
            ...(targetWorkspaceIdentity ? { workspaceIdentity: targetWorkspaceIdentity } : {}),
          });
          return await read();
        } catch {
          return null;
        }
      }
    },
    [zcodeTaskService],
  );

  const tick = useCallback(async () => {
    if (checkingRef.current) return;
    const current = stateRef.current;
    if (!current) return;
    const now = Date.now();

    // 1. 先启动能启动的排队模块
    let next = await startQueued(current);
    if (next !== current) persist(next);

    // 2. 检查运行中的模块
    let changed = false;
    for (const module of next.modules) {
      if ((module.status !== "running" && module.status !== "review") || !module.sessionId) continue;
      const snapshot = await getModuleSnapshot(
        module.sessionId,
        next.workspacePath,
        next.workspaceIdentity,
      );
      if (!snapshot) continue;
      const pending =
        (snapshot.runtime?.pendingPermissions?.length ?? 0) > 0 ||
        (snapshot.runtime?.pendingElicitations?.length ?? 0) > 0;
      const status = snapshot.meta.status;

      if (pending) {
        const wasReview = module.lastReport === "会话在等待主人确认";
        module.status = "review";
        module.lastReport = "会话在等待主人确认";
        if (!wasReview) {
          changed = true;
          onLog(`模块「${module.title}」在等主人确认`, "error");
        }
        continue;
      }

      if (module.status === "review") {
        // 主人处理完确认后，会话重新跑起来了。
        module.status = "running";
        module.lastReport = undefined;
        changed = true;
      }

      // 应用重启/会话被回收后，任务可能残留 running 但没有活跃 turn：
      // 超过 2 分钟没有任何更新就按中断处理，督促一次让它继续。
      const staleRunning =
        status === "running" &&
        snapshot.runtime?.activeTurnKind === undefined &&
        now - snapshot.meta.updatedAt > 120_000;
      if (staleRunning) {
        if (now - module.lastActionAt < NUDGE_GAP_MS) continue;
        if (module.attempts >= MAX_ATTEMPTS) {
          module.status = "blocked";
          module.lastReport = "长时间无活动，需要主人决定";
          changed = true;
          onLog(`模块「${module.title}」长时间无活动，已升级`, "error");
        } else {
          await nudgeModule(module, "上一轮因应用重启或长时间无活动而中断，请检查当前状态后继续。");
          changed = true;
        }
        continue;
      }

      // error / null / 其他终态：上一轮异常或被回收，按中断处理。
      if (status !== "running" && status !== "completed") {
        if (now - module.lastActionAt < NUDGE_GAP_MS) continue;
        if (module.attempts >= MAX_ATTEMPTS) {
          module.status = "blocked";
          module.lastReport = "多次失败，需要主人决定";
          changed = true;
          onLog(`模块「${module.title}」多次失败，已升级`, "error");
        } else {
          await nudgeModule(module, "上一轮中断或报错，请检查错误并从失败处继续。");
          changed = true;
        }
        continue;
      }

      if (status === "completed") {
        const report =
          snapshot.messages
            .slice()
            .reverse()
            .find((message) => message.role === "assistant" && message.content.trim().length > 0)
            ?.content ?? "";
        if (report.includes("[[MODULE_BLOCKED]]")) {
          module.status = "blocked";
          module.lastReport = extractMarkerText(report, "[[MODULE_BLOCKED]]") || "模块报告阻塞";
          changed = true;
          onLog(`模块「${module.title}」报告阻塞`, "error");
          continue;
        }
        if (report.includes("[[MODULE_DONE]]")) {
          module.status = "done";
          module.lastReport = extractMarkerText(report, "[[MODULE_DONE]]") || "已完成";
          changed = true;
          onLog(`模块「${module.title}」已完成`, "auto");
          continue;
        }
        // 完成了但没按协议报告：给一次/多次提醒，超过次数转人工。
        if (now - module.lastActionAt < NUDGE_GAP_MS) continue;
        if (module.attempts >= MAX_ATTEMPTS) {
          module.status = "blocked";
          module.lastReport = "未按完成协议报告，需要主人确认";
          changed = true;
          onLog(`模块「${module.title}」未报告完成状态`, "error");
        } else {
          await nudgeModule(
            module,
            "你没有按约定输出完成标记。请核对验收标准，完成后最后一行输出 [[MODULE_DONE]] 摘要；若被阻塞输出 [[MODULE_BLOCKED]] 原因。",
          );
          changed = true;
        }
      }
    }

    if (changed) {
      next = {
        ...next,
        modules: next.modules.map((module) => ({ ...module })),
      };
      persist(next);
      // 完成/阻塞可能释放并发名额
      const pumped = await startQueued(next);
      if (pumped !== next) persist(pumped);
    }
  }, [getModuleSnapshot, nudgeModule, onLog, persist, startQueued]);

  const tickRef = useRef(tick);
  tickRef.current = tick;
  useEffect(() => {
    if (!state) return;
    const timer = setInterval(() => {
      void (async () => {
        if (checkingRef.current) return;
        checkingRef.current = true;
        try {
          await tickRef.current();
        } finally {
          checkingRef.current = false;
        }
      })();
    }, CHECK_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [state !== null]);

  return {
    plan,
    planning,
    warnings,
    state,
    requestPlan,
    confirmDispatch,
    cancelPlan,
    cancelOrchestration,
    tickNow: tick,
  };
}

// ── 计划请求/解析 ────────────────────────────────────────────────

function buildPlanRequest(requirement: string): string {
  return [
    "你是编排者moni。请把下面的需求拆成可以在同一个工作区并行执行的模块。",
    "只输出一个 JSON 对象，不要解释，不要 Markdown 代码块。格式：",
    '{"goal":"总目标","concurrency":4,"modules":[{"id":"m1","title":"模块名","goal":"模块目标","scope":"范围说明","files":["相对路径"],"acceptance":["可验证的验收标准"],"dependsOn":[]}]}',
    "规则：",
    `- 最多 ${MAX_MODULES} 个模块；concurrency 为 1-${MAX_CONCURRENCY}。`,
    "- 模块之间文件尽量不重叠；无法避免时写进 scope 提醒。",
    "- 只有确实需要前置产物的模块才填 dependsOn（填模块 id）。",
    "- acceptance 要能验证（命令、测试或明确的可检查结果）。",
    "需求：",
    requirement,
  ].join("\n");
}

async function waitForPlan(params: {
  taskId: string;
  workspacePath: string;
  sentAt: number;
  zcodeTaskService: IZCodeTaskService;
}): Promise<DispatchPlan> {
  const deadline = Date.now() + PLAN_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await sleep(2000);
    const snapshot = await params.zcodeTaskService.getTaskSnapshot({
      taskId: params.taskId,
      workspacePath: params.workspacePath,
      messageLimit: 20,
      byteBudget: 160_000,
    });
    if (!snapshot) continue;
    const assistant = [...snapshot.messages]
      .reverse()
      .find((message) => message.role === "assistant" && message.timestamp >= params.sentAt - 5000);
    if (!assistant) continue;
    if (assistant.checkpointState !== undefined) continue;
    const parsed = parsePlan(assistant.content);
    if (parsed) return parsed;
    // 流式过程中可能先看到中间回复；只在整轮结束后仍解析失败才报错。
    if (snapshot.meta.status !== "running") {
      throw new Error("计划格式无法解析，请重试");
    }
  }
  throw new Error("等待moni 拆解超时");
}

function parsePlan(content: string): DispatchPlan | null {
  const json = extractJson(content);
  if (!json) return null;
  const raw = json as Record<string, unknown>;
  const goal = typeof raw.goal === "string" ? raw.goal.trim() : "";
  if (goal.length === 0) return null;
  const rawModules = Array.isArray(raw.modules) ? raw.modules : [];
  const modules: DispatchModuleSpec[] = [];
  for (const entry of rawModules.slice(0, MAX_MODULES)) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const title = typeof item.title === "string" ? item.title.trim() : "";
    if (title.length === 0) continue;
    modules.push({
      id:
        typeof item.id === "string" && item.id.trim().length > 0
          ? item.id.trim()
          : `m${modules.length + 1}`,
      title,
      goal: typeof item.goal === "string" ? item.goal.trim() : title,
      scope: typeof item.scope === "string" ? item.scope.trim() : "",
      files: stringArray(item.files),
      acceptance: stringArray(item.acceptance),
      dependsOn: stringArray(item.dependsOn),
    });
  }
  if (modules.length === 0) return null;
  const ids = new Set(modules.map((module) => module.id));
  for (const module of modules) {
    module.dependsOn = module.dependsOn.filter((id) => ids.has(id) && id !== module.id);
  }
  const concurrency =
    typeof raw.concurrency === "number" && Number.isFinite(raw.concurrency)
      ? Math.min(Math.max(1, Math.round(raw.concurrency)), MAX_CONCURRENCY)
      : MAX_CONCURRENCY;
  return { goal, concurrency, modules };
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    .map((entry) => entry.trim());
}

function extractJson(content: string): unknown | null {
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = fenced?.[1] ?? content;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "").toLowerCase();
}

function findOverlaps(modules: readonly DispatchModuleSpec[]): string[] {
  const warnings: string[] = [];
  for (let i = 0; i < modules.length; i += 1) {
    for (let j = i + 1; j < modules.length; j += 1) {
      const left = modules[i];
      const right = modules[j];
      if (!left || !right) continue;
      for (const a of left.files) {
        for (const b of right.files) {
          const na = normalizePath(a);
          const nb = normalizePath(b);
          if (na === nb || na.startsWith(`${nb}/`) || nb.startsWith(`${na}/`)) {
            warnings.push(`「${left.title}」与「${right.title}」都声明了 ${a} / ${b}`);
          }
        }
      }
    }
  }
  return [...new Set(warnings)].slice(0, 8);
}

// ── 提示词 ──────────────────────────────────────────────────────

function buildModulePrompt(state: OrchestrationState, module: DispatchModuleSpec): string {
  return [
    `moni：你是 moni 派发的模块负责人：${module.title}。`,
    `总目标：${state.goal}`,
    `模块目标：${module.goal}`,
    module.scope ? `范围：${module.scope}` : "",
    module.files.length > 0
      ? `只允许改动这些文件/目录（模块间文件不重叠约定）：${module.files.join("、")}`
      : "本模块未声明文件范围：不要改动其他模块可能使用的文件。",
    module.acceptance.length > 0
      ? `验收标准：\n${module.acceptance.map((item) => `- ${item}`).join("\n")}`
      : "",
    "完成后自行运行相关测试/构建，并在最后一行输出：",
    "[[MODULE_DONE]] 一句话摘要；改动文件；验证命令与结果",
    "如果被阻塞，最后一行输出：",
    "[[MODULE_BLOCKED]] 需要什么（权限/信息/依赖）",
    "约束：不要执行 git commit/push/reset；不要删除文件；不要修改本模块范围外的文件。",
    `当前权限模式：${state.mode}。`,
  ]
    .filter((line) => line.length > 0)
    .join("\n");
}

function buildOrchestratorNudge(module: OrchestrationModuleState, reason: string): string {
  return [
    "[ORCHESTRATOR] 这不是主人本人，而是moni 的编排器。",
    `模块「${module.title}」尚未达到验收标准：${reason}`,
    "请继续完成；结束时按约定最后一行输出 [[MODULE_DONE]] 摘要，或 [[MODULE_BLOCKED]] 阻塞原因。",
  ].join("\n");
}

// ── 快照/持久化 ─────────────────────────────────────────────────

function extractMarkerText(report: string, marker: string): string {
  const index = report.lastIndexOf(marker);
  if (index < 0) return "";
  return report.slice(index + marker.length).trim().slice(0, 300);
}

function readStoredState(): OrchestrationState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OrchestrationState>;
    if (typeof parsed.goal !== "string" || !Array.isArray(parsed.modules)) return null;
    return {
      goal: parsed.goal,
      workspacePath: typeof parsed.workspacePath === "string" ? parsed.workspacePath : "",
      ...(typeof parsed.workspaceIdentity === "string"
        ? { workspaceIdentity: parsed.workspaceIdentity }
        : {}),
      mode: parsed.mode === "auto" ? "auto" : "build",
      concurrency:
        typeof parsed.concurrency === "number"
          ? Math.min(Math.max(1, parsed.concurrency), MAX_CONCURRENCY)
          : MAX_CONCURRENCY,
      createdAt: typeof parsed.createdAt === "number" ? parsed.createdAt : Date.now(),
      modules: parsed.modules as OrchestrationModuleState[],
    };
  } catch {
    return null;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

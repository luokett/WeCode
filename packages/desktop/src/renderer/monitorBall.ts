/**
 * moni 的桌面悬浮球（独立置顶窗口）。
 *
 * 这个页面跑在**独立 BrowserWindow** 里：透明、无边框、始终置顶、不进任务栏。
 * 它没有应用服务访问权——状态由主窗口渲染层经主进程转发，动作也转发回主窗口执行
 * （预加载暴露 `window.monitorBall`）。这样不需要第二个 host/CLI 进程。
 *
 * 视觉是简约风：纯色圆 + 细描边 + 纯文字层级，只把 app 的 warning 橙留给“需要注意”。
 * 拖拽不在这里算位移：主进程轮询屏幕光标位置移动窗口（见 monitorBallWindow.ts）。
 */

interface MonitorSuggestionView {
  sessionId: string;
  title?: string;
  evidence: string;
  nudgeText: string;
}

interface MonitorSessionView {
  sessionId: string;
  title?: string;
  phase: string;
  pending?: boolean;
  updatedAt: number;
}

interface MoniSessionView {
  sessionId: string;
  title: string;
  workspacePath: string;
  workspaceIdentity?: string;
  phase: string;
  pendingUser: boolean;
  lastOutput: string;
  outputAt: number;
  updatedAt: number;
}

interface MoniOverviewView {
  sessions: MoniSessionView[];
  activity: { at: number; kind: string; text: string }[];
  status: "waiting" | "thinking" | "talking";
  talkingTo?: { sessionId: string; title: string };
  limit: number;
}

interface DispatchModuleView {
  id: string;
  title: string;
  goal: string;
  scope: string;
  files: string[];
  acceptance: string[];
  dependsOn: string[];
}

interface DispatchPlanView {
  goal: string;
  concurrency: number;
  modules: DispatchModuleView[];
}

interface OrchestrationModuleView {
  id: string;
  title: string;
  sessionId?: string;
  status: "queued" | "running" | "review" | "done" | "blocked";
  attempts: number;
  lastReport?: string;
}

interface OrchestrationView {
  goal: string;
  mode: "build" | "auto";
  concurrency: number;
  modules: OrchestrationModuleView[];
}

interface MonitorStateView {
  suggestions: MonitorSuggestionView[];
  sessions: MonitorSessionView[];
  archived: MonitorSessionView[];
  moni: MoniOverviewView | null;
  plan: DispatchPlanView | null;
  planning: boolean;
  dispatchWarnings: string[];
  orchestration: OrchestrationView | null;
  overview: { total: number; running: number; waiting: number; interrupted: number; failed: number };
  auto: boolean;
  models: { value: string; label: string }[];
  model: string;
  theme?: "dark" | "light";
  log: { at: number; text: string; tone: "auto" | "error" }[];
}

declare global {
  interface Window {
    monitorBall?: {
      ready(): void;
      onState(callback: (state: MonitorStateView) => void): () => void;
      action(action: Record<string, unknown>): void;
      dragStart(): void;
      dragEnd(): void;
      resizeStart(): void;
      resizeEnd(): void;
      setExpanded(expanded: boolean): void;
      getExpanded(): Promise<boolean>;
      hide(): Promise<void>;
    };
  }
}

const api = window.monitorBall;
const root = document.getElementById("root")!;
let state: MonitorStateView = {
  suggestions: [],
  sessions: [],
  archived: [],
  moni: null,
  plan: null,
  planning: false,
  dispatchWarnings: [],
  orchestration: null,
  overview: { total: 0, running: 0, waiting: 0, interrupted: 0, failed: 0 },
  auto: false,
  models: [],
  model: "",
  log: [],
};
let expanded = false;
/** 用户最近一次展开/收起意图；用于丢弃迟到的显隐同步结果。 */
let stateIntentVersion = 0;
let dragging = false;
let moved = false;
let startScreenX = 0;
let startScreenY = 0;

root.innerHTML = `
  <div class="shell" id="shell">
    <div class="panel" id="panel" aria-hidden="true">
      <div class="modelbar">
        <label for="modelSel">模型</label>
        <select id="modelSel"></select>
        <button class="panel-hide" id="panelHide" type="button" aria-label="隐藏悬浮球" title="隐藏悬浮球">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/>
            <path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/>
            <path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/>
            <path d="m2 2 20 20"/>
          </svg>
        </button>
      </div>
      <div class="body" id="body">
        <div class="dispatch" id="dispatch" style="display: none"></div>
        <div class="orch" id="orch" style="display: none"></div>
        <div class="moni-status" id="moniStatus"></div>
        <div class="section-head"><span>moni 的会话</span><span id="sectionCount"></span></div>
        <div class="moni-cards" id="moniCards"></div>
        <div class="moni-empty" id="moniEmpty" style="display: none">
          <p class="empty-title">还没有接管会话</p>
          <p class="empty-sub">对 moni 说「接管 &lt;会话名&gt;」后，这里最多显示 4 个可直接指挥的会话。</p>
        </div>
        <div class="moni-log-head" id="moniLogHead" style="display: none">最近动作</div>
        <div class="moni-activity" id="moniLog"></div>
        <div class="log" id="log"></div>
      </div>
      <div class="askbar">
        <input id="askInput" type="text" maxlength="4000" placeholder="问moni… 或 /dispatch 派发任务" aria-label="问moni" />
        <button id="askSend" class="send" type="button" aria-label="发送" disabled>↑</button>
      </div>
      <div class="foot">拖动胶囊可移位 · 回车发送</div>
    </div>
    <div class="ball" id="ball" role="button" tabindex="0" aria-label="moni 全局监控">
      <span class="dot" id="dot"></span>
      <span class="label">moni</span>
      <span class="cap-status" id="capStatus"></span>
      <span class="cap-mark" aria-hidden="true">
        <svg viewBox="0 0 250 54" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M6 10 L20 46 L33 12 L46 46 L60 10" fill="none" stroke="currentColor" stroke-width="10" stroke-linejoin="round" stroke-linecap="round" />
          <g transform="translate(6 0)">
            <path d="M64 10 H95 V52 H64 Z M73 19 H86 V27 H73 Z M73 36 H95 V45 H73 Z" fill="currentColor" fill-rule="evenodd" />
            <path d="M131 20 L131 0 L100 0 L100 52 L131 52 L131 32 L122 32 L122 43 L109 43 L109 9 L122 9 L122 20 Z" fill="currentColor" fill-rule="evenodd" />
            <path d="M136 10 H168 V52 H136 Z M145 19 H159 V43 H145 Z" fill="currentColor" fill-rule="evenodd" />
            <path d="M173 10 H198 V52 H173 Z M182 19 H194 V43 H182 Z M198 0 H207 V52 H198 Z" fill="currentColor" fill-rule="evenodd" />
            <path d="M212 10 H243 V52 H212 Z M221 19 H234 V27 H221 Z M221 36 H243 V45 H221 Z" fill="currentColor" fill-rule="evenodd" />
          </g>
        </svg>
      </span>
      <span class="cap-controls">
        <button class="auto" id="autoBtn" type="button" role="switch" aria-checked="false">
          <span class="auto-dot"></span><span id="autoLabel">自动督促</span>
        </button>
        <button class="close" id="closeBtn" type="button" aria-label="隐藏悬浮球" title="隐藏悬浮球">×</button>
      </span>
      <span class="chev" aria-hidden="true">
        <svg width="8" height="5" viewBox="0 0 8 5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 1l3 3 3-3"/></svg>
      </span>
    </div>
    <span class="resize-handle" id="resizeHandle" aria-hidden="true"></span>
  </div>
`;

const shell = document.getElementById("shell")!;
const panel = document.getElementById("panel")!;
const ball = document.getElementById("ball")!;
const dot = document.getElementById("dot")!;
const capStatus = document.getElementById("capStatus")!;
const resizeHandle = document.getElementById("resizeHandle")!;
const dispatchEl = document.getElementById("dispatch")!;
const orchEl = document.getElementById("orch")!;
const moniStatusEl = document.getElementById("moniStatus")!;
const sectionCount = document.getElementById("sectionCount")!;
const moniCardsEl = document.getElementById("moniCards")!;
const moniEmptyEl = document.getElementById("moniEmpty")!;
const moniLogHeadEl = document.getElementById("moniLogHead")!;
const moniLogEl = document.getElementById("moniLog")!;
const logEl = document.getElementById("log")!;
const autoBtn = document.getElementById("autoBtn") as HTMLButtonElement;
const autoLabel = document.getElementById("autoLabel")!;
const modelSel = document.getElementById("modelSel") as HTMLSelectElement;

function clock(at: number): string {
  return new Date(at).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
}

function relativeTime(at: number): string {
  const diff = Date.now() - at;
  if (!Number.isFinite(diff) || diff < 0) return "";
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  return `${Math.floor(diff / 86_400_000)} 天前`;
}

function moniPhaseOf(session: MoniSessionView): {
  tone: string;
  label: string;
  busy: boolean;
} {
  if (session.pendingUser) return { tone: "wait", label: "等你处理", busy: false };
  switch (session.phase) {
    case "running":
    case "prewarming":
      return { tone: "run", label: "思考中", busy: true };
    case "error":
      return { tone: "bad", label: "出错", busy: false };
    case "completedInterrupted":
      return { tone: "warn", label: "已中断", busy: false };
    case "offline":
      return { tone: "idle", label: "未加载", busy: false };
    default:
      return { tone: "idle", label: "空闲", busy: false };
  }
}

function renderMoni(): void {
  const moni = state.moni;
  if (!moni) {
    moniStatusEl.innerHTML = `<span class="ms-dot idle"></span><span class="ms-text">正在读取 moni 状态</span>`;
    sectionCount.textContent = "";
    moniCardsEl.innerHTML = "";
    moniEmptyEl.style.display = "none";
    moniLogHeadEl.style.display = "none";
    moniLogEl.innerHTML = "";
    return;
  }
  const label =
    moni.status === "talking"
      ? `正在和「${moni.talkingTo?.title ?? "会话"}」对话`
      : moni.status === "thinking"
        ? "思考中"
        : "等待中";
  moniStatusEl.innerHTML = `<span class="ms-dot ${moni.status}"></span><span class="ms-text">${escapeHtml(label)}</span>`;
  sectionCount.textContent = `${moni.sessions.length}/${moni.limit}`;
  moniEmptyEl.style.display = moni.sessions.length === 0 ? "block" : "none";
  moniCardsEl.innerHTML = moni.sessions
    .map((session) => {
      const phase = moniPhaseOf(session);
      return `
      <div class="moni-card" data-session="${encodeURIComponent(session.sessionId)}" data-workspace="${encodeURIComponent(session.workspacePath)}" role="button" tabindex="0">
        <div class="mc-head">
          <span class="mc-title">${escapeHtml(session.title)}</span>
          <span class="mc-phase ${phase.tone}">${phase.busy ? '<span class="mc-spinner"></span>' : ""}${phase.label}</span>
        </div>
        <div class="mc-output${phase.busy && !session.lastOutput ? " mc-output-pending" : ""}">${
          session.lastOutput
            ? escapeHtml(session.lastOutput)
            : phase.busy
              ? "正在思考…"
              : "暂无输出"
        }</div>
        <div class="mc-meta">${
          session.lastOutput
            ? `最后输出 · ${relativeTime(session.outputAt || session.updatedAt)}`
            : "等待输出"
        }</div>
      </div>`;
    })
    .join("");
  const activity = moni.activity.slice(0, 5);
  moniLogHeadEl.style.display = activity.length > 0 ? "block" : "none";
  moniLogEl.innerHTML = activity
    .map(
      (entry) => `
      <div class="ma-entry">
        <time>${clock(entry.at)}</time><span>${escapeHtml(entry.text)}</span>
      </div>`,
    )
    .join("");
}

function renderDispatch(): void {
  if (state.planning) {
    dispatchEl.style.display = "block";
    dispatchEl.innerHTML = `
      <div class="dispatch-card">
        <div class="dispatch-head"><span class="dispatch-title">拆解中</span><span class="dispatch-sub">moni 正在分析任务</span></div>
        <div class="dispatch-goal">完成拆解后会先给你确认，不会直接派发。</div>
      </div>`;
    return;
  }
  const plan = state.plan;
  if (!plan) {
    dispatchEl.style.display = "none";
    dispatchEl.innerHTML = "";
    return;
  }
  dispatchEl.style.display = "block";
  dispatchEl.innerHTML = `
    <div class="dispatch-card">
      <div class="dispatch-head"><span class="dispatch-title">派发计划</span><span class="dispatch-sub">${plan.modules.length} 个模块 · 并发 ${plan.concurrency}</span></div>
      <div class="dispatch-goal">${escapeHtml(plan.goal)}</div>
      ${plan.modules
        .map(
          (module, index) => `
        <div class="dispatch-module">
          <div class="dm-title">${index + 1}. ${escapeHtml(module.title)}</div>
          <div class="dm-meta">${escapeHtml(module.scope || module.goal)}</div>
          ${module.files.length > 0 ? `<div class="dm-meta">文件：${escapeHtml(module.files.join("、"))}</div>` : ""}
          ${module.acceptance.length > 0 ? `<div class="dm-meta">验收：${escapeHtml(module.acceptance.join("；"))}</div>` : ""}
          ${module.dependsOn.length > 0 ? `<div class="dm-meta">依赖：${escapeHtml(module.dependsOn.join("、"))}</div>` : ""}
        </div>`,
        )
        .join("")}
      ${
        state.dispatchWarnings.length > 0
          ? `<div class="dispatch-warn">${state.dispatchWarnings.map((warning) => escapeHtml(warning)).join("<br>")}</div>`
          : ""
      }
      <div class="dispatch-controls">
        <label>权限
          <select id="dispatchMode">
            <option value="build">build（遇权限暂停）</option>
            <option value="auto">auto（无人值守）</option>
          </select>
        </label>
        <label>并发
          <select id="dispatchConcurrency">
            ${[1, 2, 3, 4]
              .map((value) => `<option value="${value}"${value === plan.concurrency ? " selected" : ""}>${value}</option>`)
              .join("")}
          </select>
        </label>
      </div>
      <div class="actions">
        <button class="btn primary" data-act="dispatch-confirm" type="button">确认派发</button>
        <button class="btn ghost" data-act="dispatch-cancel" type="button">取消</button>
      </div>
    </div>`;
}

function renderOrchestration(): void {
  const orch = state.orchestration;
  if (!orch) {
    orchEl.style.display = "none";
    orchEl.innerHTML = "";
    return;
  }
  const labels: Record<OrchestrationModuleView["status"], string> = {
    queued: "排队",
    running: "运行中",
    review: "待你确认",
    done: "已完成",
    blocked: "已阻塞",
  };
  const done = orch.modules.filter((module) => module.status === "done").length;
  orchEl.style.display = "block";
  orchEl.innerHTML = `
    <div class="orch-card">
      <div class="orch-head"><span class="orch-title">编排</span><span class="orch-sub">${done}/${orch.modules.length} 完成 · ${orch.mode}</span></div>
      <div class="orch-goal">${escapeHtml(orch.goal)}</div>
      ${orch.modules
        .map(
          (module) => `
        <div class="orch-row" data-session="${encodeURIComponent(module.sessionId ?? "")}" ${module.sessionId ? 'role="button" tabindex="0"' : ""}>
          <span class="orch-dot ${module.status}"></span>
          <span class="orch-name">${escapeHtml(module.title)}</span>
          <span class="orch-meta">${labels[module.status]}${module.attempts > 0 ? ` · ${module.attempts} 次` : ""}</span>
        </div>`,
        )
        .join("")}
      <div class="actions">
        <button class="btn ghost" data-act="orchestration-cancel" type="button">取消编排</button>
      </div>
    </div>`;
}

function render(): void {
  document.body.classList.toggle("light", state.theme === "light");
  const moni = state.moni;
  const pendingCount = moni?.sessions.filter((session) => session.pendingUser).length ?? 0;
  const failedCount = moni?.sessions.filter((session) => session.phase === "error").length ?? 0;

  autoBtn.classList.toggle("on", state.auto);
  autoBtn.setAttribute("aria-checked", String(state.auto));
  autoLabel.textContent = "自动督促";

  const options = [`<option value="">跟随当前会话</option>`]
    .concat(
      state.models.map(
        (item) => `<option value="${escapeHtml(item.value)}">${escapeHtml(item.label)}</option>`,
      ),
    )
    .join("");
  if (modelSel.innerHTML !== options) modelSel.innerHTML = options;
  modelSel.value = state.model;

  const adoptedCount = moni?.sessions.length ?? 0;
  capStatus.textContent = state.orchestration
    ? ""
    : moni?.status === "talking"
      ? "对话中"
      : moni?.status === "thinking"
        ? "思考中"
        : adoptedCount > 0
          ? `${adoptedCount} 个会话`
          : "等待接管";
  if (state.orchestration) {
    const done = state.orchestration.modules.filter((module) => module.status === "done").length;
    capStatus.textContent = `编排 ${done}/${state.orchestration.modules.length}`;
  }
  renderDispatch();
  renderOrchestration();
  renderMoni();
  shell.classList.toggle("alert", pendingCount > 0);
  dot.className = `dot${failedCount > 0 ? " bad" : pendingCount > 0 ? " warn" : ""}`;

  logEl.style.display = state.log.length > 0 ? "block" : "none";
  logEl.innerHTML =
    state.log.length > 0
      ? state.log
          .slice(0, 3)
          .map(
            (entry) => `
        <div class="log-entry${entry.tone === "error" ? " error" : ""}">
          <time>${clock(entry.at)}</time><span>${escapeHtml(entry.text)}</span>
        </div>`,
          )
          .join("")
      : "";
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

function setExpanded(next: boolean): void {
  stateIntentVersion += 1;
  expanded = next;
  shell.classList.toggle("open", expanded);
  panel.classList.toggle("open", expanded);
  panel.setAttribute("aria-hidden", String(!expanded));
  // 宽度立即开始缓动；高度收起由主进程等面板收拢后再缩，避免裁切。
  api?.setExpanded(expanded);
}

document.getElementById("body")!.addEventListener("click", (event) => {
  const target = event.target as HTMLElement;
  const button = target.closest("button[data-act]") as HTMLButtonElement | null;
  if (button) {
    if (button.dataset.act === "dispatch-confirm") {
      const modeSelect = document.getElementById("dispatchMode") as HTMLSelectElement | null;
      const concurrencySelect = document.getElementById(
        "dispatchConcurrency",
      ) as HTMLSelectElement | null;
      api?.action({
        type: "dispatch-confirm",
        mode: modeSelect?.value === "auto" ? "auto" : "build",
        concurrency: concurrencySelect ? Number(concurrencySelect.value) : 4,
      });
      return;
    }
    const holder = button.closest("[data-session]") as HTMLElement | null;
    const sessionId = holder?.dataset.session ? decodeURIComponent(holder.dataset.session) : undefined;
    api?.action({ type: button.dataset.act, sessionId });
    return;
  }
  const orchRow = target.closest(".orch-row") as HTMLElement | null;
  if (orchRow?.dataset.session) {
    api?.action({ type: "open-session", sessionId: decodeURIComponent(orchRow.dataset.session) });
    return;
  }
  const moniCard = target.closest(".moni-card") as HTMLElement | null;
  if (moniCard?.dataset.session) {
    api?.action({
      type: "open-session",
      sessionId: decodeURIComponent(moniCard.dataset.session),
      workspacePath: moniCard.dataset.workspace
        ? decodeURIComponent(moniCard.dataset.workspace)
        : undefined,
    });
  }
});

autoBtn.addEventListener("click", (event) => {
  event.stopPropagation();
  api?.action({ type: "toggle-auto" });
});

modelSel.addEventListener("click", (event) => event.stopPropagation());
modelSel.addEventListener("change", () => {
  api?.action({ type: "set-model", value: modelSel.value });
});

document.getElementById("closeBtn")!.addEventListener("click", (event) => {
  event.stopPropagation();
  // 胶囊上的 × 与面板里的隐藏按钮一致：隐藏整个悬浮球，并同步侧栏眼睛状态。
  void api?.hide();
});

document.getElementById("panelHide")!.addEventListener("click", (event) => {
  event.stopPropagation();
  // 面板里的关闭 = 隐藏整个悬浮球，不只是收起面板。
  void api?.hide();
});

const askInput = document.getElementById("askInput") as HTMLInputElement;
const askSend = document.getElementById("askSend") as HTMLButtonElement;

function submitAsk(): void {
  const text = askInput.value.trim();
  if (text.length === 0) return;
  api?.action({ type: "ask", text });
  askInput.value = "";
  askSend.disabled = true;
}

askInput.addEventListener("input", () => {
  askSend.disabled = askInput.value.trim().length === 0;
});
askInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    submitAsk();
  }
});
askSend.addEventListener("click", (event) => {
  event.stopPropagation();
  submitAsk();
});

// 不按窗口失焦自动收起：悬浮窗是非激活窗口，焦点抖动会立刻把刚展开的面板收回去。
// 收起只由胶囊点击、×/隐藏按钮或 Esc 触发。
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && expanded) setExpanded(false);
});

// 拖动胶囊：位移由主进程按屏幕光标计算；这里只负责起止和点击判定。
ball.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  if ((event.target as HTMLElement).closest(".cap-controls")) {
    dragging = false;
    moved = false;
    return;
  }
  dragging = true;
  moved = false;
  // 用 screenX/screenY 判定点击阈值：窗口跟着光标移动时 clientX 会回到原值，
  // 但屏幕坐标始终反映光标的真实位移。
  startScreenX = event.screenX;
  startScreenY = event.screenY;
  ball.setPointerCapture(event.pointerId);
  api?.dragStart();
});
ball.addEventListener("pointermove", (event) => {
  if (!dragging || moved) return;
  if (Math.hypot(event.screenX - startScreenX, event.screenY - startScreenY) < 4) return;
  moved = true;
  shell.classList.add("dragging");
});
ball.addEventListener("pointerup", (event) => {
  if ((event.target as HTMLElement).closest(".cap-controls")) {
    dragging = false;
    shell.classList.remove("dragging");
    return;
  }
  dragging = false;
  shell.classList.remove("dragging");
  ball.releasePointerCapture?.(event.pointerId);
  api?.dragEnd();
  if (!moved) {
    // 以主进程的展开状态为准切换，避免渲染层重载后本地状态过期导致点了没反应。
    void api
      ?.getExpanded()
      .then((actual) => setExpanded(actual !== true))
      .catch(() => setExpanded(!expanded));
  }
});
ball.addEventListener("pointercancel", () => {
  dragging = false;
  shell.classList.remove("dragging");
  api?.dragEnd();
});

// 右缘拖宽：位移由主进程轮询光标，窗口左边缘固定。
let resizing = false;
resizeHandle.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  event.preventDefault();
  event.stopPropagation();
  resizing = true;
  resizeHandle.setPointerCapture(event.pointerId);
  api?.resizeStart();
});
const endResize = (event?: PointerEvent): void => {
  if (!resizing) return;
  resizing = false;
  if (event) resizeHandle.releasePointerCapture?.(event.pointerId);
  api?.resizeEnd();
};
resizeHandle.addEventListener("pointerup", (event) => endResize(event));
resizeHandle.addEventListener("pointercancel", () => endResize());

api?.onState((next) => {
  state = next;
  render();
});
function syncExpandedFromMain(): void {
  const version = stateIntentVersion;
  void api
    ?.getExpanded()
    .then((actual) => {
      if (typeof actual !== "boolean" || version !== stateIntentVersion) return;
      expanded = actual;
      shell.classList.toggle("open", actual);
      panel.classList.toggle("open", actual);
      panel.setAttribute("aria-hidden", String(!actual));
    })
    .catch(() => undefined);
}

render();
// 渲染层重载后与主进程对齐；每次重新显示也同步一次，确保回到短胶囊且点击可用。
syncExpandedFromMain();
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) syncExpandedFromMain();
});
api?.ready();

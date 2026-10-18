/**
 * 小w 的桌面悬浮球（独立置顶窗口）。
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
      getDockMode(): Promise<"desktop" | "app">;
      setDockMode(mode: "desktop" | "app"): void;
      setExpanded(expanded: boolean): void;
    };
  }
}

const api = window.monitorBall;
const root = document.getElementById("root")!;
let state: MonitorStateView = {
  suggestions: [],
  sessions: [],
  archived: [],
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
let dockMode: "desktop" | "app" = "desktop";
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
      </div>
      <div class="body" id="body">
        <div class="dispatch" id="dispatch" style="display: none"></div>
        <div class="orch" id="orch" style="display: none"></div>
        <div class="suggestions" id="suggestions"></div>
        <div class="section-head"><span>会话</span><span id="sectionCount"></span></div>
        <div class="list" id="list"></div>
        <button class="section-head archived-toggle" id="archivedToggle" type="button" style="display: none">
          <span>旧会话</span><span id="archivedCount"></span>
        </button>
        <div class="list" id="archivedList" style="display: none"></div>
        <div class="empty" id="empty">
          <p class="empty-title">还没有会话</p>
          <p class="empty-sub">开一个任务后，小w 会在这里统揽进度。<br />中断、出错且无人等待的会话会主动提醒。</p>
        </div>
        <div class="log" id="log"></div>
      </div>
      <div class="askbar">
        <input id="askInput" type="text" maxlength="4000" placeholder="问小w… 或 /dispatch 派发任务" aria-label="问小w" />
        <button id="askSend" class="send" type="button" aria-label="发送" disabled>↑</button>
      </div>
      <div class="foot">拖动胶囊可移位 · 回车发送</div>
    </div>
    <div class="ball" id="ball" role="button" tabindex="0" aria-label="小w 全局监控">
      <span class="dot" id="dot"></span>
      <span class="label">小w</span>
      <span class="cap-status" id="capStatus"></span>
      <span class="cap-mark" aria-hidden="true">
        <svg viewBox="0 0 244 54" fill="none" xmlns="http://www.w3.org/2000/svg">
          <g transform="translate(1 1.37) scale(0.233)">
            <path opacity="0.3" d="M128 96 L166 190 L128 190 Z" fill="currentColor" />
            <path d="M40 30 L92 190 L128 96 L164 190 L216 30" fill="none" stroke="currentColor" stroke-width="46" stroke-linejoin="round" stroke-linecap="round" />
          </g>
          <path d="M64 10 H95 V52 H64 Z M73 19 H86 V27 H73 Z M73 36 H95 V45 H73 Z" fill="currentColor" fill-rule="evenodd" />
          <path d="M131 20 L131 0 L100 0 L100 52 L131 52 L131 32 L122 32 L122 43 L109 43 L109 9 L122 9 L122 20 Z" fill="currentColor" fill-rule="evenodd" />
          <path d="M136 10 H168 V52 H136 Z M145 19 H159 V43 H145 Z" fill="currentColor" fill-rule="evenodd" />
          <path d="M173 10 H198 V52 H173 Z M182 19 H194 V43 H182 Z M198 0 H207 V52 H198 Z" fill="currentColor" fill-rule="evenodd" />
          <path d="M212 10 H243 V52 H212 Z M221 19 H234 V27 H221 Z M221 36 H243 V45 H221 Z" fill="currentColor" fill-rule="evenodd" />
        </svg>
      </span>
      <span class="cap-controls">
        <button class="auto" id="autoBtn" type="button" role="switch" aria-checked="false">
          <span class="auto-dot"></span><span id="autoLabel">自动督促</span>
        </button>
        <button class="dock-btn" id="dockBtn" type="button">停靠应用</button>
        <button class="close" id="closeBtn" type="button" aria-label="收起面板">×</button>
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
const suggestionsEl = document.getElementById("suggestions")!;
const dispatchEl = document.getElementById("dispatch")!;
const orchEl = document.getElementById("orch")!;
const sectionCount = document.getElementById("sectionCount")!;
const list = document.getElementById("list")!;
const empty = document.getElementById("empty")!;
const logEl = document.getElementById("log")!;
const autoBtn = document.getElementById("autoBtn") as HTMLButtonElement;
const autoLabel = document.getElementById("autoLabel")!;
const modelSel = document.getElementById("modelSel") as HTMLSelectElement;
const dockBtn = document.getElementById("dockBtn") as HTMLButtonElement;
const archivedToggle = document.getElementById("archivedToggle") as HTMLButtonElement;
const archivedCount = document.getElementById("archivedCount")!;
const archivedList = document.getElementById("archivedList")!;
let archivedOpen = false;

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

function phaseOf(session: MonitorSessionView): { tone: string; label: string } {
  if (session.pending) return { tone: "wait", label: "等你回复" };
  switch (session.phase) {
    case "running":
    case "prewarming":
      return { tone: "run", label: "运行中" };
    case "error":
      return { tone: "bad", label: "出错" };
    case "completedInterrupted":
      return { tone: "warn", label: "已中断" };
    default:
      return { tone: "idle", label: relativeTime(session.updatedAt) };
  }
}

function renderDispatch(): void {
  if (state.planning) {
    dispatchEl.style.display = "block";
    dispatchEl.innerHTML = `
      <div class="dispatch-card">
        <div class="dispatch-head"><span class="dispatch-title">拆解中</span><span class="dispatch-sub">小w 正在分析任务</span></div>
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
  const o = state.overview;
  const count = state.suggestions.length;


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

  capStatus.textContent =
    count > 0
      ? `${count} 个待处理`
      : o.failed > 0
        ? `${o.failed} 个出错`
        : o.running > 0
          ? `${o.running} 个运行中`
          : o.total > 0
            ? "全部正常"
            : "等待会话";
  if (state.orchestration) {
    const done = state.orchestration.modules.filter((module) => module.status === "done").length;
    capStatus.textContent = `编排 ${done}/${state.orchestration.modules.length}`;
  }
  renderDispatch();
  renderOrchestration();
  shell.classList.toggle("alert", count > 0);
  dot.className = `dot${o.failed > 0 ? " bad" : count > 0 ? " warn" : ""}`;

  suggestionsEl.style.display = count > 0 ? "flex" : "none";
  suggestionsEl.innerHTML =
    count > 0
      ? `<div class="sug-head"><span>需要处理</span>${
          count > 1 ? `<button class="btn" data-act="nudge-all" type="button">全部催跑</button>` : ""
        }</div>` +
        state.suggestions
          .map(
            (item) => `
        <div class="card" data-session="${encodeURIComponent(item.sessionId)}">
          <div class="card-title">${escapeHtml(item.title ?? item.sessionId)}</div>
          <div class="card-ev">${escapeHtml(item.evidence)}</div>
          <div class="actions">
            <button class="btn primary" data-act="nudge" type="button">立即催跑</button>
            <button class="btn" data-act="open" type="button">打开</button>
            <button class="btn ghost" data-act="dismiss" type="button">忽略</button>
          </div>
        </div>`,
          )
          .join("")
      : "";

  list.innerHTML = state.sessions
    .map((session) => {
      const phase = phaseOf(session);
      return `
      <div class="row-session" data-session="${encodeURIComponent(session.sessionId)}" role="button" tabindex="0">
        <span class="row-dot ${phase.tone}"></span>
        <span class="row-title">${escapeHtml(session.title ?? session.sessionId)}</span>
        <span class="row-meta ${phase.tone}">${phase.label}</span>
      </div>`;
    })
    .join("");
  sectionCount.textContent = state.sessions.length > 0 ? `${state.sessions.length}` : "";
  const archived = state.archived ?? [];
  archivedToggle.style.display = archived.length > 0 ? "flex" : "none";
  archivedCount.textContent = archived.length > 0 ? `${archived.length}` : "";
  archivedList.style.display = archivedOpen && archived.length > 0 ? "flex" : "none";
  archivedList.innerHTML = archived
    .map(
      (session) => `
      <div class="row-session archived" data-session="${encodeURIComponent(session.sessionId)}" data-archived="1" role="button" tabindex="0">
        <span class="row-dot"></span>
        <span class="row-title">${escapeHtml(session.title ?? session.sessionId)}</span>
        <span class="row-meta">${relativeTime(session.updatedAt)}</span>
      </div>`,
    )
    .join("");
  empty.style.display = state.sessions.length === 0 && archived.length === 0 ? "block" : "none";

  logEl.style.display = state.log.length > 0 ? "block" : "none";
  logEl.innerHTML =
    state.log.length > 0
      ? `<div class="log-head">最近动作</div>${state.log
          .slice(0, 5)
          .map(
            (entry) => `
        <div class="log-entry${entry.tone === "error" ? " error" : ""}">
          <time>${clock(entry.at)}</time><span>${escapeHtml(entry.text)}</span>
        </div>`,
          )
          .join("")}`
      : "";
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

let collapseTimer = 0;
function setExpanded(next: boolean): void {
  expanded = next;
  shell.classList.toggle("open", expanded);
  panel.classList.toggle("open", expanded);
  panel.setAttribute("aria-hidden", String(!expanded));
  if (next) {
    if (collapseTimer) {
      window.clearTimeout(collapseTimer);
      collapseTimer = 0;
    }
    api?.setExpanded(true);
    return;
  }
  // 先播收拢动画，再让主进程缩窗口；期间重新展开则取消缩窗。
  if (collapseTimer) window.clearTimeout(collapseTimer);
  collapseTimer = window.setTimeout(() => {
    collapseTimer = 0;
    if (!expanded) api?.setExpanded(false);
  }, 190);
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
  const row = target.closest(".row-session") as HTMLElement | null;
  if (row?.dataset.session) {
    api?.action({
      type: row.dataset.archived === "1" ? "open-archived" : "open",
      sessionId: decodeURIComponent(row.dataset.session),
    });
  }
});

autoBtn.addEventListener("click", (event) => {
  event.stopPropagation();
  api?.action({ type: "toggle-auto" });
});

archivedToggle.addEventListener("click", (event) => {
  event.stopPropagation();
  archivedOpen = !archivedOpen;
  render();
});

modelSel.addEventListener("click", (event) => event.stopPropagation());
modelSel.addEventListener("change", () => {
  api?.action({ type: "set-model", value: modelSel.value });
});

document.getElementById("closeBtn")!.addEventListener("click", (event) => {
  event.stopPropagation();
  setExpanded(false);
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

// 点桌面/其他窗口时自动收起（展开时窗口才可聚焦，收起态不会误触发）。
window.addEventListener("blur", () => {
  if (expanded) setExpanded(false);
});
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
  // 停靠模式下胶囊钉在主窗口上，不允许拖走；点击仍正常展开/收起。
  if (dockMode !== "desktop") {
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
  if (!moved) setExpanded(!expanded);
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

// 停靠/悬浮切换：停靠时窗口成为主窗口的子窗口，钉在 app 顶部。
function updateDockButton(): void {
  dockBtn.textContent = dockMode === "app" ? "悬浮桌面" : "停靠应用";
}
dockBtn.addEventListener("click", (event) => {
  event.stopPropagation();
  dockMode = dockMode === "app" ? "desktop" : "app";
  api?.setDockMode(dockMode);
  updateDockButton();
  if (dockMode === "app" && expanded) setExpanded(false);
});
void api
  ?.getDockMode()
  .then((mode) => {
    dockMode = mode === "app" ? "app" : "desktop";
    updateDockButton();
  })
  .catch(() => undefined);

api?.onState((next) => {
  state = next;
  render();
});
render();
api?.ready();

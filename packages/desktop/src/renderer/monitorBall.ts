/**
 * 小w 的桌面悬浮球（独立置顶窗口）。
 *
 * 这个页面跑在**独立 BrowserWindow** 里：透明、无边框、始终置顶、不进任务栏。
 * 它没有应用服务访问权——状态由主窗口渲染层经主进程转发，动作也转发回主窗口执行
 * （预加载暴露 `window.monitorBall`）。这样不需要第二个 host/CLI 进程。
 *
 * 视觉跟随主应用（深色 #161616 / 卡片 #2b2b2b / 主色 #ff8a30）；主题随状态推送。
 * 拖拽不在这里算位移：主进程轮询屏幕光标位置移动窗口（见 monitorBallWindow.ts），
 * 避免窗口移动导致光标离开窗口、mousemove 断流、拖拽半途卡死。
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

interface MonitorStateView {
  suggestions: MonitorSuggestionView[];
  sessions: MonitorSessionView[];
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
      setExpanded(expanded: boolean): void;
    };
  }
}

const api = window.monitorBall;
const root = document.getElementById("root")!;
let state: MonitorStateView = {
  suggestions: [],
  sessions: [],
  overview: { total: 0, running: 0, waiting: 0, interrupted: 0, failed: 0 },
  auto: false,
  models: [],
  model: "",
  log: [],
};
let expanded = false;
let dragging = false;
let moved = false;
let startScreenX = 0;
let startScreenY = 0;

const ICONS = {
  play: `<svg width="9" height="9" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true"><path d="M2.4 1.4 8.6 5 2.4 8.6z"/></svg>`,
  open: `<svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.2 2H2.2v5.8h5.8V6"/><path d="M6.2 1.6h2.2v2.2"/><path d="M8.2 1.8 4.4 5.6"/></svg>`,
  close: `<svg width="9" height="9" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M2.2 2.2l5.6 5.6M7.8 2.2 2.2 7.8"/></svg>`,
};

root.innerHTML = `
  <div class="shell" id="shell">
    <div class="panel" id="panel" aria-hidden="true">
      <div class="head">
        <span class="avatar" aria-hidden="true"><span class="ring"></span><span class="core">w</span></span>
        <div class="head-text">
          <div class="name">小w</div>
          <div class="sub" id="sub"></div>
        </div>
        <button class="switch" id="autoBtn" type="button" role="switch" aria-checked="false">
          <span>自动督促</span>
          <span class="track"><span class="knob"></span></span>
        </button>
        <button class="icon-btn" id="closeBtn" type="button" aria-label="收起面板">×</button>
      </div>
      <div class="tiles" id="tiles"></div>
      <div class="modelbar">
        <label for="modelSel">小w 的模型</label>
        <select id="modelSel"></select>
      </div>
      <div class="body" id="body">
        <div class="suggestions" id="suggestions"></div>
        <div class="section-head" id="sectionHead"><span>会话</span><span id="sectionCount"></span></div>
        <div class="list" id="list"></div>
        <div class="empty" id="empty">
          <div class="radar" aria-hidden="true"><span></span><span></span><span></span><i>w</i></div>
          <p class="empty-title">还没有会话</p>
          <p class="empty-sub">开一个任务后，小w 会在这里统揽进度。<br />中断、出错且无人等待的会话会主动提醒。</p>
        </div>
        <div class="log" id="log"></div>
      </div>
      <div class="foot">只处理中断 / 出错且无人等待的会话 · 拖动小球可移位</div>
    </div>
    <button class="ball" id="ball" type="button" aria-label="小w 全局监控">
      <span class="ring" aria-hidden="true"></span>
      <span class="glow" aria-hidden="true"></span>
      <span class="core"><span class="glyph">w</span></span>
      <span class="dot" id="dot"></span>
      <span class="badge" id="badge" style="display: none"></span>
    </button>
  </div>
`;

const shell = document.getElementById("shell")!;
const panel = document.getElementById("panel")!;
const ball = document.getElementById("ball")!;
const badge = document.getElementById("badge")!;
const dot = document.getElementById("dot")!;
const sub = document.getElementById("sub")!;
const tiles = document.getElementById("tiles")!;
const suggestionsEl = document.getElementById("suggestions")!;
const sectionCount = document.getElementById("sectionCount")!;
const list = document.getElementById("list")!;
const empty = document.getElementById("empty")!;
const logEl = document.getElementById("log")!;
const autoBtn = document.getElementById("autoBtn") as HTMLButtonElement;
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

function render(): void {
  document.body.classList.toggle("light", state.theme === "light");
  const o = state.overview;
  const count = state.suggestions.length;

  sub.textContent = `全局监控 · ${o.total} 个会话`;
  tiles.innerHTML = [
    { label: "运行", value: o.running, tone: "run" },
    { label: "等用户", value: o.waiting, tone: "wait" },
    { label: "中断", value: o.interrupted, tone: "warn" },
    { label: "出错", value: o.failed, tone: "bad" },
  ]
    .map(
      (item) =>
        `<div class="tile ${item.tone}${item.value > 0 ? " live" : ""}"><b>${item.value}</b><span>${item.label}</span></div>`,
    )
    .join("");

  autoBtn.classList.toggle("on", state.auto);
  autoBtn.setAttribute("aria-checked", String(state.auto));

  const options = [`<option value="">跟随当前会话</option>`]
    .concat(
      state.models.map(
        (item) => `<option value="${escapeHtml(item.value)}">${escapeHtml(item.label)}</option>`,
      ),
    )
    .join("");
  if (modelSel.innerHTML !== options) modelSel.innerHTML = options;
  modelSel.value = state.model;

  badge.style.display = count > 0 ? "flex" : "none";
  badge.textContent = count > 9 ? "9+" : String(count);
  shell.classList.toggle("alert", count > 0);
  dot.className = `dot${o.failed > 0 ? " bad" : count > 0 ? " warn" : ""}`;

  // 需要处理的会话：卡片置顶
  suggestionsEl.style.display = count > 0 ? "flex" : "none";
  suggestionsEl.innerHTML = state.suggestions
    .map(
      (item) => `
      <div class="card" data-session="${encodeURIComponent(item.sessionId)}">
        <div class="card-title">${escapeHtml(item.title ?? item.sessionId)}</div>
        <div class="card-ev">${escapeHtml(item.evidence)}</div>
        <div class="actions">
          <button class="btn primary" data-act="nudge" type="button">${ICONS.play}立即催跑</button>
          <button class="btn" data-act="open" type="button">${ICONS.open}打开</button>
          <button class="btn ghost" data-act="dismiss" type="button" aria-label="忽略">${ICONS.close}忽略</button>
        </div>
      </div>`,
    )
    .join("");

  // 全部会话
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
  sectionCount.textContent = state.sessions.length > 0 ? `${state.sessions.length} 个` : "";
  empty.style.display = state.sessions.length === 0 ? "flex" : "none";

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

function setExpanded(next: boolean): void {
  expanded = next;
  panel.classList.toggle("open", expanded);
  panel.setAttribute("aria-hidden", String(!expanded));
  api?.setExpanded(expanded);
}

document.getElementById("body")!.addEventListener("click", (event) => {
  const target = event.target as HTMLElement;
  const button = target.closest("button[data-act]") as HTMLButtonElement | null;
  if (button) {
    const holder = button.closest("[data-session]") as HTMLElement | null;
    const sessionId = holder?.dataset.session ? decodeURIComponent(holder.dataset.session) : undefined;
    api?.action({ type: button.dataset.act, sessionId });
    return;
  }
  const row = target.closest(".row-session") as HTMLElement | null;
  if (row?.dataset.session) {
    api?.action({ type: "open", sessionId: decodeURIComponent(row.dataset.session) });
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
  setExpanded(false);
});

// 拖动小球：位移由主进程按屏幕光标计算；这里只负责起止和点击判定。
ball.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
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

api?.onState((next) => {
  state = next;
  render();
});
render();
api?.ready();

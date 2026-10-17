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

interface MonitorStateView {
  suggestions: MonitorSuggestionView[];
  sessions: MonitorSessionView[];
  archived: MonitorSessionView[];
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
  archived: [],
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

root.innerHTML = `
  <div class="shell" id="shell">
    <div class="panel" id="panel" aria-hidden="true">
      <div class="head">
        <span class="name">小w</span>
        <button class="auto" id="autoBtn" type="button" role="switch" aria-checked="false">
          <span class="auto-dot"></span><span id="autoLabel">自动督促</span>
        </button>
        <button class="close" id="closeBtn" type="button" aria-label="收起面板">×</button>
      </div>
      <div class="status" id="status"></div>
      <div class="modelbar">
        <label for="modelSel">模型</label>
        <select id="modelSel"></select>
      </div>
      <div class="body" id="body">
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
        <input id="askInput" type="text" maxlength="2000" placeholder="问小w…" aria-label="问小w" />
        <button id="askSend" class="send" type="button" aria-label="发送" disabled>↑</button>
      </div>
      <div class="foot">拖动胶囊可移位 · 回车发送</div>
    </div>
    <button class="ball" id="ball" type="button" aria-label="小w 全局监控">
      <span class="dot" id="dot"></span>
      <span class="label">小w</span>
      <span class="badge" id="badge" style="display: none"></span>
      <span class="chev" aria-hidden="true">
        <svg width="8" height="5" viewBox="0 0 8 5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 1l3 3 3-3"/></svg>
      </span>
    </button>
  </div>
`;

const shell = document.getElementById("shell")!;
const panel = document.getElementById("panel")!;
const ball = document.getElementById("ball")!;
const badge = document.getElementById("badge")!;
const dot = document.getElementById("dot")!;
const status = document.getElementById("status")!;
const suggestionsEl = document.getElementById("suggestions")!;
const sectionCount = document.getElementById("sectionCount")!;
const list = document.getElementById("list")!;
const empty = document.getElementById("empty")!;
const logEl = document.getElementById("log")!;
const autoBtn = document.getElementById("autoBtn") as HTMLButtonElement;
const autoLabel = document.getElementById("autoLabel")!;
const modelSel = document.getElementById("modelSel") as HTMLSelectElement;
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

function render(): void {
  document.body.classList.toggle("light", state.theme === "light");
  const o = state.overview;
  const count = state.suggestions.length;

  status.innerHTML =
    `<b>${o.total}</b> 个会话 · 运行 <b>${o.running}</b> · 等用户 <b>${o.waiting}</b> · ` +
    `<span class="${o.interrupted > 0 ? "warn" : ""}">中断 <b>${o.interrupted}</b></span> · ` +
    `<span class="${o.failed > 0 ? "bad" : ""}">出错 <b>${o.failed}</b></span>`;

  autoBtn.classList.toggle("on", state.auto);
  autoBtn.setAttribute("aria-checked", String(state.auto));
  autoLabel.textContent = state.auto ? "自动督促 · 开" : "自动督促 · 关";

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

  suggestionsEl.style.display = count > 0 ? "flex" : "none";
  suggestionsEl.innerHTML =
    count > 0
      ? `<div class="sug-head"><span>需要处理</span>${
          count > 1 ? `<button class="link" data-act="nudge-all" type="button">全部催跑</button>` : ""
        }</div>` +
        state.suggestions
          .map(
            (item) => `
        <div class="card" data-session="${encodeURIComponent(item.sessionId)}">
          <div class="card-title">${escapeHtml(item.title ?? item.sessionId)}</div>
          <div class="card-ev">${escapeHtml(item.evidence)}</div>
          <div class="actions">
            <button class="link primary" data-act="nudge" type="button">立即催跑</button>
            <button class="link" data-act="open" type="button">打开</button>
            <button class="link subtle" data-act="dismiss" type="button">忽略</button>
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

/**
 * 小w 的桌面悬浮球（独立置顶窗口）。
 *
 * 这个页面跑在**独立 BrowserWindow** 里：透明、无边框、始终置顶、不进任务栏。
 * 它没有应用服务访问权——状态由主窗口渲染层经主进程转发，动作也转发回主窗口执行
 * （预加载暴露 `window.monitorBall`）。这样不需要第二个 host/CLI 进程。
 *
 * 视觉上跟随主应用（深色 #161616 / 卡片 #2b2b2b / 主色 #ff8a30），
 * 不另起一套配色；主题由主窗口随状态一起推送。
 */

interface MonitorSuggestionView {
  sessionId: string;
  title?: string;
  evidence: string;
  nudgeText: string;
}

interface MonitorStateView {
  suggestions: MonitorSuggestionView[];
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
      drag(dx: number, dy: number): void;
      setExpanded(expanded: boolean): void;
    };
  }
}

const api = window.monitorBall;
const root = document.getElementById("root")!;
let state: MonitorStateView = {
  suggestions: [],
  overview: { total: 0, running: 0, waiting: 0, interrupted: 0, failed: 0 },
  auto: false,
  models: [],
  model: "",
  log: [],
};
let expanded = false;
let dragging = false;
let lastX = 0;
let lastY = 0;
let moved = false;

const ICONS = {
  play: `<svg width="9" height="9" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true"><path d="M2.4 1.4 8.6 5 2.4 8.6z"/></svg>`,
  open: `<svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.2 2H2.2v5.8h5.8V6"/><path d="M6.2 1.6h2.2v2.2"/><path d="M8.2 1.8 4.4 5.6"/></svg>`,
  close: `<svg width="9" height="9" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M2.2 2.2l5.6 5.6M7.8 2.2 2.2 7.8"/></svg>`,
};

root.innerHTML = `
  <div class="shell" id="shell">
    <div class="panel" id="panel" aria-hidden="true">
      <div class="head">
        <span class="orb-mini" aria-hidden="true">w</span>
        <div class="head-text">
          <div class="name">小w<span class="sub">全局监控</span></div>
          <div class="stats" id="stats"></div>
        </div>
        <span class="grow"></span>
        <button class="switch" id="autoBtn" type="button" role="switch" aria-checked="false">
          <span>自动督促</span>
          <span class="track"><span class="knob"></span></span>
        </button>
        <button class="icon-btn" id="closeBtn" type="button" aria-label="收起面板">×</button>
      </div>
      <div class="modelbar">
        <label for="modelSel">小w 的模型</label>
        <select id="modelSel"></select>
      </div>
      <div class="body" id="body">
        <div class="empty" id="empty">
          <div class="radar" aria-hidden="true"><span></span><span></span><span></span><i>w</i></div>
          <p class="empty-title">一切正常</p>
          <p class="empty-sub">小w 正在看着全部会话。<br />中断、出错且无人等待的会话会出现在这里。</p>
        </div>
        <div class="list" id="list"></div>
        <div class="log" id="log"></div>
      </div>
      <div class="foot">只处理中断 / 出错且无人等待的会话 · 拖动小球可移位</div>
    </div>
    <button class="ball" id="ball" type="button" aria-label="小w 全局监控">
      <span class="halo" aria-hidden="true"></span>
      <span class="orb"><span class="orb-glyph">w</span></span>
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
const stats = document.getElementById("stats")!;
const empty = document.getElementById("empty")!;
const list = document.getElementById("list")!;
const logEl = document.getElementById("log")!;
const autoBtn = document.getElementById("autoBtn") as HTMLButtonElement;
const modelSel = document.getElementById("modelSel") as HTMLSelectElement;

function clock(at: number): string {
  return new Date(at).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
}

function render(): void {
  document.body.classList.toggle("light", state.theme === "light");
  const count = state.suggestions.length;
  const o = state.overview;

  stats.innerHTML = [
    { label: "运行", value: o.running, tone: "run" },
    { label: "等用户", value: o.waiting, tone: "wait" },
    { label: "中断", value: o.interrupted, tone: "warn" },
    { label: "出错", value: o.failed, tone: "bad" },
  ]
    .map(
      (item) =>
        `<span class="stat ${item.tone}${item.value > 0 ? " live" : ""}"><i></i>${item.label} <b>${item.value}</b></span>`,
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

  empty.style.display = count === 0 ? "flex" : "none";
  list.style.display = count === 0 ? "none" : "flex";
  list.innerHTML = state.suggestions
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

  if (count > 0) {
    // 有建议时把“最近动作”放在列表下方，避免和卡片抢注意力。
    logEl.innerHTML = state.log.length > 0 ? renderLog(state.log.slice(0, 5)) : "";
  } else {
    logEl.innerHTML = state.log.length > 0 ? renderLog(state.log.slice(0, 6)) : "";
  }
  logEl.style.display = state.log.length > 0 ? "block" : "none";
}

function renderLog(entries: MonitorStateView["log"]): string {
  return `
    <div class="log-head">最近动作</div>
    ${entries
      .map(
        (entry) => `
      <div class="log-entry${entry.tone === "error" ? " error" : ""}">
        <time>${clock(entry.at)}</time><span>${escapeHtml(entry.text)}</span>
      </div>`,
      )
      .join("")}`;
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
  const target = (event.target as HTMLElement).closest("button[data-act]") as HTMLButtonElement | null;
  if (!target) return;
  const holder = target.closest(".card") as HTMLElement | null;
  const sessionId = holder?.dataset.session ? decodeURIComponent(holder.dataset.session) : undefined;
  api?.action({ type: target.dataset.act, sessionId });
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

// 拖动小球（移动的是整个窗口）；位移不足 4px 视为点击。
// 位移按 rAF 合并后再 IPC：pointermove 频率可达 200Hz，逐个 setPosition
// 会让 Windows 窗口管理器过载（卡顿 + 残影）。
let rafId = 0;
let accumX = 0;
let accumY = 0;
let startX = 0;
let startY = 0;

function flushDrag(): void {
  rafId = 0;
  const stepX = Math.round(accumX);
  const stepY = Math.round(accumY);
  accumX -= stepX;
  accumY -= stepY;
  if (stepX !== 0 || stepY !== 0) api?.drag(stepX, stepY);
}

ball.addEventListener("pointerdown", (event) => {
  dragging = true;
  moved = false;
  startX = event.clientX;
  startY = event.clientY;
  lastX = event.clientX;
  lastY = event.clientY;
  accumX = 0;
  accumY = 0;
  ball.setPointerCapture(event.pointerId);
});
ball.addEventListener("pointermove", (event) => {
  if (!dragging) return;
  if (!moved) {
    if (Math.hypot(event.clientX - startX, event.clientY - startY) < 4) return;
    moved = true;
    // 面板展开时窗口是 416x620，拖动整块透明区域会成倍放大重绘/残影；拖动前先收起。
    if (expanded) setExpanded(false);
    shell.classList.add("dragging");
  }
  // 用 clientX/clientY（窗口内坐标）算增量，不用 screenX/screenY：
  // 窗口本身会被 moveBy 移走，screenX 等于“窗口位置 + clientX”，
  // 每帧会把自己移动的距离再算一遍，拖拽会越拖越快。
  accumX += event.clientX - lastX;
  accumY += event.clientY - lastY;
  lastX = event.clientX;
  lastY = event.clientY;
  if (!rafId) rafId = requestAnimationFrame(flushDrag);
});
ball.addEventListener("pointerup", (event) => {
  dragging = false;
  shell.classList.remove("dragging");
  ball.releasePointerCapture?.(event.pointerId);
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
  if (moved) flushDrag();
  else setExpanded(!expanded);
});
ball.addEventListener("pointercancel", () => {
  dragging = false;
  shell.classList.remove("dragging");
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
});

api?.onState((next) => {
  state = next;
  render();
});
render();
api?.ready();

/**
 * 小w 的桌面悬浮球（独立置顶窗口）。
 *
 * 这个页面跑在**独立 BrowserWindow** 里：透明、无边框、始终置顶、不进任务栏。
 * 它没有应用服务访问权——状态由主窗口渲染层经主进程转发，动作也转发回主窗口执行
 * （预加载暴露 `window.monitorBall`）。这样不需要第二个 host/CLI 进程。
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

root.innerHTML = `
  <div class="ball-wrap">
    <div class="panel" id="panel">
      <div class="head">
        <div>
          <div class="title">全局监控</div>
          <div class="ov" id="ov"></div>
        </div>
        <div class="grow"></div>
        <button class="chip" id="autoBtn" type="button"></button>
        <button class="close" id="closeBtn" type="button" aria-label="收起">×</button>
      </div>
      <div class="modelbar">
        <label for="modelSel">小w 的模型</label>
        <select id="modelSel"></select>
      </div>
      <div class="body" id="body"></div>
      <div class="foot">只碰"中断/出错且无人等待"的会话 · 拖动小球可移位</div>
    </div>
    <div class="ball" id="ball">小w<span class="badge" id="badge" style="display:none"></span></div>
  </div>
`;

const panel = document.getElementById("panel")!;
const ball = document.getElementById("ball")!;
const badge = document.getElementById("badge")!;
const ov = document.getElementById("ov")!;
const body = document.getElementById("body")!;
const autoBtn = document.getElementById("autoBtn") as HTMLButtonElement;
const modelSel = document.getElementById("modelSel") as HTMLSelectElement;

function render(): void {
  const count = state.suggestions.length;
  const o = state.overview;
  ov.textContent = `会话 ${o.total} · 运行 ${o.running} · 等用户 ${o.waiting} · 中断 ${o.interrupted} · 出错 ${o.failed}`;
  autoBtn.textContent = state.auto ? "自动督促：开" : "自动督促：关";
  autoBtn.className = `chip${state.auto ? " on" : ""}`;
  const options = [`<option value="">跟随当前会话</option>`]
    .concat(
      state.models.map(
        (item) => `<option value="${escapeHtml(item.value)}">${escapeHtml(item.label)}</option>`,
      ),
    )
    .join("");
  if (modelSel.innerHTML !== options) modelSel.innerHTML = options;
  modelSel.value = state.model;
  ball.className = `ball${count > 0 ? " warn" : ""}`;
  badge.style.display = count > 0 ? "flex" : "none";
  badge.textContent = count > 9 ? "9+" : String(count);

  if (count === 0) {
    body.innerHTML = `<div class="empty">小w 正在看着全部会话。<br>中断、出错且无人等待的会话会出现在这里。</div>`;
    return;
  }
  body.innerHTML = state.suggestions
    .map(
      (item) => `
    <div class="item" data-session="${encodeURIComponent(item.sessionId)}">
      <div class="item-title">${escapeHtml(item.title ?? item.sessionId)}</div>
      <div class="item-ev">${escapeHtml(item.evidence)}</div>
      <div class="row">
        <button class="btn" data-act="open" type="button">打开</button>
        <button class="btn primary" data-act="nudge" type="button">立即催跑</button>
        <button class="btn ghost" data-act="dismiss" type="button">忽略</button>
      </div>
    </div>`,
    )
    .join("");
  if (state.log.length > 0) {
    body.innerHTML += `<div class="log">${state.log
      .map(
        (entry) =>
          `<div style="${entry.tone === "error" ? "color:#e07a7a" : ""}">${new Date(entry.at).toLocaleTimeString()} · ${escapeHtml(entry.text)}</div>`,
      )
      .join("")}</div>`;
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

function setExpanded(next: boolean): void {
  expanded = next;
  panel.classList.toggle("open", expanded);
  api?.setExpanded(expanded);
}

body.addEventListener("click", (event) => {
  const target = (event.target as HTMLElement).closest("button[data-act]") as HTMLButtonElement | null;
  if (!target) return;
  const holder = target.closest(".item") as HTMLElement | null;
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

// 拖动小球（移动的是整个窗口）；位移不足 4px 视为点击
ball.addEventListener("pointerdown", (event) => {
  dragging = true;
  moved = false;
  lastX = event.clientX;
  lastY = event.clientY;
  ball.setPointerCapture(event.pointerId);
});
ball.addEventListener("pointermove", (event) => {
  if (!dragging) return;
  // 用 clientX/clientY（窗口内坐标）算增量，不用 screenX/screenY：
  // 窗口本身会被 moveBy 移走，screenX 等于“窗口位置 + clientX”，
  // 每帧会把自己移动的距离再算一遍，拖拽会越拖越快。
  const dx = event.clientX - lastX;
  const dy = event.clientY - lastY;
  if (!moved && Math.hypot(dx, dy) < 4) return;
  moved = true;
  lastX = event.clientX;
  lastY = event.clientY;
  api?.drag(dx, dy);
});
ball.addEventListener("pointerup", (event) => {
  dragging = false;
  ball.releasePointerCapture?.(event.pointerId);
  if (!moved) setExpanded(!expanded);
});

api?.onState((next) => {
  state = next;
  render();
});
render();
api?.ready();

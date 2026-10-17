/**
 * 小w 桌面悬浮球窗口：透明、无边框、始终置顶、不进任务栏。
 *
 * 与 `cuaPermissionDragPanel` 同一套窗口范式（那边解决过"压过系统设置窗口"的层级问题）：
 *   frame:false + transparent + alwaysOnTop("screen-saver") + skipTaskbar。
 *
 * 它不启动自己的 host/CLI：状态由主窗口渲染层经 main 转发，动作也原路转发回去执行。
 */
import { ipcMain } from "electron";
import type { BrowserWindow, Display, Rectangle } from "electron";

const COLLAPSED = { width: 56, height: 56 };
const EXPANDED = { width: 416, height: 620 };
const CHANNELS = {
  ready: "monitor-ball:ready",
  pushState: "monitor-ball:push-state",
  state: "monitor-ball:state",
  action: "monitor-ball:action",
  actionForward: "monitor-ball:action-forward",
  drag: "monitor-ball:drag",
  expand: "monitor-ball:expand",
} as const;

export interface MonitorBallWindowHandle {
  pushState(state: unknown): void;
  destroy(): void;
}

export interface CreateMonitorBallWindowDeps {
  BrowserWindow: typeof BrowserWindow;
  preloadPath: string;
  rendererDir: string;
  rendererDevUrl?: string | undefined;
  /** 主窗口把动作转回来执行（投递/忽略/打开会话/切换自动） */
  forwardAction: (action: unknown) => void;
  isPackaged: boolean;
  workArea: Rectangle;
}

export function createMonitorBallWindow(
  deps: CreateMonitorBallWindowDeps,
): MonitorBallWindowHandle {
  const startX = Math.round(deps.workArea.x + (deps.workArea.width - COLLAPSED.width) / 2);
  const startY = deps.workArea.y + 12;
  const win = new deps.BrowserWindow({
    x: startX,
    y: startY,
    width: COLLAPSED.width,
    height: COLLAPSED.height,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    // 不抢焦点：面板只有按钮，没有键盘输入；避免点球时把用户正在打字的窗口踢到后台。
    focusable: false,
    show: false,
    webPreferences: {
      preload: deps.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (!deps.isPackaged && deps.rendererDevUrl) {
    void win.loadURL(`${deps.rendererDevUrl}/monitor-ball.html`);
  } else {
    void win.loadFile(`${deps.rendererDir}/monitor-ball.html`);
  }

  win.once("ready-to-show", () => {
    win.showInactive();
    win.setAlwaysOnTop(true, "screen-saver");
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  });

  let expanded = false;
  let lastState: unknown = null;

  const moveBy = (dx: number, dy: number): void => {
    if (win.isDestroyed()) return;
    const bounds = win.getBounds();
    win.setPosition(bounds.x + Math.round(dx), bounds.y + Math.round(dy));
  };

  const setExpanded = (next: boolean): void => {
    if (win.isDestroyed() || expanded === next) return;
    expanded = next;
    const bounds = win.getBounds();
    const size = expanded ? EXPANDED : COLLAPSED;
    // 展开时若下方放不下，把窗口上移（球保持可见，面板整体仍在屏幕内）。
    const maxY = deps.workArea.y + deps.workArea.height - size.height;
    const y = Math.min(Math.max(deps.workArea.y, bounds.y), Math.max(deps.workArea.y, maxY));
    win.setBounds({ x: bounds.x, y, width: size.width, height: size.height });
  };

  ipcMain.on(CHANNELS.ready, () => {
    if (lastState !== null && !win.isDestroyed()) win.webContents.send(CHANNELS.state, lastState);
  });
  ipcMain.on(CHANNELS.pushState, (_event, state: unknown) => {
    lastState = state;
    if (!win.isDestroyed()) win.webContents.send(CHANNELS.state, state);
  });
  ipcMain.on(CHANNELS.action, (_event, action: unknown) => deps.forwardAction(action));
  ipcMain.on(CHANNELS.drag, (_event, delta: { dx?: unknown; dy?: unknown }) => {
    if (typeof delta?.dx === "number" && typeof delta?.dy === "number") moveBy(delta.dx, delta.dy);
  });
  ipcMain.on(CHANNELS.expand, (_event, value: unknown) => setExpanded(value === true));

  return {
    pushState(state: unknown) {
      lastState = state;
      if (!win.isDestroyed()) win.webContents.send(CHANNELS.state, state);
    },
    destroy() {
      if (!win.isDestroyed()) win.destroy();
    },
  };
}

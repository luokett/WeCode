/**
 * 小w 桌面悬浮球窗口：透明、无边框、始终置顶、不进任务栏。
 *
 * 与 `cuaPermissionDragPanel` 同一套窗口范式（那边解决过"压过系统设置窗口"的层级问题）：
 *   frame:false + transparent + alwaysOnTop("screen-saver") + skipTaskbar。
 *
 * 它不启动自己的 host/CLI：状态由主窗口渲染层经 main 转发，动作也原路转发回去执行。
 */
import { ipcMain, screen } from "electron";
import type { BrowserWindow, Rectangle } from "electron";

// 球本身 56px，窗口四周留 12px 透明边：辉光、角标、投影都需要窗口内的空间，
// 否则会被窗口边界裁成方块（透明窗口的"裁剪"是硬切，非常显眼）。
const BALL_INSET = 12;
const COLLAPSED = { width: 56 + BALL_INSET * 2, height: 56 + BALL_INSET * 2 };
const EXPANDED = { width: COLLAPSED.width + 400 - 56, height: 632 };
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
  const startY = deps.workArea.y + 4;
  const win = new deps.BrowserWindow({
    x: startX,
    y: startY,
    width: COLLAPSED.width,
    height: COLLAPSED.height,
    frame: false,
    transparent: true,
    // 显式声明全透明背景：缺省值在部分 Windows/显卡组合下会被当成不透明黑底。
    backgroundColor: "#00000000",
    hasShadow: false,
    // 关掉 DWM 圆角和系统窗口动画：透明窗口移动/缩放时，这两项最容易留下拖影帧。
    roundedCorners: false,
    thickFrame: false,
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
      // 悬浮球永远不聚焦，Chromium 会把“未聚焦”当成可节流条件；
      // 关掉后台节流，拖动/动画才能稳定跑满帧。
      backgroundThrottling: false,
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

  /** 把窗口夹到落点所在显示器的工作区，避免拖出屏幕后抓不回来。 */
  const clampToWorkArea = (x: number, y: number, width: number, height: number) => {
    const area = screen.getDisplayNearestPoint({
      x: Math.round(x + width / 2),
      y: Math.round(y + height / 2),
    }).workArea;
    return {
      x: Math.min(Math.max(area.x, x), Math.max(area.x, area.x + area.width - width)),
      y: Math.min(Math.max(area.y, y), Math.max(area.y, area.y + area.height - height)),
    };
  };

  const moveBy = (dx: number, dy: number): void => {
    if (win.isDestroyed()) return;
    const bounds = win.getBounds();
    const next = clampToWorkArea(
      bounds.x + Math.round(dx),
      bounds.y + Math.round(dy),
      bounds.width,
      bounds.height,
    );
    win.setPosition(next.x, next.y);
  };

  const setExpanded = (next: boolean): void => {
    if (win.isDestroyed() || expanded === next) return;
    expanded = next;
    const bounds = win.getBounds();
    const size = expanded ? EXPANDED : COLLAPSED;
    // 展开时把整个窗口夹回工作区：下方放不下就上移，右侧放不下就左移，
    // 否则面板会被屏幕边缘裁掉。
    const pos = clampToWorkArea(bounds.x, bounds.y, size.width, size.height);
    win.setBounds({ x: pos.x, y: pos.y, width: size.width, height: size.height });
    // 展开后允许激活：面板里的原生 <select> 下拉需要窗口可聚焦；收起后恢复“不抢焦点”。
    win.setFocusable(expanded);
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

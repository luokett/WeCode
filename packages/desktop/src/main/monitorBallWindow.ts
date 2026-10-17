/**
 * 小w 桌面悬浮球窗口：透明、无边框、始终置顶、不进任务栏。
 *
 * 与 `cuaPermissionDragPanel` 同一套窗口范式（那边解决过"压过系统设置窗口"的层级问题）：
 *   frame:false + transparent + alwaysOnTop("screen-saver") + skipTaskbar。
 *
 * 它不启动自己的 host/CLI：状态由主窗口渲染层经 main 转发，动作也原路转发回去执行。
 */
import { app, ipcMain, screen } from "electron";
import type { BrowserWindow, Rectangle } from "electron";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** 悬浮球位置跨启动记忆（只存 x/y，损坏或越界都回落到默认位置）。 */
function readStoredPosition(): { x: number; y: number } | null {
  try {
    const raw = JSON.parse(
      readFileSync(join(app.getPath("userData"), "monitor-ball-position.json"), "utf8"),
    ) as Partial<{ x: number; y: number }>;
    if (typeof raw.x !== "number" || typeof raw.y !== "number") return null;
    if (!Number.isFinite(raw.x) || !Number.isFinite(raw.y)) return null;
    return { x: Math.round(raw.x), y: Math.round(raw.y) };
  } catch {
    return null;
  }
}

function writeStoredPosition(x: number, y: number): void {
  try {
    writeFileSync(
      join(app.getPath("userData"), "monitor-ball-position.json"),
      JSON.stringify({ x: Math.round(x), y: Math.round(y) }),
    );
  } catch {
    // 位置记忆失败不影响使用。
  }
}

// 收起态是贴顶胶囊（112×32），窗口四周留 10px 透明边给投影和悬停描边。
// 展开时窗口向左右对称生长，胶囊保持屏幕位置不动，面板从胶囊下方展开。
const CAPSULE = { width: 96, height: 28 };
const CAPSULE_TOP = 8;
const INSET = 10;
const COLLAPSED = { width: CAPSULE.width + INSET * 2, height: CAPSULE.height + INSET * 2 };
const EXPANDED = { width: 420, height: 600 };
const EXPAND_DELTA_X = Math.round((EXPANDED.width - COLLAPSED.width) / 2);
const CHANNELS = {
  ready: "monitor-ball:ready",
  pushState: "monitor-ball:push-state",
  state: "monitor-ball:state",
  action: "monitor-ball:action",
  actionForward: "monitor-ball:action-forward",
  dragStart: "monitor-ball:drag-start",
  dragEnd: "monitor-ball:drag-end",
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
  // 上次拖动的位置优先；窗口被拔掉/分辨率变化时夹回当前显示器工作区。
  const stored = readStoredPosition();
  const defaultX = Math.round(deps.workArea.x + (deps.workArea.width - COLLAPSED.width) / 2);
  const defaultY = deps.workArea.y + 4;
  let startX = defaultX;
  let startY = defaultY;
  if (stored) {
    const area = screen.getDisplayNearestPoint({
      x: stored.x + Math.round(COLLAPSED.width / 2),
      y: stored.y + Math.round(COLLAPSED.height / 2),
    }).workArea;
    startX = Math.min(Math.max(area.x, stored.x), Math.max(area.x, area.x + area.width - COLLAPSED.width));
    startY = Math.min(Math.max(area.y, stored.y), Math.max(area.y, area.y + area.height - COLLAPSED.height));
  }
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
  /** 展开前胶囊的屏幕位置：靠近屏幕底部时展开会被夹上去，收起时要回到原位。 */
  let expandAnchor: { capsuleX: number; capsuleY: number } | null = null;
  let draggedWhileExpanded = false;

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

  /**
   * 拖拽由主进程轮询光标驱动，而不是渲染层 pointermove。
   * 原因：窗口移动会改变光标相对窗口的坐标；一旦某一帧窗口落后，
   * 光标就离开窗口，Windows 不再派发 mousemove，窗口永远追不上（表现为拖一半断掉）。
   * 主进程直接读屏幕光标位置，天然自愈。
   */
  let dragTimer: NodeJS.Timeout | null = null;
  let dragGuard: NodeJS.Timeout | null = null;
  let dragOrigin: {
    offsetX: number;
    offsetY: number;
    startX: number;
    startY: number;
    moved: boolean;
    windowX: number;
    windowY: number;
    width: number;
    height: number;
    area: Rectangle;
  } | null = null;

  const stopDrag = (): void => {
    const shouldPersist = dragOrigin?.moved === true;
    if (dragTimer) {
      clearInterval(dragTimer);
      dragTimer = null;
    }
    if (dragGuard) {
      clearTimeout(dragGuard);
      dragGuard = null;
    }
    dragOrigin = null;
    if (shouldPersist && !win.isDestroyed()) {
      const bounds = win.getBounds();
      // 统一按“收起态窗口原点”存：展开态窗口比收起态左右各多 EXPAND_DELTA_X。
      writeStoredPosition(bounds.x + (expanded ? EXPAND_DELTA_X : 0), bounds.y);
    }
  };

  const tickDrag = (): void => {
    if (!dragOrigin || win.isDestroyed()) {
      stopDrag();
      return;
    }
    const cursor = screen.getCursorScreenPoint();
    // 4px 以内视为点击，避免按下时的手抖把球挪走。
    if (!dragOrigin.moved) {
      if (Math.hypot(cursor.x - dragOrigin.startX, cursor.y - dragOrigin.startY) < 4) return;
      dragOrigin.moved = true;
      if (expanded) draggedWhileExpanded = true;
    }
    // 拖动期间窗口尺寸不会变：显示器范围和窗口位置都在开始时缓存，
    // 每 8ms 只做一次光标读取 + 一次 setPosition，减少主进程往返。
    const maxX = dragOrigin.area.x + dragOrigin.area.width - dragOrigin.width;
    const maxY = dragOrigin.area.y + dragOrigin.area.height - dragOrigin.height;
    const nextX = Math.min(Math.max(dragOrigin.area.x, cursor.x - dragOrigin.offsetX), Math.max(dragOrigin.area.x, maxX));
    const nextY = Math.min(Math.max(dragOrigin.area.y, cursor.y - dragOrigin.offsetY), Math.max(dragOrigin.area.y, maxY));
    if (nextX !== dragOrigin.windowX || nextY !== dragOrigin.windowY) {
      dragOrigin.windowX = nextX;
      dragOrigin.windowY = nextY;
      win.setPosition(nextX, nextY);
    }
  };

  const setExpanded = (next: boolean): void => {
    if (win.isDestroyed() || expanded === next) return;
    const bounds = win.getBounds();
    if (next) {
      // 记住胶囊当前屏幕位置；展开时窗口可能因贴底被夹上去，收起时按锚点还原。
      expandAnchor = {
        capsuleX: bounds.x + Math.round(bounds.width / 2),
        capsuleY: bounds.y + CAPSULE_TOP,
      };
      draggedWhileExpanded = false;
      // 先放开焦点限制再改尺寸，Windows 窗口样式切换和 resize 不在同一帧里挤着做。
      win.setFocusable(true);
    }
    expanded = next;
    const size = expanded ? EXPANDED : COLLAPSED;
    // 窗口向左右对称生长/收缩，胶囊在屏幕上的位置保持不变。
    const restoreAnchor = !expanded && !draggedWhileExpanded ? expandAnchor : null;
    const targetX = restoreAnchor
      ? restoreAnchor.capsuleX - Math.round(COLLAPSED.width / 2)
      : bounds.x + (expanded ? -EXPAND_DELTA_X : EXPAND_DELTA_X);
    const targetY = restoreAnchor ? restoreAnchor.capsuleY - CAPSULE_TOP : bounds.y;
    // 再把整个窗口夹回工作区：下方放不下就上移，左右放不下就平移，避免面板被裁掉。
    const pos = clampToWorkArea(targetX, targetY, size.width, size.height);
    win.setBounds({ x: pos.x, y: pos.y, width: size.width, height: size.height });
    // 收起后恢复“不抢焦点”。
    if (!expanded) {
      win.setFocusable(false);
      expandAnchor = null;
      draggedWhileExpanded = false;
    }
  };

  ipcMain.on(CHANNELS.ready, () => {
    if (lastState !== null && !win.isDestroyed()) win.webContents.send(CHANNELS.state, lastState);
  });
  ipcMain.on(CHANNELS.pushState, (_event, state: unknown) => {
    lastState = state;
    if (!win.isDestroyed()) win.webContents.send(CHANNELS.state, state);
  });
  ipcMain.on(CHANNELS.action, (_event, action: unknown) => deps.forwardAction(action));
  ipcMain.on(CHANNELS.dragStart, () => {
    if (win.isDestroyed()) return;
    stopDrag();
    const cursor = screen.getCursorScreenPoint();
    const bounds = win.getBounds();
    const area = screen.getDisplayNearestPoint({
      x: bounds.x + Math.round(bounds.width / 2),
      y: bounds.y + Math.round(bounds.height / 2),
    }).workArea;
    dragOrigin = {
      offsetX: cursor.x - bounds.x,
      offsetY: cursor.y - bounds.y,
      startX: cursor.x,
      startY: cursor.y,
      moved: false,
      windowX: bounds.x,
      windowY: bounds.y,
      width: bounds.width,
      height: bounds.height,
      area,
    };
    // 8ms 轮询：比 60Hz 更早拿到光标变化，移动更跟手；只在位置真的变化时才 setPosition。
    dragTimer = setInterval(tickDrag, 8);
    dragTimer.unref?.();
    // 若 pointerup 因任何原因没送达，30s 后自动停，避免球自己跑。
    dragGuard = setTimeout(stopDrag, 30_000);
    dragGuard.unref?.();
  });
  ipcMain.on(CHANNELS.dragEnd, () => stopDrag());
  win.once("closed", stopDrag);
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

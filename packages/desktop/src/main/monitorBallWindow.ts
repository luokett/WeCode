/**
 * moni 桌面胶囊窗口：透明、无边框、始终置顶、不进任务栏。
 *
 * 收起态是一条较短的胶囊；点开后向两侧展开成面板宽度并向下长高。
 * 右缘可以拖动改面板长度（宽度跨启动记忆），胶囊上带 app 同款 W 水印。
 * 只保留悬浮/隐藏两种状态：隐藏时窗口直接 hide，不占桌面、不接点击。
 *
 * 拖拽/改宽都由主进程轮询系统光标驱动，不依赖渲染层 pointermove：
 * 窗口移动会让光标相对窗口的坐标变化，事件一旦断流窗口就追不上。
 */
import { app, BrowserWindow, ipcMain, screen } from "electron";
import type { Rectangle } from "electron";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** moni 的会话专用工作区（侧栏里是独立项目），提前建好目录避免首次提问失败。 */
function ensureMoniWorkspace(): void {
  try {
    mkdirSync(join(app.getPath("home"), ".wecode", "workspace", "moni"), { recursive: true });
  } catch {
    // 建不出来时渲染层会回落到当前工作区。
  }
}

const INSET = 10;
const CAPSULE_TOP = 8;
const CAPSULE_HEIGHT = 36;
const PANEL_HEIGHT = 540;
// 面板顶边与胶囊底边相接：展开时胶囊像被拉长成整块面板，而不是球下面另挂一张卡。
const PANEL_TOP = CAPSULE_TOP + CAPSULE_HEIGHT; // 44
const COLLAPSED_HEIGHT = CAPSULE_TOP + CAPSULE_HEIGHT + 12; // 56
const EXPANDED_HEIGHT = PANEL_TOP + PANEL_HEIGHT + 10; // 594
const WINDOW_PAD = INSET * 2;
const DEFAULT_CONTENT_WIDTH = 400;
/** 收起态胶囊的内容宽度：比面板窄，悬浮时不占太长一条。 */
const COLLAPSED_CONTENT_WIDTH = 264;
const MIN_CONTENT_WIDTH = 300;
const MAX_CONTENT_WIDTH = 560;
const CHANNELS = {
  ready: "monitor-ball:ready",
  pushState: "monitor-ball:push-state",
  state: "monitor-ball:state",
  action: "monitor-ball:action",
  actionForward: "monitor-ball:action-forward",
  dragStart: "monitor-ball:drag-start",
  dragEnd: "monitor-ball:drag-end",
  resizeStart: "monitor-ball:resize-start",
  resizeEnd: "monitor-ball:resize-end",
  expand: "monitor-ball:expand",
  getVisible: "monitor-ball:get-visible",
  setVisible: "monitor-ball:set-visible",
} as const;

function readStoredVisible(): boolean {
  try {
    const raw = JSON.parse(
      readFileSync(join(app.getPath("userData"), "monitor-ball-visible.json"), "utf8"),
    ) as { visible?: unknown };
    // 默认关闭：只有用户明确打开过才显示悬浮球。
    return raw.visible === true;
  } catch {
    return false;
  }
}

function writeStoredVisible(visible: boolean): void {
  try {
    writeFileSync(
      join(app.getPath("userData"), "monitor-ball-visible.json"),
      JSON.stringify({ visible }),
    );
  } catch {
    // 记忆失败不影响使用。
  }
}

interface StoredPosition {
  x: number;
  y: number;
  width?: number;
}

/** 胶囊位置/宽度跨启动记忆（损坏或越界都回落到默认值）。 */
function readStoredPosition(): StoredPosition | null {
  try {
    const raw = JSON.parse(
      readFileSync(join(app.getPath("userData"), "monitor-ball-position.json"), "utf8"),
    ) as Partial<StoredPosition>;
    if (typeof raw.x !== "number" || typeof raw.y !== "number") return null;
    if (!Number.isFinite(raw.x) || !Number.isFinite(raw.y)) return null;
    const width =
      typeof raw.width === "number" && Number.isFinite(raw.width)
        ? Math.round(raw.width)
        : undefined;
    return { x: Math.round(raw.x), y: Math.round(raw.y), ...(width ? { width } : {}) };
  } catch {
    return null;
  }
}

function writeStoredPosition(position: StoredPosition): void {
  try {
    writeFileSync(
      join(app.getPath("userData"), "monitor-ball-position.json"),
      JSON.stringify({
        x: Math.round(position.x),
        y: Math.round(position.y),
        ...(position.width ? { width: Math.round(position.width) } : {}),
      }),
    );
  } catch {
    // 记忆失败不影响使用。
  }
}

export interface MonitorBallWindowHandle {
  pushState(state: unknown): void;
  destroy(): void;
}

export interface CreateMonitorBallWindowDeps {
  BrowserWindow: typeof BrowserWindow;
  preloadPath: string;
  rendererDir: string;
  rendererDevUrl?: string | undefined;
  /** 主窗口把动作转回来执行（投递/忽略/打开会话/切换自动/显示隐藏） */
  forwardAction: (action: unknown) => void;
  isPackaged: boolean;
  workArea: Rectangle;
}

export function createMonitorBallWindow(
  deps: CreateMonitorBallWindowDeps,
): MonitorBallWindowHandle {
  ensureMoniWorkspace();
  const stored = readStoredPosition();
  let panelContentWidth = Math.min(
    Math.max(MIN_CONTENT_WIDTH, stored?.width ?? DEFAULT_CONTENT_WIDTH),
    MAX_CONTENT_WIDTH,
  );
  const collapsedWindowWidth = COLLAPSED_CONTENT_WIDTH + WINDOW_PAD;
  const initialWindowWidth = collapsedWindowWidth;
  const defaultX = Math.round(deps.workArea.x + (deps.workArea.width - initialWindowWidth) / 2);
  const defaultY = deps.workArea.y + 4;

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

  const initial = stored
    ? clampToWorkArea(stored.x, stored.y, initialWindowWidth, COLLAPSED_HEIGHT)
    : { x: defaultX, y: defaultY };

  const win = new deps.BrowserWindow({
    x: initial.x,
    y: initial.y,
    width: initialWindowWidth,
    height: COLLAPSED_HEIGHT,
    // 工具窗口：从任务栏和 Alt+Tab 中排除，任务栏悬停预览也不会把它当成独立页面。
    type: "toolbar",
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
    // 不抢焦点：展开面板时才允许激活（输入框/原生下拉需要）。
    focusable: false,
    show: false,
    webPreferences: {
      preload: deps.preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      // 悬浮窗永远不聚焦，Chromium 会把“未聚焦”当成可节流条件。
      backgroundThrottling: false,
    },
  });

  if (!deps.isPackaged && deps.rendererDevUrl) {
    void win.loadURL(`${deps.rendererDevUrl}/monitor-ball.html`);
  } else {
    void win.loadFile(`${deps.rendererDir}/monitor-ball.html`);
  }

  let visible = readStoredVisible();
  win.once("ready-to-show", () => {
    win.setAlwaysOnTop(true, "screen-saver");
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    if (visible) win.showInactive();
  });

  let expanded = false;
  let lastState: unknown = null;
  /** 展开前窗口的 y：贴近屏幕底部时展开会被夹上去，收起要回到原位。 */
  let expandAnchorY: number | null = null;
  let draggedWhileExpanded = false;

  // ── 拖动：主进程轮询光标 ─────────────────────────────────────────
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

  const persistPosition = (): void => {
    if (win.isDestroyed()) return;
    const bounds = win.getBounds();
    // 收起态也要记住面板宽度，不能被 264px 的胶囊宽度覆盖。
    if (expanded) {
      panelContentWidth = Math.min(
        Math.max(MIN_CONTENT_WIDTH, bounds.width - WINDOW_PAD),
        MAX_CONTENT_WIDTH,
      );
    }
    // 统一存收起态的左边缘：下次启动胶囊出现在同一位置，展开时再以它为居中基准。
    const collapsedX = expanded
      ? Math.round(bounds.x + (bounds.width - collapsedWindowWidth) / 2)
      : bounds.x;
    writeStoredPosition({ x: collapsedX, y: bounds.y, width: panelContentWidth });
  };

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
    if (shouldPersist) persistPosition();
  };

  const tickDrag = (): void => {
    if (!dragOrigin || win.isDestroyed()) {
      stopDrag();
      return;
    }
    const cursor = screen.getCursorScreenPoint();
    // 4px 以内视为点击，避免按下时的手抖把胶囊挪走。
    if (!dragOrigin.moved) {
      if (Math.hypot(cursor.x - dragOrigin.startX, cursor.y - dragOrigin.startY) < 4) return;
      dragOrigin.moved = true;
      if (expanded) draggedWhileExpanded = true;
    }
    const maxX = dragOrigin.area.x + dragOrigin.area.width - dragOrigin.width;
    const maxY = dragOrigin.area.y + dragOrigin.area.height - dragOrigin.height;
    const nextX = Math.min(
      Math.max(dragOrigin.area.x, cursor.x - dragOrigin.offsetX),
      Math.max(dragOrigin.area.x, maxX),
    );
    const nextY = Math.min(
      Math.max(dragOrigin.area.y, cursor.y - dragOrigin.offsetY),
      Math.max(dragOrigin.area.y, maxY),
    );
    if (nextX !== dragOrigin.windowX || nextY !== dragOrigin.windowY) {
      dragOrigin.windowX = nextX;
      dragOrigin.windowY = nextY;
      win.setPosition(nextX, nextY);
    }
  };

  // ── 改宽：主进程轮询光标，左边缘固定，右边缘跟随 ────────────────
  let resizeTimer: NodeJS.Timeout | null = null;
  let resizeGuard: NodeJS.Timeout | null = null;
  let resizeOrigin: {
    startCursorX: number;
    startWidth: number;
    width: number;
    windowX: number;
    windowY: number;
    height: number;
    area: Rectangle;
  } | null = null;

  const stopResize = (): void => {
    if (resizeTimer) {
      clearInterval(resizeTimer);
      resizeTimer = null;
    }
    if (resizeGuard) {
      clearTimeout(resizeGuard);
      resizeGuard = null;
    }
    resizeOrigin = null;
  };

  const tickResize = (): void => {
    if (!resizeOrigin || win.isDestroyed()) {
      stopResize();
      return;
    }
    const cursor = screen.getCursorScreenPoint();
    const rawWidth =
      resizeOrigin.startWidth + (cursor.x - resizeOrigin.startCursorX);
    const maxOnScreen = resizeOrigin.area.x + resizeOrigin.area.width - resizeOrigin.windowX;
    const nextWidth = Math.min(
      Math.max(MIN_CONTENT_WIDTH + WINDOW_PAD, Math.round(rawWidth)),
      Math.min(MAX_CONTENT_WIDTH + WINDOW_PAD, Math.max(MIN_CONTENT_WIDTH + WINDOW_PAD, maxOnScreen)),
    );
    if (nextWidth !== resizeOrigin.width) {
      resizeOrigin.width = nextWidth;
      win.setBounds({
        x: resizeOrigin.windowX,
        y: resizeOrigin.windowY,
        width: nextWidth,
        height: resizeOrigin.height,
      });
    }
  };

  // ── 展开/收起：宽度用 160ms 缓动跟面板动画同步，避免长度瞬间跳变 ──
  let widthAnimationTimer: NodeJS.Timeout | null = null;
  const stopWidthAnimation = (): void => {
    if (widthAnimationTimer) {
      clearInterval(widthAnimationTimer);
      widthAnimationTimer = null;
    }
  };
  const animateWidth = (
    targetX: number,
    targetY: number,
    targetWidth: number,
    height: number,
  ): void => {
    stopWidthAnimation();
    const start = win.getBounds();
    const startAt = Date.now();
    const duration = 160;
    const tick = (): void => {
      if (win.isDestroyed()) {
        stopWidthAnimation();
        return;
      }
      const t = Math.min(1, (Date.now() - startAt) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      win.setBounds({
        x: Math.round(start.x + (targetX - start.x) * eased),
        y: targetY,
        width: Math.round(start.width + (targetWidth - start.width) * eased),
        height,
      });
      if (t >= 1) stopWidthAnimation();
    };
    tick();
    widthAnimationTimer = setInterval(tick, 8);
    widthAnimationTimer.unref?.();
  };

  let heightShrinkTimer: NodeJS.Timeout | null = null;
  const stopHeightShrink = (): void => {
    if (heightShrinkTimer) {
      clearTimeout(heightShrinkTimer);
      heightShrinkTimer = null;
    }
  };

  const setExpanded = (next: boolean): void => {
    if (win.isDestroyed() || expanded === next) return;
    const bounds = win.getBounds();
    if (next) {
      expandAnchorY = bounds.y;
      draggedWhileExpanded = false;
      // 先放开焦点限制再改尺寸，窗口样式切换和 resize 不在同一帧挤着做。
      win.setFocusable(true);
    }
    expanded = next;
    const width = expanded
      ? panelContentWidth + WINDOW_PAD
      : COLLAPSED_CONTENT_WIDTH + WINDOW_PAD;
    const centerX = bounds.x + bounds.width / 2;
    const targetY =
      !expanded && !draggedWhileExpanded && expandAnchorY !== null ? expandAnchorY : bounds.y;
    const pos = clampToWorkArea(
      Math.round(centerX - width / 2),
      targetY,
      width,
      expanded ? EXPANDED_HEIGHT : COLLAPSED_HEIGHT,
    );
    if (expanded) {
      stopHeightShrink();
      animateWidth(pos.x, pos.y, width, EXPANDED_HEIGHT);
    } else {
      // 宽度和面板收拢同时开始；高度等面板收拢完再缩，避免把内容裁掉。
      animateWidth(pos.x, pos.y, width, Math.max(bounds.height, COLLAPSED_HEIGHT));
      stopHeightShrink();
      heightShrinkTimer = setTimeout(() => {
        heightShrinkTimer = null;
        if (win.isDestroyed() || expanded) return;
        const current = win.getBounds();
        win.setBounds({
          x: current.x,
          y: pos.y,
          width: current.width,
          height: COLLAPSED_HEIGHT,
        });
      }, 190);
      heightShrinkTimer.unref?.();
      win.setFocusable(false);
      expandAnchorY = null;
      draggedWhileExpanded = false;
    }
  };

  /** 悬浮/隐藏：隐藏时直接 hide，桌面和其他窗口都点不到。 */
  const setVisible = (next: boolean): void => {
    visible = next;
    writeStoredVisible(next);
    // 侧栏的眼睛图标与面板隐藏按钮保持同步。
    for (const candidate of BrowserWindow.getAllWindows()) {
      if (!candidate.isDestroyed()) {
        candidate.webContents.send("monitor-ball:visibility-changed", next);
      }
    }
    if (win.isDestroyed()) return;
    if (next) {
      // 重新显示统一回到短胶囊：隐藏前的展开态不带回来，避免显示后状态错位。
      if (expanded) {
        stopWidthAnimation();
        stopHeightShrink();
        expanded = false;
        const bounds = win.getBounds();
        const width = COLLAPSED_CONTENT_WIDTH + WINDOW_PAD;
        const pos = clampToWorkArea(
          Math.round(bounds.x + (bounds.width - width) / 2),
          bounds.y,
          width,
          COLLAPSED_HEIGHT,
        );
        win.setBounds({ x: pos.x, y: pos.y, width, height: COLLAPSED_HEIGHT });
        win.setFocusable(false);
        expandAnchorY = null;
        draggedWhileExpanded = false;
      }
      win.setAlwaysOnTop(true, "screen-saver");
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      if (!win.isVisible()) win.showInactive();
      return;
    }
    win.hide();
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
    stopResize();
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
    // 8ms 轮询：比 60Hz 更早拿到光标变化，移动更跟手；只在位置变化时 setPosition。
    dragTimer = setInterval(tickDrag, 8);
    dragTimer.unref?.();
    // pointerup 没送达时 30s 自动停，避免胶囊自己跑。
    dragGuard = setTimeout(stopDrag, 30_000);
    dragGuard.unref?.();
  });
  ipcMain.on(CHANNELS.dragEnd, () => stopDrag());

  ipcMain.on(CHANNELS.resizeStart, () => {
    if (win.isDestroyed()) return;
    stopDrag();
    stopResize();
    const cursor = screen.getCursorScreenPoint();
    const bounds = win.getBounds();
    const area = screen.getDisplayNearestPoint({
      x: bounds.x + Math.round(bounds.width / 2),
      y: bounds.y + Math.round(bounds.height / 2),
    }).workArea;
    resizeOrigin = {
      startCursorX: cursor.x,
      startWidth: bounds.width,
      width: bounds.width,
      windowX: bounds.x,
      windowY: bounds.y,
      height: bounds.height,
      area,
    };
    resizeTimer = setInterval(tickResize, 8);
    resizeTimer.unref?.();
    resizeGuard = setTimeout(stopResize, 30_000);
    resizeGuard.unref?.();
  });
  ipcMain.on(CHANNELS.resizeEnd, () => {
    const resized = resizeOrigin !== null;
    stopResize();
    if (resized) persistPosition();
  });

  ipcMain.removeHandler(CHANNELS.getVisible);
  ipcMain.handle(CHANNELS.getVisible, () => visible);
  ipcMain.removeHandler(CHANNELS.setVisible);
  ipcMain.handle(CHANNELS.setVisible, (_event, value: unknown) => {
    if (typeof value === "boolean") setVisible(value);
  });

  ipcMain.on(CHANNELS.expand, (_event, value: unknown) => setExpanded(value === true));
  ipcMain.removeHandler("monitor-ball:get-expanded");
  ipcMain.handle("monitor-ball:get-expanded", () => expanded);
  win.once("closed", () => {
    stopWidthAnimation();
    stopHeightShrink();
    stopDrag();
    stopResize();
  });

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

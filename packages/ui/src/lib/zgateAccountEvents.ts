/**
 * WeCode 账户变更事件（登录/退出/换号）。
 *
 * 背景：侧栏页脚只在挂载时读取一次网关账户，登录或退出后不会刷新，
 * 导致“设置里退出登录，左下角仍显示账号”。这里用窗口事件做最小解耦：
 * 账户面板/欢迎屏在状态变化后 notify，页脚订阅并重拉账户概览。
 */
export const ZGATE_ACCOUNT_CHANGED_EVENT = "wecode:zgate-account-changed";

export function notifyZGateAccountChanged(): void {
  try {
    globalThis.window?.dispatchEvent(new Event(ZGATE_ACCOUNT_CHANGED_EVENT));
  } catch {
    // 非窗口环境（测试）静默忽略。
  }
}

export function onZGateAccountChanged(listener: () => void): () => void {
  try {
    const target = globalThis.window;
    if (!target) return () => undefined;
    target.addEventListener(ZGATE_ACCOUNT_CHANGED_EVENT, listener);
    return () => target.removeEventListener(ZGATE_ACCOUNT_CHANGED_EVENT, listener);
  } catch {
    return () => undefined;
  }
}

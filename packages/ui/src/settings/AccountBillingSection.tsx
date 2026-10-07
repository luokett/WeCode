/**
 * 账户与充值分区。
 *
 * 内嵌计费网关的用户面板（登录 / 余额 / 充值 / API Key）。
 * 面板本身是独立网页，这里用 Electron <webview> 承载，
 * 与 CodingPlanEmbeddedWebviewDialog 同一套机制。
 *
 * 面板地址优先级：
 *   1. 用户设置里保存的地址（localStorage）
 *   2. 环境变量 VITE_ZGATE_PANEL_ORIGIN（构建期注入）
 *   3. 默认 http://127.0.0.1:8788
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLinkIcon, RefreshCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import { EmbeddedWebsiteHeader } from "@/components/EmbeddedWebsiteHeader.js";
import { cn } from "@/components/lib/utils.js";
import { useZCodeIntl } from "@/i18n/IntlProvider.js";
import { usePlatform } from "@/hooks/usePlatform.js";

const PANEL_ORIGIN_STORAGE_KEY = "zgate-panel-origin";
const DEFAULT_PANEL_ORIGIN = "http://127.0.0.1:8788";

interface ZGateEnv {
  VITE_ZGATE_PANEL_ORIGIN?: string;
}

function resolveDefaultOrigin(): string {
  const env = (import.meta as ImportMeta & { env?: ZGateEnv }).env ?? {};
  return env.VITE_ZGATE_PANEL_ORIGIN?.trim() || DEFAULT_PANEL_ORIGIN;
}

function readStoredOrigin(): string | null {
  try {
    return window.localStorage.getItem(PANEL_ORIGIN_STORAGE_KEY);
  } catch {
    return null;
  }
}

function normalizeOrigin(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    return url.origin;
  } catch {
    return "";
  }
}

interface NavState {
  canGoBack: boolean;
  canGoForward: boolean;
  isLoading: boolean;
}

export function AccountBillingSection() {
  const { intl } = useZCodeIntl();
  const platform = usePlatform();
  const [origin, setOrigin] = useState(() => readStoredOrigin() || resolveDefaultOrigin());
  const [draftOrigin, setDraftOrigin] = useState(origin);
  const [editing, setEditing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [nav, setNav] = useState<NavState>({ canGoBack: false, canGoForward: false, isLoading: true });
  const webviewRef = useRef<ElectronWebviewTag | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  const syncNav = useCallback((el: ElectronWebviewTag) => {
    setNav({
      canGoBack: el.canGoBack(),
      canGoForward: el.canGoForward(),
      isLoading: false,
    });
  }, []);

  // callback ref：绑定事件并保存清理函数（与 CodingPlanEmbeddedWebviewDialog 同模式）
  const handleWebviewRef = useCallback(
    (element: ElectronWebviewTag | null) => {
      cleanupRef.current?.();
      cleanupRef.current = null;
      webviewRef.current = element;
      if (!element) {
        setNav({ canGoBack: false, canGoForward: false, isLoading: false });
        return;
      }
      const onStart = () => {
        setLoadError(null);
        setNav((c) => ({ ...c, isLoading: true }));
      };
      const onStop = () => {
        setLoadError(null);
        syncNav(element);
      };
      const onFail = (event: ElectronWebviewDidFailLoadEvent) => {
        // 只对主 frame 报错，避免子资源失败把整页打成错误态
        if (!event.isMainFrame) return;
        setLoadError(event.errorDescription || String(event.errorCode));
        setNav((c) => ({ ...c, isLoading: false }));
      };
      element.addEventListener("did-start-loading", onStart);
      element.addEventListener("did-stop-loading", onStop);
      element.addEventListener("did-fail-load", onFail as EventListener);
      cleanupRef.current = () => {
        element.removeEventListener("did-start-loading", onStart);
        element.removeEventListener("did-stop-loading", onStop);
        element.removeEventListener("did-fail-load", onFail as EventListener);
      };
    },
    [syncNav],
  );

  // 卸载时清理事件监听
  useEffect(() => () => cleanupRef.current?.(), []);

  const persistOrigin = useCallback((next: string) => {
    setOrigin(next);
    setEditing(false);
    setLoadError(null);
    try {
      window.localStorage.setItem(PANEL_ORIGIN_STORAGE_KEY, next);
    } catch {
      /* 存储失败不影响本次使用 */
    }
  }, []);

  const commitDraft = useCallback(() => {
    const next = normalizeOrigin(draftOrigin);
    if (next) persistOrigin(next);
    else setLoadError(intl.formatMessage({ id: "settings.accountBilling.invalidUrl" }));
  }, [draftOrigin, persistOrigin, intl]);

  const handleReload = useCallback(() => {
    setLoadError(null);
    webviewRef.current?.reload();
  }, []);

  const handleOpenExternal = useCallback(() => {
    platform.openExternal(origin);
  }, [platform, origin]);

  return (
    <div className="flex flex-col">
      <EmbeddedWebsiteHeader
        title={intl.formatMessage({ id: "settings.accountBilling.title" })}
        loading={nav.isLoading}
        canGoBack={nav.canGoBack}
        canGoForward={nav.canGoForward}
        onBack={() => webviewRef.current?.goBack()}
        onForward={() => webviewRef.current?.goForward()}
        onReload={handleReload}
        onClose={() => {
          setDraftOrigin(origin);
          setEditing((v) => !v);
        }}
      />

      <div className="flex flex-wrap items-center gap-2">
        {editing ? (
          <div className="flex w-full items-center gap-2">
            <input
              className="min-w-0 flex-1 rounded-lg border border-border bg-surface px-3 py-2 text-ui-base"
              placeholder={DEFAULT_PANEL_ORIGIN}
              value={draftOrigin}
              onChange={(e) => setDraftOrigin(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitDraft();
              }}
            />
            <Button size="sm" onClick={commitDraft}>
              {intl.formatMessage({ id: "common.confirm" })}
            </Button>
          </div>
        ) : (
          <>
            <span className="truncate text-ui-sm text-foreground-subtle">{origin}</span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setDraftOrigin(origin);
                setEditing(true);
              }}
            >
              {intl.formatMessage({ id: "settings.accountBilling.changeServer" })}
            </Button>
            <Button size="sm" variant="ghost" onClick={handleOpenExternal}>
              <ExternalLinkIcon className="size-3.5" />
              {intl.formatMessage({ id: "settings.accountBilling.openBrowser" })}
            </Button>
          </>
        )}
      </div>

      {loadError ? (
        <div className="mt-3 rounded-xl border border-border bg-surface p-4 text-ui-base text-foreground-subtle">
          <div className="mb-1 font-medium text-foreground">
            {intl.formatMessage({ id: "settings.accountBilling.loadFailed" })}
          </div>
          <div className="mb-3 text-ui-sm">{loadError}</div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={handleReload}>
              <RefreshCwIcon className="size-3.5" />
              {intl.formatMessage({ id: "common.retry" })}
            </Button>
            <Button size="sm" variant="ghost" onClick={handleOpenExternal}>
              <ExternalLinkIcon className="size-3.5" />
              {intl.formatMessage({ id: "settings.accountBilling.openBrowser" })}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="mt-3 w-full">
        <webview
          ref={handleWebviewRef}
          partition="persist:zgate-panel"
          src={origin}
          className={cn(
            // 设置页右侧是可滚动块布局（无 flex 高度约束），故用视口高度撑满面板。
            "h-[calc(100vh-13rem)] min-h-[24rem] w-full rounded-xl border border-border bg-background",
            loadError && "hidden",
          )}
        />
      </div>
    </div>
  );
}

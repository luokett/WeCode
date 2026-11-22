/**
 * WeCode 站内公告（New API：GET /api/notice，单条 HTML）。
 *
 * 与旧网关的差异：没有列表、未读数、已读回执与轮询；启动时 + 窗口聚焦时拉取一次。
 * HTML 先经白名单消毒再渲染（只保留排版标签与 http/https/mailto 链接）。
 */
import { useCallback, useEffect, useState } from "react";
import { BellIcon, MegaphoneIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import { ZCodeWordmarkLogo } from "@/components/ui/ZCodeAboutLogo.js";
import { cn } from "@/components/lib/utils.js";
import { useZCodeIntl } from "@/i18n/IntlProvider.js";
import { useServices } from "@/hooks/useServices.js";
import { logger } from "@/logger.js";

const ALLOWED_TAGS = new Set([
  "P",
  "BR",
  "DIV",
  "SPAN",
  "STRONG",
  "B",
  "EM",
  "I",
  "U",
  "S",
  "UL",
  "OL",
  "LI",
  "A",
  "CODE",
  "PRE",
  "BLOCKQUOTE",
  "HR",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
]);

/** 白名单消毒：非法标签拆壳保留文本，其余标签只保留 href（限 http/https/mailto）。 */
export function sanitizeNoticeHtml(html: string): string {
  if (!html.trim()) return "";
  try {
    const doc = new DOMParser().parseFromString(`<div id="notice-root">${html}</div>`, "text/html");
    const root = doc.getElementById("notice-root");
    if (!root) return "";
    for (const element of [...root.querySelectorAll("*")]) {
      if (!ALLOWED_TAGS.has(element.tagName)) {
        element.replaceWith(...element.childNodes);
        continue;
      }
      for (const attribute of [...element.attributes]) {
        const keepHref =
          element.tagName === "A" &&
          attribute.name === "href" &&
          /^(https?:|mailto:)/i.test(attribute.value);
        if (!keepHref) element.removeAttribute(attribute.name);
      }
      if (element.tagName === "A") {
        element.setAttribute("target", "_blank");
        element.setAttribute("rel", "noreferrer");
      }
    }
    return root.innerHTML;
  } catch {
    return "";
  }
}

export function useZGateAnnouncements() {
  const { zgateService } = useServices();
  const [noticeHtml, setNoticeHtml] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await zgateService.getNotice();
      if (res.ok) setNoticeHtml(res.data);
    } catch (error) {
      logger.warn("[WeCode] 拉取站内公告失败", { error: String(error) });
    }
  }, [zgateService]);

  useEffect(() => {
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refresh]);

  return {
    noticeHtml,
    dialogOpen,
    openNotice: () => setDialogOpen(true),
    closeNotice: () => setDialogOpen(false),
    refresh,
  };
}

/** 品牌水印：固定在容器右下角的 W 字标（纯装饰）。 */
function NoticeWatermark({ className }: { className?: string }) {
  return (
    <ZCodeWordmarkLogo
      className={cn(
        "pointer-events-none absolute select-none text-foreground opacity-[0.04]",
        className,
      )}
    />
  );
}

/** 公告入口：一个小铃铛，点开单条公告（无未读数）。 */
export function ZGateAnnouncementBell({
  hasNotice,
  onClick,
}: {
  hasNotice: boolean;
  onClick: () => void;
}) {
  const { intl } = useZCodeIntl();
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={intl.formatMessage({ id: "settings.announcements.bellLabel" })}
      data-testid="wecode-announcement-bell"
      className="relative flex size-8 items-center justify-center rounded-lg text-foreground-subtle transition-colors hover:bg-surface hover:text-foreground"
    >
      <BellIcon className={cn("size-4", hasNotice && "text-foreground")} />
      {hasNotice ? (
        <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-primary" />
      ) : null}
    </button>
  );
}

/** 单条公告弹窗：渲染消毒后的 HTML。 */
export function ZGateNoticeDialog({ html, onClose }: { html: string; onClose: () => void }) {
  const { intl } = useZCodeIntl();
  const safeHtml = sanitizeNoticeHtml(html);
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-6"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md overflow-hidden rounded-xl border border-border bg-background shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <NoticeWatermark className="-bottom-8 -right-2 h-32 w-auto rotate-[-6deg]" />
        <div className="relative flex items-center justify-between gap-2 border-b border-border bg-surface/50 px-5 py-3">
          <div className="flex items-center gap-2">
            <MegaphoneIcon className="size-4 text-foreground-subtle" />
            <span className="text-ui-base font-semibold">
              {intl.formatMessage({ id: "settings.announcements.title" })}
            </span>
          </div>
          <Button
            size="icon"
            variant="ghost"
            aria-label={intl.formatMessage({ id: "settings.announcements.close" })}
            onClick={onClose}
          >
            <XIcon />
          </Button>
        </div>
        <div className="relative max-h-[60vh] overflow-y-auto px-5 py-4 text-ui-base/relaxed text-foreground-subtle">
          {safeHtml ? (
            <div
              className="space-y-2 [&_a]:text-primary [&_a]:underline [&_code]:rounded [&_code]:bg-surface [&_code]:px-1 [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:leading-relaxed [&_pre]:overflow-x-auto [&_ul]:list-disc [&_ul]:pl-5"
              // 已通过白名单消毒（标签/属性过滤），不引入脚本与事件属性。
              dangerouslySetInnerHTML={{ __html: safeHtml }}
            />
          ) : (
            <div className="py-6 text-center">
              {intl.formatMessage({ id: "settings.announcements.empty" })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * WeCode 站内消息（自有组件；管理员在网站发布，App 拉取并弹窗提醒）。
 *
 * 行为：
 *  - 挂载时 + 每 2 分钟 + 窗口重新聚焦时拉取一次消息列表
 *  - 有未读消息 → 自动弹窗（标题 + 正文 + 「已读」按钮）
 *  - 闹铃按钮：红点显示未读数，点开可查看全部消息（含已读）
 *  - 点「已读」→ 上报服务端并本地标记，自动弹下一条未读
 *
 * 为什么轮询而不是长连接：网关是 Cloudflare Worker（无状态、无 WebSocket
 * 广播能力），轮询最简单可靠；2 分钟粒度对公告类消息足够。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { BellIcon } from "lucide-react";
import type { ZGateAnnouncement } from "@zcode/shared";
import { Badge } from "@/components/ui/badge.js";
import { Button } from "@/components/ui/button.js";
import { cn } from "@/components/lib/utils.js";
import { useZCodeIntl } from "@/i18n/IntlProvider.js";
import { useServices } from "@/hooks/useServices.js";
import { logger } from "@/logger.js";

const POLL_INTERVAL_MS = 2 * 60_000;

export function useZGateAnnouncements() {
  const { zgateService } = useServices();
  const [announcements, setAnnouncements] = useState<ZGateAnnouncement[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const dismissedRef = useRef<Set<string>>(new Set());

  const refresh = useCallback(async () => {
    try {
      const res = await zgateService.listAnnouncements();
      if (!res.ok) return;
      setAnnouncements(res.data);
    } catch (error) {
      logger.warn("[WeCode] 拉取站内消息失败", { error: String(error) });
    }
  }, [zgateService]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), POLL_INTERVAL_MS);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);

  /** 当前要弹窗的消息：最新的一条未读，且本次会话未被用户主动关掉。 */
  const pending = announcements.find(
    (item) => !item.read && !dismissedRef.current.has(item.id),
  );
  const unreadCount = announcements.filter((item) => !item.read).length;

  useEffect(() => {
    setDialogOpen(Boolean(pending));
  }, [pending?.id]);

  const markRead = useCallback(
    async (id: string) => {
      // 先本地标记（立即反馈），再上报；失败也不阻塞 UI。
      setAnnouncements((prev) =>
        prev.map((item) => (item.id === id ? { ...item, read: true } : item)),
      );
      try {
        await zgateService.markAnnouncementRead(id);
      } catch (error) {
        logger.warn("[WeCode] 标记消息已读失败", { error: String(error) });
      }
    },
    [zgateService],
  );

  /** 关闭弹窗但不标记已读（本次会话不再弹这条，下次启动仍会提醒）。 */
  const dismiss = useCallback((id: string) => {
    dismissedRef.current.add(id);
    setDialogOpen(false);
  }, []);

  return {
    announcements,
    pending,
    dialogOpen,
    listOpen,
    setListOpen,
    unreadCount,
    markRead,
    dismiss,
    refresh,
  };
}

/** 闹铃按钮：未读数红点。 */
export function ZGateAnnouncementBell({
  unreadCount,
  onClick,
}: {
  unreadCount: number;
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
      <BellIcon className="size-4" />
      {unreadCount > 0 ? (
        <span className="absolute -right-0.5 -top-0.5 flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-4 text-white">
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>
      ) : null}
    </button>
  );
}

/** 消息列表弹层（闹铃点开）。 */
export function ZGateAnnouncementList({
  announcements,
  onClose,
  onMarkRead,
}: {
  announcements: ZGateAnnouncement[];
  onClose: () => void;
  onMarkRead: (id: string) => void;
}) {
  const { intl } = useZCodeIntl();
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6" onClick={onClose}>
      <div
        className="flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-border bg-background shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <span className="text-ui-base font-medium">
            {intl.formatMessage({ id: "settings.announcements.title" })}
          </span>
          <Button size="sm" variant="ghost" onClick={onClose}>
            {intl.formatMessage({ id: "settings.announcements.close" })}
          </Button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          {announcements.length === 0 ? (
            <div className="py-8 text-center text-ui-sm text-foreground-subtle">
              {intl.formatMessage({ id: "settings.announcements.empty" })}
            </div>
          ) : (
            announcements.map((item) => (
              <div
                key={item.id}
                className={cn(
                  "rounded-lg border border-border p-3",
                  item.read ? "bg-transparent" : "bg-surface",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-ui-base font-medium">{item.title}</span>
                  {!item.read ? (
                    <Badge variant="secondary" className="shrink-0">
                      {intl.formatMessage({ id: "settings.announcements.unread" })}
                    </Badge>
                  ) : null}
                </div>
                <div className="mt-1 whitespace-pre-wrap text-ui-sm text-foreground-subtle">
                  {item.body}
                </div>
                {!item.read ? (
                  <Button size="sm" className="mt-2" onClick={() => onMarkRead(item.id)}>
                    {intl.formatMessage({ id: "settings.announcements.markRead" })}
                  </Button>
                ) : null}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

/** 未读消息自动弹窗（「已读」按钮）。 */
export function ZGateAnnouncementDialog({
  announcement,
  onMarkRead,
  onDismiss,
}: {
  announcement: ZGateAnnouncement;
  onMarkRead: (id: string) => void;
  onDismiss: (id: string) => void;
}) {
  const { intl } = useZCodeIntl();
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-6">
      <div className="w-full max-w-md overflow-hidden rounded-xl border border-border bg-background shadow-2xl">
        <div className="border-b border-border px-5 py-3">
          <span className="text-ui-base font-semibold">{announcement.title}</span>
        </div>
        <div className="max-h-[50vh] overflow-y-auto whitespace-pre-wrap px-5 py-4 text-ui-base/relaxed text-foreground-subtle">
          {announcement.body}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3">
          <Button variant="ghost" size="sm" onClick={() => onDismiss(announcement.id)}>
            {intl.formatMessage({ id: "settings.announcements.later" })}
          </Button>
          <Button size="sm" onClick={() => onMarkRead(announcement.id)}>
            {intl.formatMessage({ id: "settings.announcements.markRead" })}
          </Button>
        </div>
      </div>
    </div>
  );
}

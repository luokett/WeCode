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
 *
 * 视觉：列表弹层与自动弹窗都带品牌水印（wecode W 字标，用 currentColor 画，
 * 深浅主题自动适配），未读条目用左侧强调条 + 角标区分，避免和已读混淆。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BellIcon, CheckIcon, MegaphoneIcon, XIcon } from "lucide-react";
import type { ZGateAnnouncement } from "@zcode/shared";
import { Badge } from "@/components/ui/badge.js";
import { Button } from "@/components/ui/button.js";
import { cn } from "@/components/lib/utils.js";
import { ZCodeWordmarkLogo } from "@/components/ui/ZCodeAboutLogo.js";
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

/**
 * 品牌水印：固定在容器右下角的 W 字标。
 * 用 currentColor 绘制并压低透明度，深浅主题下都只是淡淡的底纹，不吃点击。
 */
function AnnouncementWatermark({ className }: { className?: string }) {
  return (
    <ZCodeWordmarkLogo
      className={cn(
        "pointer-events-none absolute select-none text-foreground opacity-[0.04]",
        className,
      )}
    />
  );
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
      <BellIcon className={cn("size-4", unreadCount > 0 && "text-foreground")} />
      {unreadCount > 0 ? (
        <>
          {/* 轻微扩散光环：让未读状态在不打扰的前提下更容易被注意到。 */}
          <span className="pointer-events-none absolute right-0 top-0 size-2.5 animate-ping rounded-full bg-destructive/60 motion-reduce:animate-none" />
          <span className="absolute -right-0.5 -top-0.5 flex min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold leading-4 text-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        </>
      ) : null}
    </button>
  );
}

/** 单条消息卡片：未读带左侧强调条与角标。 */
function AnnouncementCard({
  item,
  onMarkRead,
  className,
}: {
  item: ZGateAnnouncement;
  onMarkRead: (id: string) => void;
  className?: string;
}) {
  const { intl } = useZCodeIntl();
  const unread = !item.read;
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-lg border p-3 transition-colors",
        unread ? "border-border bg-surface" : "border-border/60 bg-transparent",
        className,
      )}
    >
      {unread ? (
        <span className="absolute inset-y-0 left-0 w-0.5 bg-primary" aria-hidden />
      ) : null}
      <div className={cn("flex items-start justify-between gap-2", unread && "pl-2")}>
        <span className={cn("text-ui-base", unread ? "font-semibold" : "font-medium")}>
          {item.title}
        </span>
        {unread ? (
          <Badge variant="secondary" className="shrink-0">
            {intl.formatMessage({ id: "settings.announcements.unread" })}
          </Badge>
        ) : null}
      </div>
      <div
        className={cn(
          "mt-1 whitespace-pre-wrap text-ui-sm text-foreground-subtle",
          unread && "pl-2",
        )}
      >
        {item.body}
      </div>
      {unread ? (
        <div className="mt-2 flex justify-end pl-2">
          <Button size="sm" variant="secondary" onClick={() => onMarkRead(item.id)}>
            <CheckIcon />
            {intl.formatMessage({ id: "settings.announcements.markRead" })}
          </Button>
        </div>
      ) : null}
    </div>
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
  const unreadCount = useMemo(
    () => announcements.filter((item) => !item.read).length,
    [announcements],
  );
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-6"
      onClick={onClose}
    >
      <div
        className="relative flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-border bg-background shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <AnnouncementWatermark className="-bottom-6 -right-4 h-28 w-auto rotate-[-6deg]" />
        <div className="relative flex items-center justify-between gap-3 border-b border-border bg-surface/50 px-4 py-3">
          <div className="flex items-center gap-2">
            <MegaphoneIcon className="size-4 text-foreground-subtle" />
            <span className="text-ui-base font-semibold">
              {intl.formatMessage({ id: "settings.announcements.title" })}
            </span>
            {unreadCount > 0 ? (
              <Badge variant="secondary" className="shrink-0">
                {unreadCount}
              </Badge>
            ) : null}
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
        <div className="relative min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          {announcements.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-10 text-center text-ui-sm text-foreground-subtle">
              <BellIcon className="size-6 opacity-40" />
              {intl.formatMessage({ id: "settings.announcements.empty" })}
            </div>
          ) : (
            announcements.map((item) => (
              <AnnouncementCard key={item.id} item={item} onMarkRead={onMarkRead} />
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
      <div className="relative w-full max-w-md overflow-hidden rounded-xl border border-border bg-background shadow-2xl">
        <AnnouncementWatermark className="-bottom-8 -right-2 h-32 w-auto rotate-[-6deg]" />
        <div className="relative flex items-center gap-2 border-b border-border bg-surface/50 px-5 py-3">
          <MegaphoneIcon className="size-4 text-foreground-subtle" />
          <span className="text-ui-base font-semibold">{announcement.title}</span>
        </div>
        <div className="relative max-h-[50vh] overflow-y-auto whitespace-pre-wrap px-5 py-4 text-ui-base/relaxed text-foreground-subtle">
          {announcement.body}
        </div>
        <div className="relative flex items-center justify-end gap-2 border-t border-border bg-surface/50 px-5 py-3">
          <Button variant="ghost" size="sm" onClick={() => onDismiss(announcement.id)}>
            {intl.formatMessage({ id: "settings.announcements.later" })}
          </Button>
          <Button size="sm" onClick={() => onMarkRead(announcement.id)}>
            <CheckIcon />
            {intl.formatMessage({ id: "settings.announcements.markRead" })}
          </Button>
        </div>
      </div>
    </div>
  );
}

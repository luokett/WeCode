import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SessionNoticeLedger, type MonitorPolicyConfig } from "@zcode/services";
import { toast } from "@/components/ui/toast.js";
import {
  evaluateMonitorSuggestions,
  type MonitorSuggestion,
  type MonitorTaskLike,
} from "@/lib/monitorSuggestions.js";

/** 判定节拍：15 秒足够（静默窗口是分钟级），也不会让界面频繁重算。 */
const TICK_MS = 15_000;

/**
 * 监控建议 hook（A 期：只产出建议，不发送任何东西）。
 *
 * 三件事分开处理，避免互相干扰：
 * - **可见性**：由判定逻辑决定，稳定显示直到主人忽略或该会话有了新活动
 *   （忽略记录按 sessionId + lastActivityAt 存，活动一变就重新提醒）。
 * - **通知频率**：账本冷却，同一条建议在冷却期内只弹一次 toast。
 * - **节拍**：定时器推进时钟，让"静默多久"随时间自然成立。
 */
export function useMonitorSuggestions(params: {
  tasks: readonly MonitorTaskLike[];
  enabled?: boolean;
  config?: MonitorPolicyConfig;
  /** 新建议是否弹一次 toast（默认开；面板本身不受影响） */
  notify?: boolean;
}): { suggestions: MonitorSuggestion[]; dismiss: (suggestion: MonitorSuggestion) => void } {
  const enabled = params.enabled !== false;
  const [now, setNow] = useState(() => Date.now());
  // 忽略/重算用的修订号：账本和忽略表都在 ref 里，需要显式触发一次重算
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [enabled]);

  const ledgerRef = useRef<SessionNoticeLedger | null>(null);
  if (ledgerRef.current === null) ledgerRef.current = new SessionNoticeLedger();
  /** sessionId → 忽略时的 lastActivityAt（undefined 也要能区分） */
  const dismissedRef = useRef(new Map<string, number | undefined>());

  const all = useMemo(
    () =>
      enabled
        ? evaluateMonitorSuggestions({ tasks: params.tasks, now, config: params.config }).suggestions
        : [],
    [enabled, params.tasks, now, params.config],
  );

  const suggestions = useMemo(
    () =>
      all.filter((suggestion) => {
        // 没被忽略 → 显示；忽略过但该会话又有新活动（lastActivityAt 变了）→ 重新显示。
        // 注意用 has() 判断"忽略过"，不能只比较值：lastActivityAt 可能为 undefined，
        // `get() !== lastActivityAt` 会把"从未忽略"（undefined === undefined）误判成已忽略。
        if (!dismissedRef.current.has(suggestion.sessionId)) return true;
        return dismissedRef.current.get(suggestion.sessionId) !== suggestion.lastActivityAt;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- dismissedRef 是可变引用，靠 revision 触发
    [all, revision],
  );

  const dismiss = useCallback((suggestion: MonitorSuggestion) => {
    dismissedRef.current.set(suggestion.sessionId, suggestion.lastActivityAt);
    setRevision((value) => value + 1);
  }, []);

  useEffect(() => {
    if (!enabled || params.notify === false) return;
    const nowMs = Date.now();
    const ledger = ledgerRef.current;
    if (!ledger) return;
    const fresh = suggestions.filter((s) => ledger.recent(s.sessionId, nowMs).length === 0);
    if (fresh.length === 0) return;
    for (const suggestion of fresh) ledger.record(suggestion.sessionId, nowMs);
    // 一轮最多一条 toast：多个会话同时可疑时不要连弹
    const first = fresh[0];
    toast(first && fresh.length === 1 ? `监控：${first.evidence}` : `监控：${fresh.length} 个会话需要关注`);
  }, [enabled, params.notify, suggestions]);

  return { suggestions, dismiss };
}

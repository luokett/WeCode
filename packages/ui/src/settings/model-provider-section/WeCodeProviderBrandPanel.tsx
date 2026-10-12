/**
 * WeCode 官方供应商卡片（自有组件；移植官方更新时不要被覆盖）。
 *
 * 为什么单独做：WeCode 是自家官方供应商，不是用户自建的第三方接入。
 * 按「自定义供应商」的格式展示（Base URL / API 格式 / API Key 三行输入框）
 * 会让用户以为要自己配密钥，也显得廉价。
 *
 * 这里用品牌化呈现：W 大背景水印 + 状态徽标 + 一句话说明，
 * 密钥与端点完全隐藏（登录时自动配好，用户无需关心）。
 */
import { useCallback, useEffect, useState } from "react";
import { CheckCircle2Icon, RefreshCwIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge.js";
import { Button } from "@/components/ui/button.js";
import { useZCodeIntl } from "@/i18n/IntlProvider.js";
import { useServices } from "@/hooks/useServices.js";
import { logger } from "@/logger.js";
import { linkZGateProvider } from "@/lib/wecodeZGateProvision.js";
import wecodeWUrl from "@/assets/wecode-w-light.png";

export interface WeCodeProviderBrandPanelProps {
  /** 供应商是否启用（关闭后模型不可用） */
  enabled: boolean;
  /** 当前模型数量（展示用） */
  modelCount: number;
}

export function WeCodeProviderBrandPanel({ enabled, modelCount }: WeCodeProviderBrandPanelProps) {
  const { intl } = useZCodeIntl();
  const { zgateService, providerSettingsService } = useServices();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [accountLabel, setAccountLabel] = useState<string | null>(null);
  const [linkedProviderId, setLinkedProviderId] = useState<string | null>(null);

  // 展示当前登录的 WeCode 账号与接入状态，让用户确认「这是我自己的额度」。
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [overviewRes, linkedId] = await Promise.all([
        zgateService.getAccountOverview(),
        zgateService.getLinkedProviderId(),
      ]);
      if (cancelled) return;
      const user = overviewRes.ok ? overviewRes.data?.user : null;
      setAccountLabel(user ? (user.email || user.username) : null);
      setLinkedProviderId(linkedId);
    })();
    return () => {
      cancelled = true;
    };
  }, [zgateService]);

  const handleRelink = useCallback(async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const modelsRes = await zgateService.listModels();
      if (!modelsRes.ok) {
        setError(modelsRes.error);
        return;
      }
      // 旧 Key 明文不可再取，重新接入统一新建一把（与欢迎屏登录同策略）。
      const keyRes = await zgateService.createApiKey("重新接入");
      if (!keyRes.ok) {
        setError(keyRes.error);
        return;
      }
      const panelOrigin = await zgateService.getPanelOrigin();
      const linked = await linkZGateProvider({
        providerSettingsService,
        baseUrl: `${panelOrigin.replace(/\/+$/, "")}/v1`,
        apiKey: keyRes.data.api_key,
        models: modelsRes.data,
        existingProviderId: linkedProviderId,
      });
      await zgateService.setLinkedProviderId(linked.providerId);
      setNotice(
        intl.formatMessage(
          { id: "settings.modelProvider.wecode.relinkDone" },
          { count: linked.modelCount },
        ),
      );
    } catch (err) {
      logger.warn("[WeCode] 重新接入失败", { error: String(err) });
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }, [zgateService, providerSettingsService, linkedProviderId, intl]);

  const connected = linkedProviderId !== null;

  return (
    <div className="relative overflow-hidden rounded-xl border border-border bg-surface">
      {/* 品牌水印：W 大图，右下角，低透明度；纯装饰不参与交互。 */}
      <img
        src={wecodeWUrl}
        alt=""
        aria-hidden="true"
        draggable={false}
        className="pointer-events-none absolute -bottom-6 -right-4 w-40 select-none opacity-[0.07]"
      />

      <div className="relative space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-ui-base font-semibold">WeCode</span>
          {enabled && connected ? (
            <Badge className="bg-primary/15 text-primary">
              <CheckCircle2Icon className="size-3" />
              {intl.formatMessage({ id: "settings.modelProvider.wecode.connected" })}
            </Badge>
          ) : (
            <Badge variant="secondary">
              {intl.formatMessage({ id: "settings.modelProvider.wecode.notConnected" })}
            </Badge>
          )}
        </div>

        <div className="text-ui-sm text-foreground-subtle">
          {intl.formatMessage({ id: "settings.modelProvider.wecode.description" })}
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-ui-sm">
          {accountLabel ? (
            <span className="text-foreground-subtle">
              {intl.formatMessage({ id: "settings.modelProvider.wecode.account" })}
              {"："}
              <span className="text-foreground">{accountLabel}</span>
            </span>
          ) : null}
          <span className="text-foreground-subtle">
            {intl.formatMessage(
              { id: "settings.modelProvider.wecode.modelCount" },
              { count: modelCount },
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void handleRelink()}>
            <RefreshCwIcon className="size-3.5" />
            {intl.formatMessage({
              id: connected
                ? "settings.modelProvider.wecode.relink"
                : "settings.modelProvider.wecode.connect",
            })}
          </Button>
          {notice ? <span className="text-ui-sm text-primary">{notice}</span> : null}
          {error ? <span className="text-ui-sm text-destructive">{error}</span> : null}
        </div>
      </div>
    </div>
  );
}

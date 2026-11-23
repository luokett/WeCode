/* oxlint-disable eslint(max-lines) -- 账户/令牌/充值/用量四块面板集中在一个分区，拆分收益低于维护成本。 */
/**
 * 账户与充值分区（WeCode 自有功能；移植官方更新时不要被覆盖）。
 *
 * 后端为 New API（账号与网站通用，注册由管理员开通）：
 * - 概览 GET /api/user/self → quota / used_quota / request_count
 *   额度单位：100 单位 = 1 积分，展示时 ÷100 并保留 2 位小数。
 * - 令牌 GET/POST /api/token/、POST /api/token/{id}/key、DELETE /api/token/{id}
 * - 用量 GET /api/log/self + /api/log/self/stat（按天/模型在客户端聚合）
 * - 充值只有兑换码 POST /api/user/topup；线下转账由管理员手动加额
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CopyIcon,
  LogOutIcon,
  PlugZapIcon,
  PlusIcon,
  RefreshCwIcon,
  Trash2Icon,
} from "lucide-react";
import type {
  ZGateAccountOverview,
  ZGateApiToken,
  ZGateUsageReport,
} from "@zcode/shared";
import { Alert, AlertDescription } from "@/components/ui/alert.js";
import { Badge } from "@/components/ui/badge.js";
import { Button } from "@/components/ui/button.js";
import { Card, CardContent } from "@/components/ui/card.js";
import { Input } from "@/components/ui/input.js";
import { Label } from "@/components/ui/label.js";
import { Spinner } from "@/components/ui/spinner.js";
import { useZCodeIntl } from "@/i18n/IntlProvider.js";
import { useAlertDialog } from "@/hooks/useAlertDialog.js";
import { useServices } from "@/hooks/useServices.js";
import { logger } from "@/logger.js";
import {
  ensureWeCodeTokenMigrated,
  provisionWeCodeAccount,
  WECODE_CLIENT_TOKEN_NAME,
} from "@/lib/wecodeZGateProvision.js";
import { notifyZGateAccountChanged } from "@/lib/zgateAccountEvents.js";

/** 金额展示：服务端已按站点 quota_per_unit/币种换算，这里只补符号并保留 2 位小数。 */
function formatAmount(amount: number, symbol: string | null): string {
  const value = Number.isFinite(amount) ? amount.toFixed(2) : "0.00";
  return symbol ? `${symbol}${value}` : value;
}

export function AccountBillingSection() {
  const { intl } = useZCodeIntl();
  const { zgateService, providerSettingsService } = useServices();
  const requestAlert = useAlertDialog();

  const [booting, setBooting] = useState(true);
  const [overview, setOverview] = useState<ZGateAccountOverview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [linkedProviderId, setLinkedProviderId] = useState<string | null>(null);
  const [tokens, setTokens] = useState<ZGateApiToken[]>([]);
  const [createdKey, setCreatedKey] = useState<string | null>(null);

  // 登录表单（账号即邮箱；注册已关闭，密码找回在网站）
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  // 兑换码
  const [redeemCode, setRedeemCode] = useState("");

  const refresh = useCallback(async () => {
    setError(null);
    const res = await zgateService.getAccountOverview();
    if (!res.ok) {
      setError(res.error);
      setOverview(null);
      return;
    }
    setOverview(res.data);
  }, [zgateService]);

  const loadTokens = useCallback(async () => {
    const res = await zgateService.listTokens();
    if (res.ok) setTokens(res.data);
  }, [zgateService]);

  useEffect(() => {
    void (async () => {
      setBooting(true);
      try {
        setLinkedProviderId(await zgateService.getLinkedProviderId());
        await refresh();
        await loadTokens();
      } finally {
        setBooting(false);
      }
    })();
  }, [refresh, loadTokens, zgateService]);

  const handleLogin = useCallback(async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await zgateService.loginByEmail({ email: email.trim(), password });
      if (!res.ok) {
        setError(
          `${res.error} ${intl.formatMessage({ id: "settings.accountBilling.forgotPassword" })}`,
        );
        return;
      }
      setPassword("");
      await refresh();
      await loadTokens();
      // 登录成功后静默换钥/接入：老 sk-zg 密钥会被替换为 New API 令牌，
      // provider_config 同步指向新网关；失败不阻塞登录本身（下次启动重试）。
      try {
        await ensureWeCodeTokenMigrated({ zgateService, providerSettingsService });
        setLinkedProviderId(await zgateService.getLinkedProviderId());
      } catch (error) {
        logger.warn("[WeCode] 登录后自动换钥失败", { error: String(error) });
      }
      notifyZGateAccountChanged();
    } finally {
      setBusy(false);
    }
  }, [email, password, refresh, loadTokens, zgateService, providerSettingsService, intl]);

  const handleLogout = useCallback(async () => {
    await zgateService.logout();
    setOverview(null);
    setTokens([]);
    setCreatedKey(null);
    setNotice(null);
    setError(null);
    // 通知侧栏等订阅方同步清空账号展示。
    notifyZGateAccountChanged();
  }, [zgateService]);

  const handleRedeem = useCallback(async () => {
    setError(null);
    setNotice(null);
    if (!redeemCode.trim()) return;
    setBusy(true);
    try {
      const res = await zgateService.redeemCode(redeemCode);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setRedeemCode("");
      setNotice(
        intl.formatMessage({ id: "settings.accountBilling.redeemSuccess" }, { message: res.data.message }),
      );
      await refresh();
    } finally {
      setBusy(false);
    }
  }, [intl, redeemCode, refresh, zgateService]);

  /** 一键接入：查/建不限额令牌 → 拉模型 → 写入/覆盖 provider。 */
  const handleLinkProvider = useCallback(async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const result = await provisionWeCodeAccount({ zgateService, providerSettingsService });
      setLinkedProviderId(result.providerId);
      setNotice(
        intl.formatMessage({ id: "settings.accountBilling.linked" }, { count: result.modelCount }),
      );
    } catch (err) {
      logger.warn("[ZGate] 一键接入失败", { error: String(err) });
      setError(
        intl.formatMessage(
          { id: "settings.accountBilling.linkFailed" },
          { error: err instanceof Error ? err.message : String(err) },
        ),
      );
    } finally {
      setBusy(false);
    }
  }, [intl, providerSettingsService, zgateService]);

  const handleCreateToken = useCallback(async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await zgateService.ensureClientToken(WECODE_CLIENT_TOKEN_NAME);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setCreatedKey(res.data.apiKey);
      await loadTokens();
    } finally {
      setBusy(false);
    }
  }, [loadTokens, zgateService]);

  const handleRevokeToken = useCallback(
    async (token: ZGateApiToken) => {
      const confirmed = await requestAlert({
        title: intl.formatMessage({ id: "settings.accountBilling.revokeTitle" }),
        description: intl.formatMessage(
          { id: "settings.accountBilling.revokeConfirm" },
          { prefix: token.keyMasked || `#${token.id}` },
        ),
        actionLabel: intl.formatMessage({ id: "settings.accountBilling.revokeAction" }),
      });
      if (!confirmed) return;
      setBusy(true);
      try {
        const res = await zgateService.revokeToken(token.id);
        if (!res.ok) {
          setError(res.error);
          return;
        }
        setNotice(intl.formatMessage({ id: "settings.accountBilling.tokenRevoked" }));
        await loadTokens();
      } finally {
        setBusy(false);
      }
    },
    [intl, loadTokens, requestAlert, zgateService],
  );

  if (booting) {
    return (
      <div className="flex items-center gap-2 text-ui-sm text-foreground-subtle">
        <Spinner /> {intl.formatMessage({ id: "common.loading" })}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {notice ? (
        <Alert>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}

      {overview ? (
        <>
          <SignedInView
            overview={overview}
            tokens={tokens}
            createdKey={createdKey}
            busy={busy}
            linked={linkedProviderId !== null}
            redeemCode={redeemCode}
            onRedeemCode={setRedeemCode}
            onRedeem={() => void handleRedeem()}
            onLinkProvider={() => void handleLinkProvider()}
            onCreateToken={() => void handleCreateToken()}
            onRevokeToken={(token) => void handleRevokeToken(token)}
            onRefresh={() => {
              void refresh();
              void loadTokens();
            }}
            onLogout={() => void handleLogout()}
          />
          <WeCodeUsageCard />
        </>
      ) : (
        <AuthView
          email={email}
          password={password}
          busy={busy}
          onEmail={setEmail}
          onPassword={setPassword}
          onSubmit={() => void handleLogin()}
        />
      )}
    </div>
  );
}

function AuthView({
  email,
  password,
  busy,
  onEmail,
  onPassword,
  onSubmit,
}: {
  email: string;
  password: string;
  busy: boolean;
  onEmail: (v: string) => void;
  onPassword: (v: string) => void;
  onSubmit: () => void;
}) {
  const { intl } = useZCodeIntl();
  return (
    <Card>
      <CardContent className="space-y-3 py-4">
        <Field label={intl.formatMessage({ id: "settings.accountBilling.email" })}>
          <Input
            type="text"
            value={email}
            onChange={(e) => onEmail(e.target.value)}
            placeholder={intl.formatMessage({ id: "settings.accountBilling.email" })}
            autoComplete="username"
          />
        </Field>
        <Field label={intl.formatMessage({ id: "settings.accountBilling.password" })}>
          <Input
            type="password"
            value={password}
            onChange={(e) => onPassword(e.target.value)}
            placeholder={intl.formatMessage({ id: "settings.accountBilling.passwordHint" })}
            autoComplete="current-password"
            onKeyDown={(e) => {
              if (e.key === "Enter") onSubmit();
            }}
          />
        </Field>
        <Button size="sm" disabled={busy} onClick={onSubmit}>
          {busy ? <Spinner /> : null}
          {intl.formatMessage({ id: "settings.accountBilling.login" })}
        </Button>
      </CardContent>
    </Card>
  );
}

function SignedInView({
  overview,
  tokens,
  createdKey,
  busy,
  linked,
  redeemCode,
  onRedeemCode,
  onRedeem,
  onLinkProvider,
  onCreateToken,
  onRevokeToken,
  onRefresh,
  onLogout,
}: {
  overview: ZGateAccountOverview;
  tokens: ZGateApiToken[];
  createdKey: string | null;
  busy: boolean;
  linked: boolean;
  redeemCode: string;
  onRedeemCode: (v: string) => void;
  onRedeem: () => void;
  onLinkProvider: () => void;
  onCreateToken: () => void;
  onRevokeToken: (token: ZGateApiToken) => void;
  onRefresh: () => void;
  onLogout: () => void;
}) {
  const { intl } = useZCodeIntl();
  const { user } = overview;

  return (
    <>
      <Card>
        <CardContent className="space-y-3 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="size-8 rounded-full bg-secondary" />
              <div className="min-w-0">
                <div className="truncate text-ui-base font-medium">
                  {user.display_name || user.email || user.username}
                </div>
                <div className="text-ui-sm text-foreground-subtle">
                  {intl.formatMessage({ id: "settings.accountBilling.requestsLabel" })}
                  {overview.requestCount}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <Button size="sm" variant="outline" disabled={busy} onClick={onRefresh}>
                <RefreshCwIcon className="size-3.5" />
                {intl.formatMessage({ id: "common.refresh" })}
              </Button>
              <Button size="sm" variant="ghost" onClick={onLogout}>
                <LogOutIcon className="size-3.5" />
                {intl.formatMessage({ id: "settings.accountBilling.logout" })}
              </Button>
            </div>
          </div>

          <div className="flex items-baseline gap-2">
            {/* 金额按站点 /api/status 的 quota_per_unit/币种换算（服务端已完成换算）。 */}
            <span className="text-2xl font-semibold tabular-nums">
              {formatAmount(overview.quotaAmount, overview.currencySymbol)}
            </span>
            {overview.currencySymbol ? null : (
              <span className="text-ui-sm text-foreground-subtle">
                {intl.formatMessage({ id: "settings.accountBilling.quotaUnit" })}
              </span>
            )}
            <span className="ml-3 text-ui-sm text-foreground-subtle">
              {intl.formatMessage({ id: "settings.accountBilling.totalSpent" })}
              {formatAmount(overview.usedAmount, overview.currencySymbol)}
            </span>
          </div>

          {/* 模型接入状态：重新接入会重建令牌并重配 provider，普通用户无需理解密钥。 */}
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2">
            <span className="min-w-0 text-ui-sm text-foreground-subtle">
              {linked
                ? intl.formatMessage({ id: "settings.accountBilling.linkedHint" })
                : intl.formatMessage({ id: "settings.accountBilling.linkHint" })}
            </span>
            <Button
              size="sm"
              variant={linked ? "outline" : "default"}
              disabled={busy}
              onClick={onLinkProvider}
              className="shrink-0"
            >
              <PlugZapIcon className="size-3.5" />
              {intl.formatMessage({
                id: linked ? "settings.accountBilling.relink" : "settings.accountBilling.link",
              })}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-2 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Label>{intl.formatMessage({ id: "settings.accountBilling.keysTitle" })}</Label>
            <Button size="sm" variant="outline" disabled={busy} onClick={onCreateToken}>
              <PlusIcon className="size-3.5" />
              {intl.formatMessage({ id: "settings.accountBilling.newKey" })}
            </Button>
          </div>
          <div className="text-ui-sm text-foreground-subtle">
            {intl.formatMessage({ id: "settings.accountBilling.tokensHint" })}
          </div>
          {createdKey ? (
            <div className="space-y-1 rounded-lg border border-primary/40 bg-primary/5 px-3 py-2">
              <div className="text-ui-sm text-foreground-subtle">
                {intl.formatMessage({ id: "settings.accountBilling.newKeyd" })}
              </div>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate text-ui-sm">{createdKey}</code>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void navigator.clipboard?.writeText(createdKey)}
                >
                  <CopyIcon className="size-3.5" />
                  {intl.formatMessage({ id: "settings.accountBilling.copy" })}
                </Button>
              </div>
            </div>
          ) : null}
          {tokens.length === 0 ? (
            <div className="text-ui-sm text-foreground-subtle">
              {intl.formatMessage({ id: "settings.accountBilling.noKeys" })}
            </div>
          ) : (
            <div className="space-y-1">
              {tokens.map((token) => (
                <div
                  key={token.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-1.5 text-ui-sm"
                >
                  <span className="min-w-0 truncate font-medium">
                    {token.name || `#${token.id}`}
                  </span>
                  {token.unlimitedQuota ? (
                    <Badge variant="secondary" className="shrink-0">
                      {intl.formatMessage({ id: "settings.accountBilling.tokenUnlimited" })}
                    </Badge>
                  ) : null}
                  <code className="min-w-0 flex-1 truncate text-foreground-subtle">
                    {token.keyMasked}
                  </code>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => onRevokeToken(token)}
                    className="shrink-0 text-foreground-subtle"
                  >
                    <Trash2Icon className="size-3.5" />
                    {intl.formatMessage({ id: "settings.accountBilling.revokeAction" })}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-2 py-4">
          <Label>{intl.formatMessage({ id: "settings.accountBilling.redeemTitle" })}</Label>
          <div className="text-ui-sm text-foreground-subtle">
            {intl.formatMessage({ id: "settings.accountBilling.rechargeHint" })}
          </div>
          <div className="flex items-center gap-2">
            <Input
              value={redeemCode}
              onChange={(e) => onRedeemCode(e.target.value)}
              placeholder={intl.formatMessage({ id: "settings.accountBilling.redeemPlaceholder" })}
              onKeyDown={(e) => {
                if (e.key === "Enter") onRedeem();
              }}
            />
            <Button size="sm" disabled={busy} onClick={onRedeem} className="shrink-0">
              {intl.formatMessage({ id: "settings.accountBilling.redeem" })}
            </Button>
          </div>
        </CardContent>
      </Card>
    </>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
    </div>
  );
}

/**
 * 使用记录（New API /api/log/self 聚合）。
 *
 * 按天 + 按模型展示：请求次数、输入/输出 token、消耗积分（quota ÷100）。
 * 时间范围 1 / 7 / 30 天；单页最多聚合 100 条，超出时提示截断。
 */
function WeCodeUsageCard() {
  const { intl } = useZCodeIntl();
  const { zgateService } = useServices();
  const [days, setDays] = useState(7);
  const [report, setReport] = useState<ZGateUsageReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (rangeDays: number) => {
      setLoading(true);
      setError(null);
      try {
        const res = await zgateService.getUsageReport(rangeDays);
        if (!res.ok) {
          setError(res.error);
          setReport(null);
          return;
        }
        setReport(res.data);
      } finally {
        setLoading(false);
      }
    },
    [zgateService],
  );

  useEffect(() => {
    void load(days);
  }, [load, days]);

  const dayGroups = useMemo(() => {
    if (!report) return [];
    const map = new Map<string, typeof report.rows>();
    for (const row of report.rows) {
      const list = map.get(row.day);
      if (list) list.push(row);
      else map.set(row.day, [row]);
    }
    return [...map.entries()];
  }, [report]);

  return (
    <Card>
      <CardContent className="space-y-3 py-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label>{intl.formatMessage({ id: "settings.accountBilling.usageTitle" })}</Label>
          <div className="flex items-center gap-1">
            {[1, 7, 30].map((range) => (
              <Button
                key={range}
                type="button"
                size="sm"
                variant={days === range ? "secondary" : "ghost"}
                disabled={loading}
                onClick={() => setDays(range)}
              >
                {intl.formatMessage({ id: "settings.accountBilling.usageDays" }, { count: range })}
              </Button>
            ))}
          </div>
        </div>

        {error ? <div className="text-ui-sm text-destructive">{error}</div> : null}
        {report?.truncated ? (
          <div className="text-ui-sm text-foreground-subtle">
            {intl.formatMessage(
              { id: "settings.accountBilling.usageTruncated" },
              { count: 100 },
            )}
          </div>
        ) : null}

        {loading && !report ? (
          <Spinner />
        ) : dayGroups.length === 0 ? (
          <div className="text-ui-sm text-foreground-subtle">
            {intl.formatMessage({ id: "settings.accountBilling.usageEmpty" })}
          </div>
        ) : (
          <div className="space-y-3">
            {dayGroups.map(([day, dayRows]) => {
              const totals = dayRows.reduce(
                (acc, row) => ({
                  requests: acc.requests + row.requests,
                  cost: acc.cost + row.costAmount,
                }),
                { requests: 0, cost: 0 },
              );
              return (
                <div key={day} className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-ui-sm">
                    <span className="font-medium tabular-nums">{day}</span>
                    <span className="text-foreground-subtle">
                      {intl.formatMessage(
                        { id: "settings.accountBilling.usageRequests" },
                        { count: totals.requests },
                      )}
                      {" · "}
                      {formatAmount(totals.cost, report?.currencySymbol ?? null)}
                      {report?.currencySymbol
                        ? null
                        : intl.formatMessage({ id: "settings.accountBilling.quotaUnit" })}
                    </span>
                  </div>
                  {dayRows.map((row) => (
                    <div
                      key={`${day}:${row.model ?? "-"}`}
                      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 rounded-lg border border-border px-3 py-1.5 text-ui-sm"
                    >
                      <code className="min-w-0 truncate">{row.model ?? "-"}</code>
                      <div className="flex flex-wrap items-center gap-x-3 text-foreground-subtle">
                        <span>
                          {intl.formatMessage({ id: "settings.accountBilling.usageIn" })}{" "}
                          {row.inputTokens.toLocaleString()}
                        </span>
                        <span>
                          {intl.formatMessage({ id: "settings.accountBilling.usageOut" })}{" "}
                          {row.outputTokens.toLocaleString()}
                        </span>
                        <span className="text-foreground tabular-nums">
                          {formatAmount(row.costAmount, report?.currencySymbol ?? null)}
                          {report?.currencySymbol
                            ? null
                            : intl.formatMessage({ id: "settings.accountBilling.quotaUnit" })}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

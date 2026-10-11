/**
 * 账户与充值分区（WeCode 自有功能；移植官方更新时不要被覆盖）。
 *
 * 原生 React 实现，替代早期的 webview 嵌入门户面板。
 *
 * 为什么改为原生：
 * - webview 嵌网页与客户端风格不一致（用户反馈有违和感）
 * - 网关接口不带 CORS 头，渲染层不能直连；改由 host 侧 IZGateService 转发，
 *   这样代理跟随设置页、token 存本地加密凭据库
 * - 原生后可在界面内直接展示余额/密钥，无需另开网页
 *
 * 网关是自建的 Cloudflare Worker（默认 https://api.luonew.fun），
 * 线上启用的登录方式为「邮箱 + 邀请码 + 邮件验证码」。
 */
import { useCallback, useEffect, useState } from "react";
import {
  CheckIcon,
  CopyIcon,
  LogOutIcon,
  PlugZapIcon,
  PlusIcon,
  RefreshCwIcon,
  Trash2Icon,
} from "lucide-react";
import type {
  ZGateAccountOverview,
  ZGateApiKey,
  ZGateRechargePlans,
  ZGateRechargeRequest,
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
import { linkZGateProvider } from "@/lib/wecodeZGateProvision.js";

type Mode = "login" | "register";

/** 验证码重发冷却（与网关侧限制配合） */
const RESEND_COOLDOWN_SECONDS = 60;

/**
 * 积分展示格式：只保留 1 位小数。
 *
 * 网关内部按 4 位小数记账（小额请求也能精确计费），但界面上位数太多影响观感，
 * 所以展示统一压到 1 位。四舍五入而非截断，避免 0.96 显示成 0.9 让用户觉得少给。
 */
function formatCredits(value: number): string {
  if (!Number.isFinite(value)) return "0.0";
  return (Math.round(value * 10) / 10).toFixed(1);
}

export function AccountBillingSection() {
  const { intl } = useZCodeIntl();
  const { zgateService, providerSettingsService } = useServices();
  const requestAlert = useAlertDialog();

  const [booting, setBooting] = useState(true);
  const [overview, setOverview] = useState<ZGateAccountOverview | null>(null);
  const [mode, setMode] = useState<Mode>("login");
  const [emailEnabled, setEmailEnabled] = useState(true);
  const [inviteRequired, setInviteRequired] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [linkedProviderId, setLinkedProviderId] = useState<string | null>(null);

  // 登录/注册表单
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [verifyCode, setVerifyCode] = useState("");
  const [cooldown, setCooldown] = useState(0);

  // 兑换码与密钥
  const [redeemCode, setRedeemCode] = useState("");
  const [keys, setKeys] = useState<ZGateApiKey[]>([]);
  const [newKeyPlain, setNewKeyPlain] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const loadKeys = useCallback(async () => {
    const res = await zgateService.listApiKeys();
    if (res.ok) setKeys(res.data);
  }, [zgateService]);

  const refresh = useCallback(async () => {
    setError(null);
    const res = await zgateService.getAccountOverview();
    if (!res.ok) {
      setError(res.error);
      setOverview(null);
      return;
    }
    setOverview(res.data);
    if (res.data) {
      await loadKeys();
    }
  }, [loadKeys, zgateService]);

  useEffect(() => {
    void (async () => {
      setBooting(true);
      try {
        const methods = await zgateService.getAuthMethods();
        if (methods.ok) {
          setEmailEnabled(methods.data.email_enabled);
          setInviteRequired(methods.data.invite_required);
        }
        setLinkedProviderId(await zgateService.getLinkedProviderId());
        await refresh();
      } finally {
        setBooting(false);
      }
    })();
  }, [refresh, zgateService]);

  // 验证码倒计时
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => setCooldown((v) => (v > 0 ? v - 1 : 0)), 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const handleSendCode = useCallback(async () => {
    setError(null);
    setNotice(null);
    if (!email.trim()) {
      setError(intl.formatMessage({ id: "settings.accountBilling.emailRequired" }));
      return;
    }
    if (inviteRequired && !inviteCode.trim()) {
      setError(intl.formatMessage({ id: "settings.accountBilling.inviteRequired" }));
      return;
    }
    setBusy(true);
    try {
      const res = await zgateService.sendRegisterCode({
        email: email.trim(),
        inviteCode: inviteCode.trim(),
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setCooldown(RESEND_COOLDOWN_SECONDS);
      setNotice(intl.formatMessage({ id: "settings.accountBilling.codeSent" }));
    } finally {
      setBusy(false);
    }
  }, [email, intl, inviteCode, inviteRequired, zgateService]);

  const handleLogin = useCallback(async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await zgateService.loginByEmail({ email: email.trim(), password });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setPassword("");
      await refresh();
    } finally {
      setBusy(false);
    }
  }, [email, password, refresh, zgateService]);

  const handleRegister = useCallback(async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await zgateService.registerByEmail({
        email: email.trim(),
        password,
        code: verifyCode.trim(),
        inviteCode: inviteCode.trim(),
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setPassword("");
      setVerifyCode("");
      await refresh();
    } finally {
      setBusy(false);
    }
  }, [email, inviteCode, password, refresh, verifyCode, zgateService]);

  const handleLogout = useCallback(async () => {
    await zgateService.logout();
    setOverview(null);
    setKeys([]);
    setNewKeyPlain(null);
    setNotice(null);
    setError(null);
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
        intl.formatMessage(
          { id: "settings.accountBilling.redeemSuccess" },
          { amount: res.data.amount, balance: formatCredits(res.data.balance) },
        ),
      );
      await refresh();
    } finally {
      setBusy(false);
    }
  }, [intl, redeemCode, refresh, zgateService]);

  const handleCreateKey = useCallback(async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await zgateService.createApiKey("新密钥");
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setNewKeyPlain(res.data.api_key);
      await loadKeys();
    } finally {
      setBusy(false);
    }
  }, [loadKeys, zgateService]);

  /**
   * 一键接入：把网关配成可用的 provider（baseUrl + 密钥 + 模型清单全自动填好）。
   *
   * 用户不必再去「模型设置」手填，这是"开箱即用"的关键一步。
   */
  const handleLinkProvider = useCallback(
    async (apiKey: string) => {
      setError(null);
      setNotice(null);
      setBusy(true);
      try {
        const modelsRes = await zgateService.listModels();
        if (!modelsRes.ok) {
          setError(modelsRes.error);
          return;
        }
        // 网关地址由 host 侧提供，界面上不展示（用户无需知道也不应看到）。
        const panelOrigin = await zgateService.getPanelOrigin();
        const result = await linkZGateProvider({
          providerSettingsService,
          baseUrl: `${panelOrigin.replace(/\/+$/, "")}/v1`,
          apiKey,
          models: modelsRes.data,
          existingProviderId: linkedProviderId,
        });
        setLinkedProviderId(result.providerId);
        await zgateService.setLinkedProviderId(result.providerId);
        setNotice(
          intl.formatMessage(
            { id: "settings.accountBilling.linked" },
            { count: result.modelCount },
          ),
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
    },
    [intl, linkedProviderId, providerSettingsService, zgateService],
  );

  const handleRevokeKey = useCallback(
    async (key: ZGateApiKey) => {
      const confirmed = await requestAlert({
        title: intl.formatMessage({ id: "settings.accountBilling.revokeTitle" }),
        description: intl.formatMessage(
          { id: "settings.accountBilling.revokeConfirm" },
          { prefix: key.key_prefix },
        ),
        actionLabel: intl.formatMessage({ id: "settings.accountBilling.revokeAction" }),
      });
      if (!confirmed) return;
      const res = await zgateService.revokeApiKey(key.id);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      await loadKeys();
    },
    [intl, loadKeys, requestAlert, zgateService],
  );

  const handleCopyKey = useCallback(async () => {
    if (!newKeyPlain) return;
    try {
      await navigator.clipboard.writeText(newKeyPlain);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* 剪贴板不可用时用户可手动选中复制 */
    }
  }, [newKeyPlain]);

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
        <SignedInView
          overview={overview}
          keys={keys}
          newKeyPlain={newKeyPlain}
          copied={copied}
          busy={busy}
          linked={linkedProviderId !== null}
          redeemCode={redeemCode}
          onRedeemCode={setRedeemCode}
          onRedeem={() => void handleRedeem()}
          onCreateKey={() => void handleCreateKey()}
          onLinkProvider={() => void handleLinkProvider(newKeyPlain ?? "")}
          onRevokeKey={(key) => void handleRevokeKey(key)}
          onCopyKey={() => void handleCopyKey()}
          onRefresh={() => void refresh()}
          onLogout={() => void handleLogout()}
        />
      ) : (
        <AuthView
          mode={mode}
          onMode={setMode}
          emailEnabled={emailEnabled}
          inviteRequired={inviteRequired}
          email={email}
          password={password}
          inviteCode={inviteCode}
          verifyCode={verifyCode}
          cooldown={cooldown}
          busy={busy}
          onEmail={setEmail}
          onPassword={setPassword}
          onInviteCode={setInviteCode}
          onVerifyCode={setVerifyCode}
          onSendCode={() => void handleSendCode()}
          onSubmit={() => (mode === "login" ? void handleLogin() : void handleRegister())}
        />
      )}
    </div>
  );
}

function AuthView({
  mode,
  onMode,
  emailEnabled,
  inviteRequired,
  email,
  password,
  inviteCode,
  verifyCode,
  cooldown,
  busy,
  onEmail,
  onPassword,
  onInviteCode,
  onVerifyCode,
  onSendCode,
  onSubmit,
}: {
  mode: Mode;
  onMode: (mode: Mode) => void;
  emailEnabled: boolean;
  inviteRequired: boolean;
  email: string;
  password: string;
  inviteCode: string;
  verifyCode: string;
  cooldown: number;
  busy: boolean;
  onEmail: (v: string) => void;
  onPassword: (v: string) => void;
  onInviteCode: (v: string) => void;
  onVerifyCode: (v: string) => void;
  onSendCode: () => void;
  onSubmit: () => void;
}) {
  const { intl } = useZCodeIntl();
  if (!emailEnabled) {
    return (
      <Alert>
        <AlertDescription>
          {intl.formatMessage({ id: "settings.accountBilling.emailDisabled" })}
        </AlertDescription>
      </Alert>
    );
  }
  return (
    <Card>
      <CardContent className="space-y-3 py-4">
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={mode === "login" ? "secondary" : "ghost"}
            onClick={() => onMode("login")}
          >
            {intl.formatMessage({ id: "settings.accountBilling.tabLogin" })}
          </Button>
          <Button
            size="sm"
            variant={mode === "register" ? "secondary" : "ghost"}
            onClick={() => onMode("register")}
          >
            {intl.formatMessage({ id: "settings.accountBilling.tabRegister" })}
          </Button>
        </div>

        {mode === "register" && inviteRequired ? (
          <Field label={intl.formatMessage({ id: "settings.accountBilling.inviteCode" })}>
            <Input
              value={inviteCode}
              onChange={(e) => onInviteCode(e.target.value)}
              placeholder="INV-XXXXXXXX"
            />
          </Field>
        ) : null}

        <Field label={intl.formatMessage({ id: "settings.accountBilling.email" })}>
          <Input
            type="email"
            value={email}
            onChange={(e) => onEmail(e.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
          />
        </Field>

        {mode === "register" ? (
          <Field label={intl.formatMessage({ id: "settings.accountBilling.verifyCode" })}>
            <div className="flex items-center gap-2">
              <Input
                value={verifyCode}
                onChange={(e) => onVerifyCode(e.target.value)}
                placeholder={intl.formatMessage({ id: "settings.accountBilling.codePlaceholder" })}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={busy || cooldown > 0}
                onClick={onSendCode}
                className="shrink-0"
              >
                {cooldown > 0
                  ? intl.formatMessage(
                      { id: "settings.accountBilling.resendIn" },
                      { seconds: cooldown },
                    )
                  : intl.formatMessage({ id: "settings.accountBilling.sendCode" })}
              </Button>
            </div>
          </Field>
        ) : null}

        <Field label={intl.formatMessage({ id: "settings.accountBilling.password" })}>
          <Input
            type="password"
            value={password}
            onChange={(e) => onPassword(e.target.value)}
            placeholder={intl.formatMessage({ id: "settings.accountBilling.passwordHint" })}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            onKeyDown={(e) => {
              if (e.key === "Enter") onSubmit();
            }}
          />
        </Field>

        <Button size="sm" disabled={busy} onClick={onSubmit}>
          {busy ? <Spinner /> : null}
          {mode === "login"
            ? intl.formatMessage({ id: "settings.accountBilling.login" })
            : intl.formatMessage({ id: "settings.accountBilling.register" })}
        </Button>
      </CardContent>
    </Card>
  );
}

function SignedInView({
  overview,
  keys,
  newKeyPlain,
  copied,
  busy,
  linked,
  redeemCode,
  onRedeemCode,
  onRedeem,
  onCreateKey,
  onLinkProvider,
  onRevokeKey,
  onCopyKey,
  onRefresh,
  onLogout,
}: {
  overview: ZGateAccountOverview;
  keys: ZGateApiKey[];
  newKeyPlain: string | null;
  copied: boolean;
  busy: boolean;
  linked: boolean;
  redeemCode: string;
  onRedeemCode: (v: string) => void;
  onRedeem: () => void;
  onCreateKey: () => void;
  onLinkProvider: () => void;
  onRevokeKey: (key: ZGateApiKey) => void;
  onCopyKey: () => void;
  onRefresh: () => void;
  onLogout: () => void;
}) {
  const { intl } = useZCodeIntl();
  const { user, summary } = overview;

  return (
    <>
      <Card>
        <CardContent className="space-y-3 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              {user.wx_avatar ? (
                <img src={user.wx_avatar} alt="" className="size-8 rounded-full object-cover" />
              ) : (
                <div className="size-8 rounded-full bg-secondary" />
              )}
              <div className="min-w-0">
                <div className="truncate text-ui-base font-medium">
                  {user.email || user.username}
                </div>
                <div className="text-ui-sm text-foreground-subtle">
                  {intl.formatMessage({ id: "settings.accountBilling.requestsLabel" })}
                  {summary.requests}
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
            {/* 余额内部按 4 位小数记账，展示压到 1 位（位数多了影响观感）。 */}
            <span className="text-2xl font-semibold tabular-nums">
              {formatCredits(user.balance)}
            </span>
            <span className="text-ui-sm text-foreground-subtle">
              {intl.formatMessage({ id: "settings.accountBilling.credits" })}
            </span>
            <span className="ml-3 text-ui-sm text-foreground-subtle">
              {intl.formatMessage({ id: "settings.accountBilling.totalSpent" })}
              {formatCredits(user.total_spent)}
            </span>
          </div>
        </CardContent>
      </Card>

      <WeCodeRechargeCard onBalanceChanged={onRefresh} />

      <Card>
        <CardContent className="space-y-2 py-4">
          <Label>{intl.formatMessage({ id: "settings.accountBilling.redeemTitle" })}</Label>
          <div className="flex items-center gap-2">
            <Input
              value={redeemCode}
              onChange={(e) => onRedeemCode(e.target.value)}
              placeholder="ZG-XXXXXXXX"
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

      <Card>
        <CardContent className="space-y-3 py-4">
          <div className="flex items-center justify-between">
            <Label>{intl.formatMessage({ id: "settings.accountBilling.keysTitle" })}</Label>
            <Button size="sm" variant="outline" disabled={busy} onClick={onCreateKey}>
              <PlusIcon className="size-3.5" />
              {intl.formatMessage({ id: "settings.accountBilling.newKey" })}
            </Button>
          </div>

          {newKeyPlain ? (
            <div className="space-y-1.5 rounded-lg border border-border bg-surface p-3">
              <div className="text-ui-sm text-foreground-subtle">
                {intl.formatMessage({ id: "settings.accountBilling.newKeyHint" })}
              </div>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate text-ui-sm">{newKeyPlain}</code>
                <Button size="sm" variant="outline" onClick={onCopyKey}>
                  {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
                  {copied
                    ? intl.formatMessage({ id: "settings.accountBilling.copied" })
                    : intl.formatMessage({ id: "settings.accountBilling.copy" })}
                </Button>
                <Button size="sm" disabled={busy} onClick={onLinkProvider}>
                  <PlugZapIcon className="size-3.5" />
                  {intl.formatMessage({ id: "settings.accountBilling.linkNow" })}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant={linked ? "outline" : "default"}
                disabled={busy}
                onClick={onLinkProvider}
              >
                <PlugZapIcon className="size-3.5" />
                {linked
                  ? intl.formatMessage({ id: "settings.accountBilling.relink" })
                  : intl.formatMessage({ id: "settings.accountBilling.link" })}
              </Button>
              <span className="text-ui-sm text-foreground-subtle">
                {linked
                  ? intl.formatMessage({ id: "settings.accountBilling.linkedHint" })
                  : intl.formatMessage({ id: "settings.accountBilling.linkHint" })}
              </span>
            </div>
          )}

          {keys.length === 0 ? (
            <p className="text-ui-sm text-foreground-subtle">
              {intl.formatMessage({ id: "settings.accountBilling.noKeys" })}
            </p>
          ) : (
            <div className="space-y-1.5">
              {keys.map((key) => (
                <div
                  key={key.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <code className="text-ui-sm">{key.key_prefix}…</code>
                    <span className="truncate text-ui-sm text-foreground-subtle">
                      {key.name ?? ""}
                    </span>
                    {key.status !== "active" ? (
                      <Badge variant="outline">{key.status}</Badge>
                    ) : null}
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => onRevokeKey(key)}
                  >
                    <Trash2Icon className="size-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          )}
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
 * WeCode 余额充值卡片（自有组件；半自动支付流程）。
 *
 * 选档位 → 线下转账（展示管理员维护的收款信息）→ 提交申请 →
 * 管理员在后台确认后积分自动到账。接口：/api/user/plans、/api/user/recharge-requests。
 */
function WeCodeRechargeCard({ onBalanceChanged }: { onBalanceChanged?: () => void }) {
  const { intl } = useZCodeIntl();
  const { zgateService } = useServices();
  const [plansData, setPlansData] = useState<ZGateRechargePlans | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [requests, setRequests] = useState<ZGateRechargeRequest[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [plansRes, reqRes] = await Promise.all([
      zgateService.getRechargePlans(),
      zgateService.listMyRechargeRequests(),
    ]);
    if (plansRes.ok) {
      setPlansData(plansRes.data);
      setLoadError(null);
    } else {
      setLoadError(plansRes.error);
    }
    if (reqRes.ok) setRequests(reqRes.data);
  }, [zgateService]);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedPlan = plansData?.plans.find((plan) => plan.id === selectedPlanId) ?? null;
  const pay = plansData?.manual_pay;

  const handleSubmit = useCallback(async () => {
    if (!selectedPlan) {
      setError(intl.formatMessage({ id: "settings.accountBilling.rechargePickPlan" }));
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await zgateService.submitRechargeRequest({
        planId: selectedPlan.id,
        note,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setNote("");
      setNotice(intl.formatMessage({ id: "settings.accountBilling.rechargeSubmitted" }));
      await load();
      onBalanceChanged?.();
    } finally {
      setBusy(false);
    }
  }, [selectedPlan, note, zgateService, intl, load, onBalanceChanged]);

  const statusBadge = (status: string) => {
    if (status === "confirmed") {
      return (
        <Badge className="bg-primary/15 text-primary">
          {intl.formatMessage({ id: "settings.accountBilling.rechargeStatusConfirmed" })}
        </Badge>
      );
    }
    if (status === "rejected") {
      return (
        <Badge variant="destructive">
          {intl.formatMessage({ id: "settings.accountBilling.rechargeStatusRejected" })}
        </Badge>
      );
    }
    return (
      <Badge variant="secondary">
        {intl.formatMessage({ id: "settings.accountBilling.rechargeStatusPending" })}
      </Badge>
    );
  };

  return (
    <Card>
      <CardContent className="space-y-3 py-4">
        <div>
          <Label>{intl.formatMessage({ id: "settings.accountBilling.rechargeTitle" })}</Label>
          <div className="mt-1 text-ui-sm text-foreground-subtle">
            {intl.formatMessage({ id: "settings.accountBilling.rechargeFlow" })}
          </div>
        </div>

        {loadError ? (
          <div className="text-ui-sm text-destructive">{loadError}</div>
        ) : !plansData ? (
          <Spinner />
        ) : plansData.plans.length === 0 ? (
          <div className="text-ui-sm text-foreground-subtle">
            {intl.formatMessage({ id: "settings.accountBilling.rechargePlansEmpty" })}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              {plansData.plans.map((plan) => {
                const selected = plan.id === selectedPlanId;
                return (
                  <Button
                    key={plan.id}
                    type="button"
                    size="sm"
                    variant={selected ? "default" : "outline"}
                    disabled={busy}
                    onClick={() => {
                      setSelectedPlanId(plan.id);
                      setError(null);
                      setNotice(null);
                    }}
                    className="flex-col items-start gap-0.5 py-2"
                  >
                    <span className="font-semibold">
                      {"¥"}
                      {(plan.amount_cents / 100).toFixed(0)}
                    </span>
                    <span className="text-ui-sm font-normal">
                      {intl.formatMessage(
                        { id: "settings.accountBilling.rechargePlanCredits" },
                        { credits: plan.credits, bonus: plan.bonus },
                      )}
                    </span>
                  </Button>
                );
              })}
            </div>

            {selectedPlan && pay ? (
              <div className="space-y-1.5 rounded-lg border border-border bg-surface p-3 text-ui-sm">
                {pay.wechat ? (
                  <div>
                    <span className="text-foreground-subtle">
                      {intl.formatMessage({ id: "settings.accountBilling.rechargePayWechat" })}
                      {"："}
                    </span>
                    <span className="font-medium">{pay.wechat}</span>
                  </div>
                ) : null}
                {pay.alipay ? (
                  <div>
                    <span className="text-foreground-subtle">
                      {intl.formatMessage({ id: "settings.accountBilling.rechargePayAlipay" })}
                      {"："}
                    </span>
                    <span className="font-medium">{pay.alipay}</span>
                  </div>
                ) : null}
                {pay.account_name ? (
                  <div>
                    <span className="text-foreground-subtle">
                      {intl.formatMessage({ id: "settings.accountBilling.rechargePayName" })}
                      {"："}
                    </span>
                    <span className="font-medium">{pay.account_name}</span>
                  </div>
                ) : null}
                {pay.instructions ? (
                  <div className="text-foreground-subtle">{pay.instructions}</div>
                ) : null}
              </div>
            ) : null}

            {selectedPlan ? (
              <div className="flex items-center gap-2">
                <Input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={intl.formatMessage({ id: "settings.accountBilling.rechargeNote" })}
                />
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => void handleSubmit()}
                  className="shrink-0"
                >
                  {busy ? <Spinner /> : null}
                  {intl.formatMessage({ id: "settings.accountBilling.rechargeSubmit" })}
                </Button>
              </div>
            ) : null}
          </>
        )}

        {error ? <div className="text-ui-sm text-destructive">{error}</div> : null}
        {notice ? <div className="text-ui-sm text-primary">{notice}</div> : null}

        {requests.length > 0 ? (
          <div className="space-y-1.5">
            <div className="text-ui-sm text-foreground-subtle">
              {intl.formatMessage({ id: "settings.accountBilling.rechargeMyRequests" })}
            </div>
            {requests.slice(0, 5).map((request) => (
              <div key={request.id} className="flex flex-wrap items-center gap-2 text-ui-sm">
                <span className="font-medium">
                  {"¥"}
                  {(request.amount_cents / 100).toFixed(0)}
                </span>
                <span className="text-foreground-subtle">
                  {"→ "}
                  {request.credits}
                  {intl.formatMessage({ id: "settings.accountBilling.credits" })}
                </span>
                {statusBadge(request.status)}
                {request.status === "rejected" && request.admin_note ? (
                  <span className="text-foreground-subtle">{request.admin_note}</span>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

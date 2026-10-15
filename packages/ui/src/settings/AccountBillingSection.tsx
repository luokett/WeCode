/* oxlint-disable eslint(max-lines) -- 账户/密钥/充值/用量四块原生面板集中在一个分区，拆分收益低于维护成本。 */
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
import { useCallback, useEffect, useMemo, useState } from "react";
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
  ZGateUsageReportRow,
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

  /**
   * 一键接入：把网关配成可用的 provider（baseUrl + 密钥 + 模型清单全自动填好）。
   *
   * 用户不必再去「模型设置」手填，这是"开箱即用"的关键一步。
   */
  const handleLinkProvider = useCallback(
    async () => {
      setError(null);
      setNotice(null);
      setBusy(true);
      try {
        const modelsRes = await zgateService.listModels();
        if (!modelsRes.ok) {
          setError(modelsRes.error);
          return;
        }
        // 重新接入时旧 Key 明文不可再取，统一新建一把（与欢迎屏登录同策略），
        // 保证接入的凭据一定有效。
        const keyRes = await zgateService.createApiKey("重新接入");
        if (!keyRes.ok) {
          setError(keyRes.error);
          return;
        }
        // 网关地址由 host 侧提供，界面上不展示（用户无需知道也不应看到）。
        const panelOrigin = await zgateService.getPanelOrigin();
        const result = await linkZGateProvider({
          providerSettingsService,
          baseUrl: `${panelOrigin.replace(/\/+$/, "")}/v1`,
          apiKey: keyRes.data.api_key,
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
          busy={busy}
          linked={linkedProviderId !== null}
          redeemCode={redeemCode}
          onRedeemCode={setRedeemCode}
          onRedeem={() => void handleRedeem()}
          onLinkProvider={() => void handleLinkProvider()}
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
  busy,
  linked,
  redeemCode,
  onRedeemCode,
  onRedeem,
  onLinkProvider,
  onRefresh,
  onLogout,
}: {
  overview: ZGateAccountOverview;
  busy: boolean;
  linked: boolean;
  redeemCode: string;
  onRedeemCode: (v: string) => void;
  onRedeem: () => void;
  onLinkProvider: () => void;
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

          {/* 模型接入状态：重新接入会自动新建密钥并重配 provider，普通用户无需理解密钥。 */}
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

      <WeCodeRechargeCard onBalanceChanged={onRefresh} />

      <WeCodeUsageCard />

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
  const [amountYuan, setAmountYuan] = useState("");
  const [note, setNote] = useState("");
  const [requests, setRequests] = useState<ZGateRechargeRequest[]>([]);
  const [payQrDataUrl, setPayQrDataUrl] = useState<string | null>(null);
  const [qrZoomOpen, setQrZoomOpen] = useState(false);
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
      // 收款码图片接口需要鉴权，host 侧转成 data URL 后展示
      if (plansRes.data.manual_pay?.qr_url) {
        const qrRes = await zgateService.getPayQrDataUrl();
        setPayQrDataUrl(qrRes.ok ? qrRes.data : null);
      } else {
        setPayQrDataUrl(null);
      }
    } else {
      setLoadError(plansRes.error);
    }
    if (reqRes.ok) setRequests(reqRes.data);
  }, [zgateService]);

  useEffect(() => {
    void load();
  }, [load]);

  const pay = plansData?.manual_pay;

  const handleSubmit = useCallback(async () => {
    const yuan = Number(amountYuan);
    if (!Number.isFinite(yuan) || yuan < 1) {
      setError(intl.formatMessage({ id: "settings.accountBilling.rechargeAmountInvalid" }));
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await zgateService.submitRechargeRequest({
        amountCents: Math.round(yuan * 100),
        note,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setAmountYuan("");
      setNote("");
      setNotice(intl.formatMessage({ id: "settings.accountBilling.rechargeSubmitted" }));
      await load();
      onBalanceChanged?.();
    } finally {
      setBusy(false);
    }
  }, [amountYuan, note, zgateService, intl, load, onBalanceChanged]);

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

            {pay ? (
              <div className="space-y-2 rounded-lg border border-border bg-surface p-3 text-ui-sm">
                {pay.qr_url ? (
                  <div className="flex flex-col items-center gap-1.5">
                    <div className="rounded-xl bg-white p-3">
                      {payQrDataUrl ? (
                        <img
                          src={payQrDataUrl}
                          alt={intl.formatMessage({
                            id: "settings.accountBilling.rechargeQrAlt",
                          })}
                          className="size-64 cursor-zoom-in object-contain"
                          draggable={false}
                          onClick={() => setQrZoomOpen(true)}
                        />
                      ) : (
                        <div className="flex size-64 items-center justify-center">
                          <Spinner />
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="cursor-zoom-in text-foreground-subtle hover:text-foreground"
                      onClick={() => setQrZoomOpen(true)}
                    >
                      {intl.formatMessage({ id: "settings.accountBilling.rechargeQrHint" })}
                    </button>
                  </div>
                ) : null}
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

            {/* 备注（可选）单独一行：它原来贴在提交按钮左边，用户会把金额填进这个框，
                于是 amountYuan 一直是空串、任何数额都报「至少 1 元」。 */}
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={intl.formatMessage({ id: "settings.accountBilling.rechargeNote" })}
            />

            {/* 金额框紧挨提交按钮：和用户「填金额 → 点提交」的直觉一致。1 元 = 100 积分，无赠送 */}
            <div className="flex items-center gap-2">
              <Input
                type="number"
                min="1"
                step="1"
                value={amountYuan}
                onChange={(e) => {
                  setAmountYuan(e.target.value);
                  setError(null);
                  setNotice(null);
                }}
                placeholder={intl.formatMessage({
                  id: "settings.accountBilling.rechargeAmountLabel",
                })}
                className="max-w-40"
              />
              <span className="text-ui-sm text-foreground-subtle">
                {intl.formatMessage({ id: "settings.accountBilling.rechargeAmountHint" })}
              </span>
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
          </>
        )}

        {error ? <div className="text-ui-sm text-destructive">{error}</div> : null}
        {notice ? <div className="text-ui-sm text-primary">{notice}</div> : null}

        {qrZoomOpen && payQrDataUrl ? (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6"
            onClick={() => setQrZoomOpen(false)}
          >
            <img
              src={payQrDataUrl}
              alt={intl.formatMessage({ id: "settings.accountBilling.rechargeQrAlt" })}
              className="max-h-[92vh] max-w-[92vw] rounded-lg bg-white object-contain p-2"
              draggable={false}
            />
          </div>
        ) : null}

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

/**
 * WeCode 使用记录卡片（自有组件）。
 *
 * 按天 + 按模型展示用量：请求次数、输入/输出 token、缓存 token、消耗积分。
 * 时间范围最小 1 天（主人要求），可选 1 / 7 / 30 天。
 * 天按北京时间切分（网关侧聚合）。
 */
function WeCodeUsageCard() {
  const { intl } = useZCodeIntl();
  const { zgateService } = useServices();
  const [days, setDays] = useState(7);
  const [rows, setRows] = useState<ZGateUsageReportRow[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (rangeDays: number) => {
      setLoading(true);
      setError(null);
      try {
        const res = await zgateService.getUsageSummary(rangeDays);
        if (!res.ok) {
          setError(res.error);
          setRows([]);
          return;
        }
        setRows(res.data.rows);
      } finally {
        setLoading(false);
      }
    },
    [zgateService],
  );

  useEffect(() => {
    void load(days);
  }, [load, days]);

  // 按天分组（网关已按 day DESC、cost DESC 排序，这里保持顺序）
  const dayGroups = useMemo(() => {
    if (!rows) return [];
    const map = new Map<string, ZGateUsageReportRow[]>();
    for (const row of rows) {
      const list = map.get(row.day);
      if (list) list.push(row);
      else map.set(row.day, [row]);
    }
    return [...map.entries()];
  }, [rows]);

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

        {loading && !rows ? (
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
                  cost: acc.cost + row.cost,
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
                      {formatCredits(totals.cost)}
                      {intl.formatMessage({ id: "settings.accountBilling.credits" })}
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
                          {intl.formatMessage({ id: "settings.accountBilling.usageIn" })}
                          {" "}
                          {row.input_tokens.toLocaleString()}
                        </span>
                        {row.cached_tokens > 0 ? (
                          <span>
                            {intl.formatMessage({ id: "settings.accountBilling.usageCached" })}
                            {" "}
                            {row.cached_tokens.toLocaleString()}
                          </span>
                        ) : null}
                        <span>
                          {intl.formatMessage({ id: "settings.accountBilling.usageOut" })}
                          {" "}
                          {row.output_tokens.toLocaleString()}
                        </span>
                        <span className="text-foreground tabular-nums">
                          {formatCredits(row.cost)}
                          {intl.formatMessage({ id: "settings.accountBilling.credits" })}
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

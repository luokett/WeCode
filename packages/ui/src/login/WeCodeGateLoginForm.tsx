/**
 * WeCode 欢迎屏网关登录/注册（自有文件；移植官方更新时不要被覆盖）。
 *
 * 产品目标：开始界面只出现 WeCode 自己的账号体系（登录 + 注册都在这里，
 * 用户不进设置页也能完成注册），且登录后自动完成「建 Key → 接入 provider」，
 * 一步到位开聊。官方 Z.ai / BigModel OAuth 不再出现在欢迎屏。
 *
 * 复用账户面板同一条链路（zgateService + linkZGateProvider）：
 *   注册：发邮箱验证码 → 注册（邀请码可选，按网关 auth_methods 决定）
 *   登录：loginByEmail → createApiKey → listModels → linkZGateProvider
 * 接入失败不阻塞进应用：提示 +「直接进入应用」，用户稍后可在设置里补接入。
 */
import { useCallback, useEffect, useState } from "react";
import { Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import { Input } from "@/components/ui/input.js";
import { useZCodeIntl } from "@/i18n/IntlProvider.js";
import { useServices } from "@/hooks/useServices.js";
import { logger } from "@/logger.js";
import { linkZGateProvider } from "@/lib/wecodeZGateProvision.js";

export interface WeCodeGateLoginFormProps {
  /** 全链路成功或用户选择跳过时回调，进入主界面 */
  onComplete: () => void | Promise<void>;
}

type Phase = "idle" | "authenticating" | "provisioning" | "sendingCode";
type Mode = "login" | "register";

/** 验证码重发冷却秒数，与账户面板保持一致。 */
const RESEND_COOLDOWN_SECONDS = 60;

export function WeCodeGateLoginForm({ onComplete }: WeCodeGateLoginFormProps) {
  const { intl } = useZCodeIntl();
  const { zgateService, providerSettingsService } = useServices();

  const [mode, setMode] = useState<Mode>("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [verifyCode, setVerifyCode] = useState("");
  const [inviteRequired, setInviteRequired] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [provisionError, setProvisionError] = useState<string | null>(null);

  const busy = phase !== "idle";

  // 是否强制邀请码由网关下发，避免本地硬编码与线上策略脱节。
  useEffect(() => {
    void (async () => {
      const methods = await zgateService.getAuthMethods();
      if (methods.ok) setInviteRequired(methods.data.invite_required === true);
    })();
  }, [zgateService]);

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
    setPhase("sendingCode");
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
      setPhase("idle");
    }
  }, [email, inviteCode, inviteRequired, intl, zgateService]);

  /** 登录/注册成功后统一走「建 Key → 拉模型 → 接入 provider」。 */
  const provisionAfterAuth = useCallback(async () => {
    setPhase("provisioning");
    // 明文 Key 只在创建时可见，存量 Key 取不回明文；
    // 这里统一新建一把（网关允许多把 Key），保证重登也能一键接入。
    const created = await zgateService.createApiKey("登录自动接入");
    if (!created.ok) {
      setProvisionError(created.error);
      return;
    }
    const models = await zgateService.listModels();
    if (!models.ok) {
      setProvisionError(models.error);
      return;
    }
    const panelOrigin = await zgateService.getPanelOrigin();
    const linked = await linkZGateProvider({
      providerSettingsService,
      baseUrl: `${panelOrigin.replace(/\/+$/, "")}/v1`,
      apiKey: created.data.api_key,
      models: models.data,
      existingProviderId: await zgateService.getLinkedProviderId(),
    });
    await zgateService.setLinkedProviderId(linked.providerId);
    logger.info("[WeCode] 欢迎屏一键接入完成", { modelCount: linked.modelCount });
    await onComplete();
  }, [zgateService, providerSettingsService, onComplete]);

  const handleSubmit = useCallback(async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError(intl.formatMessage({ id: "login.wecode.fillRequired" }));
      return;
    }
    if (mode === "register" && !verifyCode.trim()) {
      setError(intl.formatMessage({ id: "login.wecode.codeRequired" }));
      return;
    }
    setError(null);
    setNotice(null);
    setProvisionError(null);
    setPhase("authenticating");
    try {
      if (mode === "register") {
        const reg = await zgateService.registerByEmail({
          email: trimmedEmail,
          password,
          code: verifyCode.trim(),
          inviteCode: inviteCode.trim(),
        });
        if (!reg.ok) {
          setError(reg.error);
          return;
        }
      } else {
        const login = await zgateService.loginByEmail({ email: trimmedEmail, password });
        if (!login.ok) {
          setError(login.error);
          return;
        }
      }
      await provisionAfterAuth();
    } catch (err) {
      logger.warn("[WeCode] 欢迎屏登录链路失败", { error: String(err) });
      setProvisionError(err instanceof Error ? err.message : String(err));
    } finally {
      setPhase("idle");
    }
  }, [
    email,
    password,
    verifyCode,
    inviteCode,
    mode,
    zgateService,
    intl,
    provisionAfterAuth,
  ]);

  return (
    <div className="space-y-4" data-testid="wecode-gate-login">
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant={mode === "login" ? "secondary" : "ghost"}
          disabled={busy}
          onClick={() => {
            setMode("login");
            setError(null);
            setNotice(null);
          }}
        >
          {intl.formatMessage({ id: "settings.accountBilling.tabLogin" })}
        </Button>
        <Button
          size="sm"
          variant={mode === "register" ? "secondary" : "ghost"}
          disabled={busy}
          onClick={() => {
            setMode("register");
            setError(null);
            setNotice(null);
          }}
        >
          {intl.formatMessage({ id: "settings.accountBilling.tabRegister" })}
        </Button>
      </div>

      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void handleSubmit();
        }}
      >
        {mode === "register" && inviteRequired ? (
          <Input
            placeholder={intl.formatMessage({ id: "settings.accountBilling.inviteCode" })}
            value={inviteCode}
            disabled={busy}
            onChange={(e) => setInviteCode(e.target.value)}
          />
        ) : null}

        <Input
          type="email"
          autoComplete="email"
          placeholder={intl.formatMessage({ id: "login.wecode.emailPlaceholder" })}
          value={email}
          disabled={busy}
          onChange={(e) => setEmail(e.target.value)}
        />

        {mode === "register" ? (
          <div className="flex items-center gap-2">
            <Input
              placeholder={intl.formatMessage({ id: "settings.accountBilling.codePlaceholder" })}
              value={verifyCode}
              disabled={busy}
              onChange={(e) => setVerifyCode(e.target.value)}
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy || cooldown > 0}
              onClick={() => void handleSendCode()}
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
        ) : null}

        <Input
          type="password"
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          placeholder={intl.formatMessage({ id: "login.wecode.passwordPlaceholder" })}
          value={password}
          disabled={busy}
          onChange={(e) => setPassword(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void handleSubmit();
          }}
        />

        <Button type="submit" className="h-10 w-full text-ui-base" size="lg" disabled={busy}>
          {busy ? (
            <>
              <Loader2Icon className="size-4 animate-spin" />
              {intl.formatMessage({
                id:
                  phase === "provisioning"
                    ? "login.wecode.provisioning"
                    : mode === "register"
                      ? "login.wecode.registering"
                      : "login.wecode.loggingIn",
              })}
            </>
          ) : (
            intl.formatMessage({
              id: mode === "register" ? "login.wecode.register" : "login.wecode.submit",
            })
          )}
        </Button>
      </form>

      {error ? <div className="text-ui-sm text-destructive">{error}</div> : null}
      {notice ? <div className="text-ui-sm text-foreground-subtle">{notice}</div> : null}
      {provisionError ? (
        <div className="space-y-2">
          <div className="text-ui-sm text-foreground-subtle">
            {intl.formatMessage({ id: "login.wecode.provisionFailed" }, { error: provisionError })}
          </div>
          <Button
            variant="outline"
            className="h-10 w-full text-ui-base"
            size="lg"
            onClick={() => void onComplete()}
          >
            {intl.formatMessage({ id: "login.wecode.enterAnyway" })}
          </Button>
        </div>
      ) : null}
    </div>
  );
}

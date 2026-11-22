/**
 * WeCode 欢迎屏登录（自有文件；移植官方更新时不要被覆盖）。
 *
 * 后端为 New API（账号与网站通用，注册由管理员开通）：
 *   登录：POST /api/user/login {username: 邮箱, password} → access_token + refresh cookie
 *   接入：查/建不限额令牌 → 取明文 → 拉 /v1/models → 写入 WeCode provider
 * 账号页与网站共用密码体系：忘记密码请到网站重置，客户端不提供注册与找回入口。
 */
import { useCallback, useState } from "react";
import { Loader2Icon } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import { Input } from "@/components/ui/input.js";
import { useZCodeIntl } from "@/i18n/IntlProvider.js";
import { useServices } from "@/hooks/useServices.js";
import { logger } from "@/logger.js";
import { provisionWeCodeAccount } from "@/lib/wecodeZGateProvision.js";

export interface WeCodeGateLoginFormProps {
  /** 全链路成功或用户选择跳过时回调，进入主界面 */
  onComplete: () => void | Promise<void>;
}

type Phase = "idle" | "authenticating" | "provisioning";

export function WeCodeGateLoginForm({ onComplete }: WeCodeGateLoginFormProps) {
  const { intl } = useZCodeIntl();
  const { zgateService, providerSettingsService } = useServices();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [provisionError, setProvisionError] = useState<string | null>(null);

  const busy = phase !== "idle";

  /** 登录成功后统一走「查/建令牌 → 拉模型 → 接入 provider」。 */
  const provisionAfterAuth = useCallback(async () => {
    setPhase("provisioning");
    await provisionWeCodeAccount({ zgateService, providerSettingsService });
    logger.info("[WeCode] 欢迎屏一键接入完成");
    await onComplete();
  }, [zgateService, providerSettingsService, onComplete]);

  const handleSubmit = useCallback(async () => {
    const trimmed = email.trim();
    if (!trimmed || !password) {
      setError(intl.formatMessage({ id: "login.wecode.fillRequired" }));
      return;
    }
    setError(null);
    setProvisionError(null);
    setPhase("authenticating");
    try {
      const login = await zgateService.loginByEmail({ email: trimmed, password });
      if (!login.ok) {
        // New API 的密码体系与网站共用；登录失败统一引导去网站重置。
        setError(
          `${login.error} ${intl.formatMessage({ id: "settings.accountBilling.forgotPassword" })}`,
        );
        return;
      }
      setPassword("");
      await provisionAfterAuth();
    } catch (err) {
      logger.warn("[WeCode] 欢迎屏登录链路失败", { error: String(err) });
      setProvisionError(err instanceof Error ? err.message : String(err));
    } finally {
      setPhase("idle");
    }
  }, [email, password, zgateService, intl, provisionAfterAuth]);

  return (
    <div className="space-y-4" data-testid="wecode-gate-login">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void handleSubmit();
        }}
      >
        <Input
          type="email"
          autoComplete="username"
          placeholder={intl.formatMessage({ id: "login.wecode.emailPlaceholder" })}
          value={email}
          disabled={busy}
          onChange={(e) => setEmail(e.target.value)}
        />

        <Input
          type="password"
          autoComplete="current-password"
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
                    : "login.wecode.loggingIn",
              })}
            </>
          ) : (
            intl.formatMessage({ id: "login.wecode.submit" })
          )}
        </Button>
      </form>

      <div className="space-y-1 text-ui-sm text-foreground-subtle">
        <div>{intl.formatMessage({ id: "settings.accountBilling.registerClosed" })}</div>
        <div>{intl.formatMessage({ id: "settings.accountBilling.forgotPassword" })}</div>
      </div>

      {error ? <div className="text-ui-sm text-destructive">{error}</div> : null}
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

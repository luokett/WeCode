/**
 * 额度管理器分区（WeCode 自有功能；移植官方更新时不要被覆盖）。
 *
 * 官方客户端只支持单个 Z.ai 账号。这里把多个账号的凭据快照存进自有「保险库」，
 * 通过把选中账号写回官方凭据槽位实现手动切换，并分别查询各账号的免费额度。
 *
 * 设计约束（见 R2 需求）：
 * - 手动切换，不做自动轮换（自动切换易触发官方风控）
 * - 只读额度展示，不改动官方计费逻辑
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PlusIcon, RefreshCwIcon, Trash2Icon, CheckIcon } from "lucide-react";
import { DesktopCommandIds, ZAI_PROVIDER_ID } from "@zcode/shared";
import { Alert, AlertDescription } from "@/components/ui/alert.js";
import { Badge } from "@/components/ui/badge.js";
import { Button } from "@/components/ui/button.js";
import { Card, CardContent } from "@/components/ui/card.js";
import { useZCodeIntl } from "@/i18n/IntlProvider.js";
import { useAlertDialog } from "@/hooks/useAlertDialog.js";
import { useOAuth } from "@/hooks/useOAuth.js";
import { usePlatform } from "@/hooks/usePlatform.js";
import { useServices } from "@/hooks/useServices.js";
import { logger } from "@/logger.js";
import {
  activateVaultAccount,
  listVaultAccounts,
  readActiveAccountId,
  removeVaultAccount,
  snapshotActiveAccount,
  type VaultAccount,
} from "@/lib/wecodeAccountVault.js";

type BalanceState =
  | { status: "loading" }
  | { status: "ready"; remainingPercent: number | null; hasActiveStartPlan: boolean }
  | { status: "unauthenticated" }
  | { status: "error"; message: string };

/** 添加账号后轮询等待 OAuth 完成的上限 */
const ADD_ACCOUNT_POLL_INTERVAL_MS = 1_500;
const ADD_ACCOUNT_POLL_TIMEOUT_MS = 5 * 60 * 1_000;

export function AccountVaultSection() {
  const { intl } = useZCodeIntl();
  const { credentialService, usageStatsService, providerSettingsService } = useServices();
  const platform = usePlatform();
  const requestAlert = useAlertDialog();
  const { startLogin, status: oauthStatus } = useOAuth();

  const [accounts, setAccounts] = useState<VaultAccount[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [balances, setBalances] = useState<Record<string, BalanceState>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const addAbortRef = useRef(false);

  const store = useMemo(
    () => ({
      load: (key: string) => credentialService.load(key),
      save: (key: string, value: string) => credentialService.save(key, value),
      delete: (key: string) => credentialService.delete(key),
    }),
    [credentialService],
  );

  const refreshBalances = useCallback(
    async (list: VaultAccount[]) => {
      setBalances((current) => {
        const next = { ...current };
        for (const account of list) {
          next[account.id] = { status: "loading" };
        }
        return next;
      });
      await Promise.all(
        list.map(async (account) => {
          if (!account.zcodeJwtToken) {
            setBalances((current) => ({ ...current, [account.id]: { status: "unauthenticated" } }));
            return;
          }
          try {
            const result = await usageStatsService.queryWeCodeAccountBalance({
              authorization: `Bearer ${account.zcodeJwtToken}`,
            });
            setBalances((current) => ({
              ...current,
              [account.id]: result.ok
                ? {
                    status: "ready",
                    remainingPercent: result.primaryRemainingPercent,
                    hasActiveStartPlan: result.hasActiveStartPlan,
                  }
                : result.unauthenticated
                  ? { status: "unauthenticated" }
                  : { status: "error", message: result.error ?? "unknown" },
            }));
          } catch (error) {
            logger.warn("[AccountVault] 查询账号额度失败", {
              accountId: account.id,
              error: error instanceof Error ? error.message : String(error),
            });
            setBalances((current) => ({
              ...current,
              [account.id]: {
                status: "error",
                message: error instanceof Error ? error.message : String(error),
              },
            }));
          }
        }),
      );
    },
    [usageStatsService],
  );

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      // 先把「当前登录账号」快照进保险库，保证列表里始终有它。
      await snapshotActiveAccount(store);
      const [list, current] = await Promise.all([
        listVaultAccounts(store),
        readActiveAccountId(store),
      ]);
      setAccounts(list);
      setActiveId(current);
      void refreshBalances(list);
    } catch (error) {
      logger.warn("[AccountVault] 读取账号列表失败", {
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setLoading(false);
    }
  }, [refreshBalances, store]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // 卸载时停止添加账号的轮询
  useEffect(
    () => () => {
      addAbortRef.current = true;
    },
    [],
  );

  const handleAddAccount = useCallback(async () => {
    setNotice(null);
    setBusy(true);
    try {
      // 先把当前账号存进保险库，再发起登录（登录会覆盖官方凭据槽位）。
      const before = await snapshotActiveAccount(store);
      const beforeId = before?.id ?? null;
      addAbortRef.current = false;
      setAdding(true);
      await startLogin(ZAI_PROVIDER_ID);

      // 登录由 Root 层回调完成，这里轮询等待官方槽位换成新账号。
      const deadline = Date.now() + ADD_ACCOUNT_POLL_TIMEOUT_MS;
      let saved: VaultAccount | null = null;
      while (Date.now() < deadline && !addAbortRef.current) {
        await new Promise((resolve) => setTimeout(resolve, ADD_ACCOUNT_POLL_INTERVAL_MS));
        const active = await snapshotActiveAccount(store);
        if (active && active.id !== beforeId) {
          saved = active;
          break;
        }
      }
      setAdding(false);
      if (saved) {
        setNotice(intl.formatMessage({ id: "settings.accountVault.added" }, { name: saved.displayName }));
        await reload();
      } else if (!addAbortRef.current) {
        setNotice(intl.formatMessage({ id: "settings.accountVault.addTimeout" }));
      }
    } catch (error) {
      setAdding(false);
      logger.warn("[AccountVault] 添加账号失败", {
        error: error instanceof Error ? error.message : String(error),
      });
      setNotice(intl.formatMessage({ id: "settings.accountVault.addFailed" }));
    } finally {
      setBusy(false);
    }
  }, [intl, reload, startLogin, store]);

  const handleSwitch = useCallback(
    async (account: VaultAccount) => {
      setNotice(null);
      setBusy(true);
      try {
        // 切换前把当前账号存好，避免它在槽位被覆盖后丢失。
        await snapshotActiveAccount(store);
        await activateVaultAccount(store, account);
        setActiveId(account.id);
        // 凭据写回官方槽位后必须刷新 Provider Runtime，否则模型设置看不到
        // 智谱模型（官方只在启动时读一次凭据，之前要重启才生效）。
        await providerSettingsService.refresh("account-vault-switch");
        setNotice(
          intl.formatMessage({ id: "settings.accountVault.switched" }, { name: account.displayName }),
        );
      } catch (error) {
        logger.warn("[AccountVault] 切换账号失败", {
          error: error instanceof Error ? error.message : String(error),
        });
        setNotice(intl.formatMessage({ id: "settings.accountVault.switchFailed" }));
      } finally {
        setBusy(false);
      }
    },
    [intl, store, providerSettingsService],
  );

  const handleRemove = useCallback(
    async (account: VaultAccount) => {
      const confirmed = await requestAlert({
        title: intl.formatMessage({ id: "settings.accountVault.removeTitle" }),
        description: intl.formatMessage(
          { id: "settings.accountVault.removeConfirm" },
          { name: account.displayName },
        ),
        actionLabel: intl.formatMessage({ id: "settings.accountVault.removeAction" }),
      });
      if (!confirmed) {
        return;
      }
      await removeVaultAccount(store, account.id);
      await reload();
    },
    [intl, reload, requestAlert, store],
  );

  const handleRestart = useCallback(() => {
    // 模型请求在请求期现读凭据，切换后已生效；重启只为同步界面上的账号展示态。
    void platform.executeDesktopCommand(DesktopCommandIds.RelaunchApp);
  }, [platform]);

  return (
    <div className="space-y-4">
      <Alert>
        <AlertDescription>
          {intl.formatMessage({ id: "settings.accountVault.riskNotice" })}
        </AlertDescription>
      </Alert>

      {notice ? (
        <Alert>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={busy || adding} onClick={() => void handleAddAccount()}>
          <PlusIcon className="size-3.5" />
          {adding
            ? intl.formatMessage({ id: "settings.accountVault.adding" })
            : intl.formatMessage({ id: "settings.accountVault.add" })}
        </Button>
        <Button size="sm" variant="outline" disabled={loading} onClick={() => void reload()}>
          <RefreshCwIcon className="size-3.5" />
          {intl.formatMessage({ id: "common.refresh" })}
        </Button>
      </div>

      {loading ? (
        <p className="text-ui-sm text-foreground-subtle">
          {intl.formatMessage({ id: "common.loading" })}
        </p>
      ) : accounts.length === 0 ? (
        <p className="text-ui-sm text-foreground-subtle">
          {intl.formatMessage({ id: "settings.accountVault.empty" })}
        </p>
      ) : (
        <div className="space-y-2">
          {accounts.map((account) => {
            const isActive = account.id === activeId;
            const balance = balances[account.id];
            return (
              <Card key={account.id}>
                <CardContent className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    {account.avatarUrl ? (
                      <img
                        src={account.avatarUrl}
                        alt=""
                        className="size-8 shrink-0 rounded-full object-cover"
                      />
                    ) : (
                      <div className="size-8 shrink-0 rounded-full bg-secondary" />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-ui-base font-medium">
                          {account.displayName}
                        </span>
                        {isActive ? (
                          <Badge variant="secondary">
                            {intl.formatMessage({ id: "settings.accountVault.inUse" })}
                          </Badge>
                        ) : null}
                      </div>
                      <div className="text-ui-sm text-foreground-subtle">
                        {renderBalance(balance, intl)}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {isActive ? (
                      <Button size="sm" variant="ghost" disabled title="">
                        <CheckIcon className="size-3.5" />
                        {intl.formatMessage({ id: "settings.accountVault.current" })}
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void handleSwitch(account)}
                      >
                        {intl.formatMessage({ id: "settings.accountVault.switch" })}
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => void handleRemove(account)}
                    >
                      <Trash2Icon className="size-3.5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={handleRestart}>
          {intl.formatMessage({ id: "settings.accountVault.restart" })}
        </Button>
        <span className="text-ui-sm text-foreground-subtle">
          {intl.formatMessage({ id: "settings.accountVault.restartHint" })}
        </span>
      </div>

      {oauthStatus === "error" ? (
        <Alert>
          <AlertDescription>
            {intl.formatMessage({ id: "settings.accountVault.oauthError" })}
          </AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}

function renderBalance(
  balance: BalanceState | undefined,
  intl: ReturnType<typeof useZCodeIntl>["intl"],
): string {
  if (!balance || balance.status === "loading") {
    return intl.formatMessage({ id: "settings.accountVault.balanceLoading" });
  }
  if (balance.status === "unauthenticated") {
    return intl.formatMessage({ id: "settings.accountVault.balanceExpired" });
  }
  if (balance.status === "error") {
    return intl.formatMessage({ id: "settings.accountVault.balanceError" });
  }
  if (balance.remainingPercent === null) {
    return balance.hasActiveStartPlan
      ? intl.formatMessage({ id: "settings.accountVault.balanceUnknown" })
      : intl.formatMessage({ id: "settings.accountVault.noPlan" });
  }
  return intl.formatMessage(
    { id: "settings.accountVault.balanceRemaining" },
    { percent: Math.round(balance.remainingPercent) },
  );
}

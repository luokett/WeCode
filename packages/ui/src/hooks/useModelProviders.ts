import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import type { ProviderSettingsFormProvider } from "@/lib/providerSettingsFormTypes.js";
import type { ModelConnectivityResult } from "@zcode/shared";
import type { ProviderSettingsView } from "@zcode/services";
import { useServices } from "@/hooks/useServices.js";
import { logger } from "@/logger.js";
import { useProviderSettingsServiceView } from "@/hooks/useProviderSettingsView.js";
import { resolveGateModelIds } from "@/lib/wecodeZGateProvision.js";
import {
  projectProviderSettingsViewToFormProviders,
  resolveProviderSettingsFormProviders,
  resolveProviderOrdering,
} from "@/lib/providerSettingsFormProjection.js";
import { persistProviderDisplayOrder } from "@/lib/providerDisplayOrderPersistence.js";
import { persistPersonalProviderDeletion } from "@/lib/providerPersonalPersistence.js";
import { persistPersonalProvider } from "@/lib/providerPersonalSave.js";
import type { ProviderOrderView } from "@/lib/modelProviderOrdering.js";

// ── WeCode 网关模型清单缓存（模块级，跨组件挂载持久）─────────────────────────
// 放模块级而不是组件 state：ModelProviderSection 每次挂载都会重置 state，
// 若过滤依据被重置为 null，列表会闪回未过滤状态（用户实测"反复跳"的根源）。
let wecodeGatewayModelCache: ReadonlySet<string> | null = null;
let wecodeGatewayFetchedAt = 0;
const WECODE_SYNC_TTL_MS = 60_000;

export function useModelProviders(target: {
  workspacePath: string;
  workspaceIdentity?: string;
  /** 本地 Provider Settings 的连通性测试使用的本地 cwd；不复用远程激活路径。 */
  connectivityWorkspacePath?: string;
  /** 远程激活时没有本地 cwd 必须 fail-closed，不能回退到远程 workspacePath。 */
  connectivityWorkspaceRequired?: boolean;
  /** 没有本地 workspace 时展示给用户的本地化错误文案。 */
  connectivityUnavailableMessage?: string;
}) {
  const { providerSettingsService, zgateService } = useServices();
  const providerSettingsRead = useProviderSettingsServiceView(providerSettingsService);
  const providerSettingsView =
    providerSettingsRead.state.status === "ready" ? providerSettingsRead.state.view : null;
  const [wecodeGatewayVersion, setWecodeGatewayVersion] = useState(0);
  const effectiveModelProviders = useMemo(
    () =>
      resolveProviderSettingsFormProviders({ view: providerSettingsView }).map((provider) => {
        // WeCode：按网关清单过滤模型列表 —— 网站没有的模型不显示。
        // 清单从未拉到（首次打开且离线）时不过滤，避免列表全空。
        if (!wecodeGatewayModelCache) return provider;
        if (provider.providerName?.trim().toLowerCase() !== "wecode") return provider;
        return {
          ...provider,
          models: provider.models.filter((model) => wecodeGatewayModelCache!.has(model.modelId)),
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- wecodeGatewayVersion 仅用于感知模块级缓存更新
    [providerSettingsView, wecodeGatewayVersion],
  );
  const providerOrdering = useMemo(
    () =>
      resolveProviderOrdering({
        view: providerSettingsView,
        providers: effectiveModelProviders,
      }),
    [effectiveModelProviders, providerSettingsView],
  );
  const commitProviderSettingsView = useCallback(
    (view: ProviderSettingsView): void => {
      // 远端 mutation 的返回值是目标 Environment 已刷新后的权威 View，
      // 只依赖 onDidChange 会在 attachment 换代/事件丢失时留下删除前的 UI 快照。
      // 统一在 Hook 边界提交返回 View，仍由 useProviderSettingsServiceView 做 Service/revision 守卫。
      providerSettingsRead.commit(view);
    },
    [providerSettingsRead.commit],
  );
  const [refreshing, setRefreshing] = useState(false);
  const latestRefreshTokenRef = useRef(0);

  const refresh = useCallback(async () => {
    const refreshToken = latestRefreshTokenRef.current + 1;
    latestRefreshTokenRef.current = refreshToken;
    setRefreshing(true);
    try {
      const view = await providerSettingsService.refresh("settings-manual");
      commitProviderSettingsView(view);
    } catch (err) {
      logger.error("[useModelProviders] 加载模型供应商失败", err);
    } finally {
      // 用户连续触发刷新时，旧请求可能先返回。
      // 若不做 token 守卫，旧请求 finally 会把 refreshing 提前置 false，导致标题 loading 提示闪灭。
      if (refreshToken === latestRefreshTokenRef.current) {
        setRefreshing(false);
      }
    }
  }, [commitProviderSettingsView, providerSettingsService]);

  // WeCode：模型设置打开时用网关密钥拉一次模型清单（TTL 1 分钟），
  // 记入模块级缓存供投影层过滤——网站没有的模型不显示。
  //
  // ⚠ 不能在这里做删除/新增 mutation：模板目录模型删不掉（builtin），
  //   且每次 mutation 都会 commit 新 View → 组件重挂载 → 过滤状态被重置 →
  //   列表在过滤前后反复横跳（用户实测的闪烁 bug）。
  //   显示交给投影层过滤；只保留"网关有而本地缺"的补齐（低频、无级联）。
  const wecodeModelSyncedRef = useRef(false);
  const providerSettingsReady = providerSettingsRead.state.status === "ready";
  useEffect(() => {
    if (wecodeModelSyncedRef.current) return;
    if (!providerSettingsReady) return;
    wecodeModelSyncedRef.current = true;
    const currentView = providerSettingsRead.state.status === "ready" ? providerSettingsRead.state.view : null;
    void (async () => {
      try {
        const cached = wecodeGatewayModelCache && Date.now() - wecodeGatewayFetchedAt < WECODE_SYNC_TTL_MS;
        if (cached) {
          setWecodeGatewayVersion((v) => v + 1);
          return;
        }
        const modelsRes = await zgateService.listModels();
        if (!modelsRes.ok) return;
        const gatewayIds = resolveGateModelIds(modelsRes.data);
        wecodeGatewayModelCache = new Set(gatewayIds);
        wecodeGatewayFetchedAt = Date.now();
        setWecodeGatewayVersion((v) => v + 1);
        // 仅补齐：网关有、本地供应商模型列表里没有的（模板目录模型靠过滤隐藏）
        const wecodeProvider = currentView?.providers.find(
          (provider) => provider.providerName?.trim().toLowerCase() === "wecode",
        );
        if (!wecodeProvider) return;
        const currentIds = new Set(wecodeProvider.models.map((model) => model.modelId));
        for (const modelId of gatewayIds) {
          if (currentIds.has(modelId)) continue;
          const next = await providerSettingsService.addPersonalModel(
            wecodeProvider.providerId,
            modelId,
            {},
            true,
          );
          commitProviderSettingsView(next);
          logger.info("[WeCode] 已从网关补齐模型", { modelId });
        }
      } catch (error) {
        logger.warn("[WeCode] 同步网关模型清单失败", { error: String(error) });
      }
    })();
  }, [providerSettingsReady, providerSettingsService, zgateService, commitProviderSettingsView, providerSettingsRead.state]);

  const saveProvider = useCallback(
    async (provider: ProviderSettingsFormProvider) => {
      // 新建 Provider 尚未进入 Registry，自然也不会出现在当前 Settings View。
      // 保存边界允许缺少继承层，并直接从新建表单构造完整配置。
      const savedView = await persistPersonalProvider({ provider, providerSettingsService });
      commitProviderSettingsView(savedView);
      return projectProviderSettingsViewToFormProviders(savedView);
    },
    [commitProviderSettingsView, providerSettingsService],
  );

  const createPersonalProvider = useCallback(
    async (input?: Parameters<typeof providerSettingsService.createPersonalProvider>[0]) => {
      const created = await providerSettingsService.createPersonalProvider(input);
      commitProviderSettingsView(created.view);
      return created;
    },
    [commitProviderSettingsView, providerSettingsService],
  );

  const addPersonalModel = useCallback(
    (
      providerId: string,
      modelId: string,
      config: ProviderSettingsFormProvider["models"][number]["personalConfig"],
      useRecommendedConfig?: boolean,
    ) =>
      providerSettingsService
        .addPersonalModel(providerId, modelId, config, useRecommendedConfig)
        .then((view) => {
          commitProviderSettingsView(view);
          return view;
        }),
    [commitProviderSettingsView, providerSettingsService],
  );

  const savePersonalModelDraft = useCallback(
    async (input: Parameters<typeof providerSettingsService.savePersonalModelDraft>[0]) => {
      const view = await providerSettingsService.savePersonalModelDraft(input);
      commitProviderSettingsView(view);
      return view;
    },
    [commitProviderSettingsView, providerSettingsService],
  );

  const setPersonalModelEnabled = useCallback(
    async (providerId: string, modelId: string, enabled: boolean) => {
      const view = await providerSettingsService.setPersonalModelEnabled(
        providerId,
        modelId,
        enabled,
      );
      commitProviderSettingsView(view);
      return view;
    },
    [commitProviderSettingsView, providerSettingsService],
  );

  const deletePersonalModel = useCallback(
    async (providerId: string, modelId: string) => {
      const view = await providerSettingsService.deletePersonalModel(providerId, modelId);
      commitProviderSettingsView(view);
      return view;
    },
    [commitProviderSettingsView, providerSettingsService],
  );

  const deleteProvider = useCallback(
    async (id: string) => {
      const view = await persistPersonalProviderDeletion({
        providerId: id,
        providerSettingsService,
      });
      commitProviderSettingsView(view);
    },
    [commitProviderSettingsView, providerSettingsService],
  );

  const reorderProviderModels = useCallback(
    async (providerId: string, modelIds: readonly string[]) => {
      const view = await providerSettingsService.reorderPersonalModels(providerId, modelIds);
      commitProviderSettingsView(view);
    },
    [commitProviderSettingsView, providerSettingsService],
  );

  const saveDisplayOrder = useCallback(
    async (state: ProviderOrderView) => {
      const normalizedState: ProviderOrderView = {
        providerIds: [...new Set(state.providerIds.map((id) => id.trim()).filter(Boolean))],
      };
      try {
        const view = await persistProviderDisplayOrder({
          state: normalizedState,
          providerSettingsService,
        });
        commitProviderSettingsView(view);
      } catch (err) {
        logger.warn("[useModelProviders] 保存 Personal Provider 顺序失败", err);
        throw err;
      }
    },
    [commitProviderSettingsView, providerSettingsService],
  );

  const testModelConnectivity = useCallback(
    async (providerId: string, modelId: string): Promise<ModelConnectivityResult> => {
      const connectivityWorkspacePath = target.connectivityWorkspacePath?.trim();
      if (
        !connectivityWorkspacePath &&
        (target.connectivityWorkspaceRequired || target.workspaceIdentity?.trim())
      ) {
        return {
          success: false,
          error: {
            message:
              target.connectivityUnavailableMessage ??
              "A local workspace is unavailable for connectivity testing.",
          },
        };
      }
      return providerSettingsService.testModelConnectivity({
        workspacePath: connectivityWorkspacePath || target.workspacePath,
        providerId,
        modelId,
      });
    },
    [
      providerSettingsService,
      target.connectivityUnavailableMessage,
      target.connectivityWorkspacePath,
      target.connectivityWorkspaceRequired,
      target.workspacePath,
      target.workspaceIdentity,
    ],
  );

  return {
    modelProviders: effectiveModelProviders,
    providerTemplates: providerSettingsView?.providerTemplates ?? [],
    displayOrder: providerOrdering.displayOrder,
    reorderableProviderIds: providerOrdering.reorderableProviderIds,
    loading: providerSettingsRead.state.status === "loading",
    loadError:
      providerSettingsRead.state.status === "error" ? providerSettingsRead.state.error : null,
    reload: providerSettingsRead.reload,
    refreshing,
    refresh,
    saveProvider,
    createPersonalProvider,
    addPersonalModel,
    savePersonalModelDraft,
    setPersonalModelEnabled,
    deletePersonalModel,
    deleteProvider,
    reorderProviderModels,
    saveDisplayOrder,
    testModelConnectivity,
    providerSettingsView,
  };
}

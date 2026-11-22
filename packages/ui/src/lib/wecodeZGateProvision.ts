/**
 * WeCode 网关「一键接入」（自有文件；移植官方更新时不要被覆盖）。
 *
 * 目的：用户拿到 sk-zg-xxx 后不必手动去「模型设置」填 baseUrl/模型，
 * 点一次即自动创建指向网关的 provider，实现"开箱即用"。
 *
 * 做法：复用官方既有的 provider 写入路径（与 login/LoginApiKeyForm.tsx 同一套）：
 *   createPersonalProvider({ templateId, initialConfig }) —— 建 provider 并写入
 *   access.apiKey 与 api.baseUrl（initialConfig 支持 api 覆盖，见 config-service.ts）
 * 模型清单从网关 /v1/models 拉取，避免硬编码。
 */
import type { IProviderSettingsService } from "@zcode/services";
import type { ZGateModelDescriptor } from "@zcode/shared";
import { logger } from "@/logger.js";

/** 用于创建 provider 的内置模板：网关是 OpenAI 兼容的 chat completions 接口。 */
const TEMPLATE_ID = "openai";
const PROVIDER_NAME = "WeCode";
/** 客户端专用令牌名（New API 令牌，不限额）；换钥时按此名查/建。 */
export const WECODE_CLIENT_TOKEN_NAME = "WeCode 客户端";
const TOKEN_MIGRATION_STATE_KEY = "wecode.newapi.tokenMigration.v1";

/** 模型 ID 形如 `provider/model` 时，只取最后一段（网关返回的是裸 ID，这里做兼容）。 */
function normalizeModelId(raw: string): string {
  const trimmed = raw.trim();
  const slash = trimmed.lastIndexOf("/");
  return slash >= 0 ? trimmed.slice(slash + 1) : trimmed;
}

/** 把网关模型清单整理成 provider 可用的模型 ID 列表（去重、去空）。 */
export function resolveGateModelIds(models: readonly ZGateModelDescriptor[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const model of models) {
    const id = normalizeModelId(model.id ?? "");
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}

export interface LinkZGateProviderParams {
  providerSettingsService: Pick<
    IProviderSettingsService,
    "createPersonalProvider" | "savePersonalProviderOverlay" | "addPersonalModel" | "getView"
  >;
  /** 网关 base URL，形如 https://api.luonew.fun/v1 */
  baseUrl: string;
  apiKey: string;
  /** 网关公布的模型清单 */
  models: readonly ZGateModelDescriptor[];
  /** 已接入的 provider ID（若存在则复用，不再新建） */
  existingProviderId?: string | null;
}

export interface LinkZGateProviderResult {
  providerId: string;
  modelCount: number;
}

/**
 * 把网关接入为个人 provider。
 *
 * - 首次：创建 provider，写入 apiKey + baseUrl + 模型清单
 * - 再次（已有 providerId）：只覆盖凭据与模型，避免建出多份配置
 */
export async function linkZGateProvider(
  params: LinkZGateProviderParams,
): Promise<LinkZGateProviderResult> {
  const baseUrl = params.baseUrl.trim().replace(/\/+$/, "");
  const apiKey = params.apiKey.trim();
  if (!baseUrl || !apiKey) {
    throw new Error("网关地址或密钥为空");
  }

  const modelIds = resolveGateModelIds(params.models);
  const access = { type: "api-key" as const, apiKey };
  const api = { type: "openai-chat-completions" as const, baseUrl };

  let providerId = params.existingProviderId?.trim() ?? "";
  if (providerId) {
    // 已接入过：覆盖凭据与端点即可，保留用户对模型的其他调整。
    await params.providerSettingsService.savePersonalProviderOverlay(providerId, {
      access,
      api,
    });
  } else {
    const created = await params.providerSettingsService.createPersonalProvider({
      templateId: TEMPLATE_ID,
      providerName: PROVIDER_NAME,
      initialConfig: {
        access,
        api,
        personalModelIds: modelIds,
        modelOrder: modelIds,
      },
    });
    providerId = created.providerId;
  }

  // 补齐模型条目：personalModelIds 只是"成员声明"，模型本身要作为 Personal Model 存在
  // 才会进入 Registry 被选中。已存在的模型跳过。
  const view = await params.providerSettingsService.getView();
  const existingModels = new Set(
    view.providers
      .find((provider) => provider.providerId === providerId)
      ?.models.map((model) => model.modelId) ?? [],
  );
  for (const modelId of modelIds) {
    if (existingModels.has(modelId)) continue;
    try {
      await params.providerSettingsService.addPersonalModel(providerId, modelId, {}, true);
    } catch (error) {
      // 单个模型添加失败不阻断整体接入（例如网关清单里含本地不认识的模型）。
      logger.warn("[ZGate] 添加模型失败", { providerId, modelId, error });
    }
  }

  return { providerId, modelCount: modelIds.length };
}

// ── 账户接入 / 令牌迁移（New API）────────────────────────────────────────────
/** 接入所需的最小依赖面（便于测试时替换；真实实现由 services 提供）。 */
export interface WeCodeProvisionDeps {
  zgateService: {
    hasSavedSession(): Promise<boolean>;
    ensureClientToken(name: string): Promise<{
      ok: boolean;
      data?: { tokenId: number; apiKey: string };
      error?: string;
    }>;
    listModels(): Promise<{ ok: boolean; data?: readonly ZGateModelDescriptor[]; error?: string }>;
    getPanelOrigin(): Promise<string>;
    getLinkedProviderId(): Promise<string | null>;
    setLinkedProviderId(providerId: string | null): Promise<void>;
  };
  providerSettingsService: LinkZGateProviderParams["providerSettingsService"] & {
    refresh?: (reason?: string) => Promise<unknown>;
  };
}

/**
 * 登录成功后的一键接入（New API 版）：
 * 查/建不限额令牌 → 取明文 → 拉模型（/v1/models 需令牌）→ 写入/覆盖 provider。
 * 模型只补不删，保留用户手填的模型名。
 */
export async function provisionWeCodeAccount(
  deps: WeCodeProvisionDeps,
): Promise<LinkZGateProviderResult> {
  const token = await deps.zgateService.ensureClientToken(WECODE_CLIENT_TOKEN_NAME);
  if (!token.ok || !token.data?.apiKey) {
    throw new Error(token.error || "创建账户令牌失败");
  }
  const models = await deps.zgateService.listModels();
  if (!models.ok) {
    throw new Error(models.error || "拉取模型清单失败");
  }
  const panelOrigin = await deps.zgateService.getPanelOrigin();
  const linked = await linkZGateProvider({
    providerSettingsService: deps.providerSettingsService,
    baseUrl: `${panelOrigin.replace(/\/+$/, "")}/v1`,
    apiKey: token.data.apiKey,
    models: models.data ?? [],
    existingProviderId: await deps.zgateService.getLinkedProviderId(),
  });
  await deps.zgateService.setLinkedProviderId(linked.providerId);
  try {
    await deps.providerSettingsService.refresh?.("wecode-account-provision");
  } catch (error) {
    logger.warn("[WeCode] 接入后刷新 provider 配置失败", { error: String(error) });
  }
  return linked;
}

interface TokenMigrationState {
  done?: boolean;
  failures?: number;
}

function readTokenMigrationState(): TokenMigrationState {
  try {
    const raw = globalThis.localStorage?.getItem(TOKEN_MIGRATION_STATE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as TokenMigrationState;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeTokenMigrationState(state: TokenMigrationState): void {
  try {
    globalThis.localStorage?.setItem(TOKEN_MIGRATION_STATE_KEY, JSON.stringify(state));
  } catch {
    // 本地存储不可用时静默降级：下次启动会再尝试一次。
  }
}

export interface TokenMigrationResult {
  /** signed-out：没有已保存会话；already：已迁移过；migrated/retry/failed：本次结果 */
  status: "signed-out" | "already" | "migrated" | "retry" | "failed";
  error?: string;
}

/**
 * 老 sk-zg 密钥 → New API 不限额令牌的静默换钥。
 *
 * 触发条件：已保存网关会话且本地未记录迁移完成（老版本升级后首次启动即命中）。
 * 全程静默、失败不阻塞启动；连续失败 ≥2 次才返回 failed，供调用方提示重新接入。
 */
export async function ensureWeCodeTokenMigrated(
  deps: WeCodeProvisionDeps,
): Promise<TokenMigrationResult> {
  const state = readTokenMigrationState();
  if (state.done) return { status: "already" };
  if (!(await deps.zgateService.hasSavedSession())) return { status: "signed-out" };
  try {
    await provisionWeCodeAccount(deps);
    writeTokenMigrationState({ done: true, failures: 0 });
    logger.info("[WeCode] 账户令牌迁移完成（sk-zg → New API 令牌）");
    return { status: "migrated" };
  } catch (error) {
    const failures = (state.failures ?? 0) + 1;
    writeTokenMigrationState({ done: false, failures });
    const message = error instanceof Error ? error.message : String(error);
    logger.warn("[WeCode] 账户令牌迁移失败", { failures, error: message });
    return { status: failures >= 2 ? "failed" : "retry", error: message };
  }
}


// ── 网关模型清单缓存（模块级，跨组件挂载持久）───────────────────────────────
// WeCode 供应商继承 openai 模板的内置模型目录，其中不少模型网关并不提供。
// 模型设置页与会话模型选择器都以这份清单为准做过滤（网站没有的不显示）。
//
// ⚠ 必须放模块级：放组件 state 的话，组件重挂载会重置为 null，
//   列表会在过滤前后反复横跳（已踩坑）。
let wecodeGatewayModelIdsCache: ReadonlySet<string> | null = null;
let wecodeGatewayFetchedAt = 0;
const WECODE_SYNC_TTL_MS = 60_000;

/** 最近一次同步到的网关模型 ID 集合；从未同步成功时为 null（调用方应跳过过滤）。 */
export function getWeCodeGatewayModelIds(): ReadonlySet<string> | null {
  return wecodeGatewayModelIdsCache;
}

/** 让缓存立即过期（下次 ensure 必重拉）。用于"打开下拉/窗口聚焦"这类要求新鲜的场景。 */
export function invalidateWeCodeGatewayModels(): void {
  wecodeGatewayFetchedAt = 0;
}

/**
 * 拉取（带 1 分钟 TTL）网关模型清单并更新缓存。
 * 失败时保留旧缓存，返回值可能为 null（调用方跳过过滤）。
 */
export async function ensureWeCodeGatewayModels(
  zgateService: { listModels(): Promise<{ ok: boolean; data?: unknown; error?: string }> },
): Promise<ReadonlySet<string> | null> {
  if (wecodeGatewayModelIdsCache && Date.now() - wecodeGatewayFetchedAt < WECODE_SYNC_TTL_MS) {
    return wecodeGatewayModelIdsCache;
  }
  const res = await zgateService.listModels();
  if (!res.ok) return wecodeGatewayModelIdsCache;
  wecodeGatewayModelIdsCache = new Set(resolveGateModelIds(res.data as ZGateModelDescriptor[]));
  wecodeGatewayFetchedAt = Date.now();
  return wecodeGatewayModelIdsCache;
}

// ── 网关模型同步（补齐缺失项）─────────────────────────────────────────────
// 光有上面的"过滤"不够：网站上线新模型时，本地 provider 的模型成员表里根本没有它，
// 过滤只能藏模型、不能加模型 → 表现为"网站换了模型，选择器不变，要重启才看到"。
// 这里把"补齐"做成共享的一次同步：单飞 + 最小间隔，挂载/打开下拉/窗口聚焦共用。
let wecodeSyncInFlight: Promise<WeCodeGatewaySyncResult> | null = null;
let wecodeSyncLastAt = 0;
const WECODE_SYNC_MIN_INTERVAL_MS = 5_000;

export interface WeCodeGatewaySyncResult {
  /** 本次新补进来的模型（已存在的不会重复上报） */
  added: readonly string[];
  /** 网关当前公布的模型数（失败时为上一次缓存大小或 0） */
  gatewayCount: number;
  /** 是否真的跑了一次同步（被单飞/最小间隔拦下时为 false，调用方据此跳过重算） */
  synced: boolean;
  /** 最后一次写入后的 provider 视图，调用方若要维护自己的读取态可直接提交 */
  lastView?: Awaited<ReturnType<IProviderSettingsService["addPersonalModel"]>>;
}

/**
 * 把网关清单里"本地缺的模型"补进 WeCode provider。
 *
 * 只增不删：网站删掉/改名后，旧条目会被上面的过滤器隐藏，不会残留在菜单里；
 * 反过来若在这里删，网关偶发返回不完整清单就会误删用户模型，风险大于收益。
 * 写入走官方 `addPersonalModel`（会保留用户已保存的模型顺序；重复添加会抛错，已捕获）。
 */
export async function syncWeCodeGatewayModels(params: {
  zgateService: { listModels(): Promise<{ ok: boolean; data?: unknown; error?: string }> };
  providerSettingsService: Pick<IProviderSettingsService, "addPersonalModel" | "getView">;
  /** 忽略 TTL 强制重拉（打开模型下拉时用，保证"主人看到的永远是网站上现在的"） */
  force?: boolean;
}): Promise<WeCodeGatewaySyncResult> {
  if (wecodeSyncInFlight) return wecodeSyncInFlight;
  if (!params.force && Date.now() - wecodeSyncLastAt < WECODE_SYNC_MIN_INTERVAL_MS) {
    return { added: [], gatewayCount: wecodeGatewayModelIdsCache?.size ?? 0, synced: false };
  }
  const run = (async (): Promise<WeCodeGatewaySyncResult> => {
    if (params.force) invalidateWeCodeGatewayModels();
    const ids = await ensureWeCodeGatewayModels(params.zgateService);
    if (!ids || ids.size === 0) {
      return { added: [], gatewayCount: ids?.size ?? 0, synced: true };
    }
    const view = await params.providerSettingsService.getView();
    const provider = view.providers.find(
      (item) => item.providerName?.trim().toLowerCase() === PROVIDER_NAME.toLowerCase(),
    );
    if (!provider) return { added: [], gatewayCount: ids.size, synced: true };
    const current = new Set(provider.models.map((model) => model.modelId));
    const missing = [...ids].filter((modelId) => !current.has(modelId));
    const added: string[] = [];
    let lastView: WeCodeGatewaySyncResult["lastView"];
    for (const modelId of missing) {
      try {
        lastView = await params.providerSettingsService.addPersonalModel(
          provider.providerId,
          modelId,
          {},
          true,
        );
        added.push(modelId);
      } catch (error) {
        logger.warn("[WeCode] 同步网关模型失败", { modelId, error: String(error) });
      }
    }
    if (added.length > 0) logger.info("[WeCode] 已从网关同步新模型", { added });
    return { added, gatewayCount: ids.size, synced: true, lastView };
  })()
    .catch((error) => {
      logger.warn("[WeCode] 网关模型同步异常", { error: String(error) });
      return { added: [], gatewayCount: 0, synced: true } satisfies WeCodeGatewaySyncResult;
    })
    .finally(() => {
      wecodeSyncInFlight = null;
      wecodeSyncLastAt = Date.now();
    });
  wecodeSyncInFlight = run;
  return run;
}

/** 按网关清单过滤 ModelSelectionView 中 WeCode 供应商的模型（未同步到清单时原样返回）。 */
export function filterModelSelectionViewForWeCode<
  T extends {
    providers: readonly {
      providerId: string;
      providerName?: string | null;
      models: readonly {
        modelId: string;
        config?: {
          optionSpecs?: { reasoningLevel?: { values?: readonly string[] } };
        };
      }[];
    }[];
    preferredSelection?: {
      providerId: string;
      modelId: string;
      options?: { reasoningLevel?: string };
    };
  },
>(view: T): T {
  const ids = wecodeGatewayModelIdsCache;
  if (!ids) return view;
  const wecode = view.providers.find(
    (provider) => provider.providerName?.trim().toLowerCase() === "wecode",
  );
  // 首选模型也可能来自 WeCode 模板目录（例如网站不提供的 gpt-6-astra）。它被过滤后
  // 菜单显示为空，但草稿仍会拿这个隐藏模型去发请求；这里同步把首选改写为网关实际
  // 提供的首个模型，避免隐式请求打到一个不存在的模型上。
  const preferred = view.preferredSelection;
  const preferredHidden =
    wecode !== undefined &&
    preferred !== undefined &&
    preferred.providerId === wecode.providerId &&
    !ids.has(preferred.modelId);
  const fallback = preferredHidden
    ? wecode.models.find((model) => ids.has(model.modelId))
    : undefined;
  const fallbackLevel = fallback?.config?.optionSpecs?.reasoningLevel?.values?.at(-1);
  const preferredSelection =
    fallback && wecode
      ? {
          providerId: wecode.providerId,
          modelId: fallback.modelId,
          ...(fallbackLevel ? { options: { reasoningLevel: fallbackLevel } } : {}),
        }
      : preferred;
  return {
    ...view,
    providers: view.providers.map((provider) =>
      provider.providerName?.trim().toLowerCase() === "wecode"
        ? { ...provider, models: provider.models.filter((model) => ids.has(model.modelId)) }
        : provider,
    ),
    ...(preferredSelection ? { preferredSelection } : {}),
  } as T;
}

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

/** 按网关清单过滤 ModelSelectionView 中 WeCode 供应商的模型（未同步到清单时原样返回）。 */
export function filterModelSelectionViewForWeCode<T extends {
  providers: readonly { providerName?: string | null; models: readonly { modelId: string }[] }[];
}>(view: T): T {
  const ids = wecodeGatewayModelIdsCache;
  if (!ids) return view;
  return {
    ...view,
    providers: view.providers.map((provider) =>
      provider.providerName?.trim().toLowerCase() === "wecode"
        ? { ...provider, models: provider.models.filter((model) => ids.has(model.modelId)) }
        : provider,
    ),
  };
}

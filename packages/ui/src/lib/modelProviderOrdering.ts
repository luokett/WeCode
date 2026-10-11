import type { ProviderSettingsFormProvider } from "@/lib/providerSettingsFormTypes.js";

export interface ProviderOrderView {
  readonly providerIds: readonly string[];
}

/**
 * WeCode 网关供应商固定置顶（用户要求：排在智谱等内置供应商之前）。
 *
 * 匹配依据是显示名而非 providerId：一键接入复用官方 openai 模板，
 * providerId 就是 "openai"，只有 providerName 是 "WeCode"。
 * 只调整展示顺序，不动用户的持久化排序配置，也不改其他供应商的相对顺序。
 */
function isWeCodePinnedProvider(
  provider: Pick<ProviderSettingsFormProvider, "providerId" | "providerName">,
): boolean {
  const name = (provider.providerName ?? "").trim().toLowerCase();
  const id = String(provider.providerId ?? "").trim().toLowerCase();
  return name === "wecode" || id === "wecode";
}

export function sortModelProvidersForDisplay<
  T extends Pick<ProviderSettingsFormProvider, "providerId" | "providerName">,
>(providers: readonly T[], displayOrder?: ProviderOrderView | null): T[] {
  const orderIndexById = new Map(
    (displayOrder?.providerIds ?? []).map((providerId, index) => [providerId, index]),
  );

  return providers
    .map((provider, index) => ({ provider, index }))
    .sort((left, right) => {
      // WeCode 供应商始终排最前（不参与后续排序比较）
      const leftPinned = isWeCodePinnedProvider(left.provider);
      const rightPinned = isWeCodePinnedProvider(right.provider);
      if (leftPinned !== rightPinned) return leftPinned ? -1 : 1;

      const leftOrder = orderIndexById.get(left.provider.providerId);
      const rightOrder = orderIndexById.get(right.provider.providerId);
      if (leftOrder !== undefined || rightOrder !== undefined) {
        return (
          (leftOrder ?? Number.MAX_SAFE_INTEGER) - (rightOrder ?? Number.MAX_SAFE_INTEGER) ||
          left.index - right.index
        );
      }

      return left.index - right.index;
    })
    .map(({ provider }) => provider);
}

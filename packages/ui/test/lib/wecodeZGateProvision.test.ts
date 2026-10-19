import { beforeEach, expect, it, vi } from "vitest";

/**
 * 网关模型同步的回归测试。
 *
 * 背景（用户报的 bug）：网站上线/改名模型后，会话里的模型选择器长期不变，
 * 必须重启应用才看到。根因是"网关清单只用于过滤，没有把新模型补进本地成员表"，
 * 且补齐逻辑只在"模型设置页挂载"时跑一次。
 *
 * 这里锁住三件事：
 *  1. 网关有、本地缺 → 补齐（这是 bug 的正面修复）
 *  2. 只增不删 → 网关删掉的模型不动本地（避免网关偶发返回不完整清单时误删用户模型）
 *  3. 触发语义 → 单飞去重、强制刷新绕过 TTL、失败不抛异常
 *
 * 模块级缓存/单飞状态是跨用例共享的，所以每个用例用 resetModules + 动态 import
 * 拿一份全新的模块实例，而不是给生产代码加测试专用 reset。
 */
async function freshModule() {
  vi.resetModules();
  return import("@/lib/wecodeZGateProvision.js");
}

function zgate(ids: string[], ok = true) {
  return { listModels: vi.fn(async () => (ok ? { ok: true, data: ids.map((id) => ({ id })) } : { ok: false, error: "boom" })) };
}

function providerSettings(localModels: string[]) {
  const added: string[] = [];
  const viewOf = () => ({
    providers: [
      {
        providerId: "p-wecode",
        providerName: "WeCode",
        models: [...localModels, ...added].map((modelId) => ({ modelId })),
      },
      {
        providerId: "p-other",
        providerName: "DeepSeek",
        models: [{ modelId: "deepseek-v4.1-flash" }],
      },
    ],
  });
  return {
    added,
    getView: vi.fn(async () => viewOf()),
    addPersonalModel: vi.fn(async (_providerId: string, modelId: string) => {
      added.push(modelId);
      return viewOf();
    }),
  };
}

beforeEach(() => {
  vi.resetAllMocks();
});

it("网关有、本地缺 → 补齐缺失模型，并在结果里报出来", async () => {
  const { syncWeCodeGatewayModels } = await freshModule();
  const settings = providerSettings(["混元3"]);
  const res = await syncWeCodeGatewayModels({
    zgateService: zgate(["混元3", "deepseek-v4.1-flash", "glm-5.3-flash"]),
    providerSettingsService: settings as never,
  });
  expect(res.synced).toBe(true);
  expect(res.added).toEqual(["deepseek-v4.1-flash", "glm-5.3-flash"]);
  expect(settings.added).toEqual(["deepseek-v4.1-flash", "glm-5.3-flash"]);
  // 只动 WeCode 这个 provider
  for (const call of settings.addPersonalModel.mock.calls) {
    expect(call[0]).toBe("p-wecode");
  }
});

it("已经同步过（无缺失）→ 不写任何模型", async () => {
  const { syncWeCodeGatewayModels } = await freshModule();
  const settings = providerSettings(["混元3", "glm-5.3-flash"]);
  const res = await syncWeCodeGatewayModels({
    zgateService: zgate(["混元3", "glm-5.3-flash"]),
    providerSettingsService: settings as never,
  });
  expect(res.added).toEqual([]);
  expect(settings.addPersonalModel).not.toHaveBeenCalled();
});

it("只增不删：网关不再公布的模型不会被移除", async () => {
  const { syncWeCodeGatewayModels } = await freshModule();
  const settings = providerSettings(["混元3", "已下线模型"]);
  const res = await syncWeCodeGatewayModels({
    zgateService: zgate(["混元3"]),
    providerSettingsService: settings as never,
  });
  expect(res.added).toEqual([]);
  // 没有任何删除/覆盖写入发生（本模块根本不提供删除路径，这里锁住这个约束）
  expect(settings.addPersonalModel).not.toHaveBeenCalled();
  expect(settings.getView).toHaveBeenCalled();
});

it("最小间隔内重复调用被拦下（synced=false），不会重复请求网关", async () => {
  const { syncWeCodeGatewayModels } = await freshModule();
  const z = zgate(["混元3"]);
  const settings = providerSettings([]);
  await syncWeCodeGatewayModels({ zgateService: z, providerSettingsService: settings as never });
  const res = await syncWeCodeGatewayModels({ zgateService: z, providerSettingsService: settings as never });
  expect(res.synced).toBe(false);
  expect(z.listModels).toHaveBeenCalledTimes(1);
});

it("force 绕过 TTL：打开模型下拉时会重新拉网关清单", async () => {
  const { syncWeCodeGatewayModels } = await freshModule();
  const z = zgate(["混元3"]);
  const settings = providerSettings([]);
  await syncWeCodeGatewayModels({ zgateService: z, providerSettingsService: settings as never });
  await syncWeCodeGatewayModels({ zgateService: z, providerSettingsService: settings as never, force: true });
  expect(z.listModels).toHaveBeenCalledTimes(2);
});

it("并发调用只请求一次网关（单飞）", async () => {
  const { syncWeCodeGatewayModels } = await freshModule();
  const z = zgate(["混元3", "新模型"]);
  const settings = providerSettings([]);
  const [a, b] = await Promise.all([
    syncWeCodeGatewayModels({ zgateService: z, providerSettingsService: settings as never }),
    syncWeCodeGatewayModels({ zgateService: z, providerSettingsService: settings as never }),
  ]);
  expect(z.listModels).toHaveBeenCalledTimes(1);
  expect(a.added).toEqual(["混元3", "新模型"]);
  expect(b.added).toEqual(["混元3", "新模型"]);
  expect(settings.addPersonalModel).toHaveBeenCalledTimes(2);
});

it("网关请求失败 → 不抛异常、不写模型", async () => {
  const { syncWeCodeGatewayModels } = await freshModule();
  const settings = providerSettings([]);
  const res = await syncWeCodeGatewayModels({
    zgateService: zgate([], false),
    providerSettingsService: settings as never,
  });
  expect(res.synced).toBe(true);
  expect(res.added).toEqual([]);
  expect(settings.addPersonalModel).not.toHaveBeenCalled();
});

it("网关返回 `provider/model` 形态时只取末段（与 provider 接入保持同一口径）", async () => {
  const { syncWeCodeGatewayModels } = await freshModule();
  const settings = providerSettings([]);
  const res = await syncWeCodeGatewayModels({
    zgateService: zgate(["luonew/混元3"]),
    providerSettingsService: settings as never,
  });
  expect(res.added).toEqual(["混元3"]);
});

it("过滤：清单到达后，网关没有的模型从 WeCode 分组里隐藏（其他 provider 不受影响）", async () => {
  const mod = await freshModule();
  const view = {
    providers: [
      { providerName: "WeCode", models: [{ modelId: "混元3" }, { modelId: "模板里才有" }] },
      { providerName: "DeepSeek", models: [{ modelId: "不该被过滤" }] },
    ],
  };
  // 未同步到清单时原样返回
  expect(mod.filterModelSelectionViewForWeCode(view).providers[0].models).toHaveLength(2);
  await mod.syncWeCodeGatewayModels({
    zgateService: zgate(["混元3"]),
    providerSettingsService: providerSettings([]) as never,
  });
  const filtered = mod.filterModelSelectionViewForWeCode(view);
  expect(filtered.providers[0].models.map((m: { modelId: string }) => m.modelId)).toEqual(["混元3"]);
  expect(filtered.providers[1].models).toHaveLength(1);
});

it("首选落在网关未提供的模板模型时，回落到网关实际提供的首个模型", async () => {
  const mod = await freshModule();
  const view = {
    providers: [
      {
        providerId: "p-wecode",
        providerName: "WeCode",
        models: [
          {
            modelId: "gpt-6-astra",
            config: { optionSpecs: { reasoningLevel: { values: ["low"] } } },
          },
          {
            modelId: "混元3",
            config: { optionSpecs: { reasoningLevel: { values: ["low", "high"] } } },
          },
        ],
      },
      {
        providerId: "p-other",
        providerName: "DeepSeek",
        models: [{ modelId: "deepseek-v4.1-flash" }],
      },
    ],
    preferredSelection: {
      providerId: "p-wecode",
      modelId: "gpt-6-astra",
      options: { reasoningLevel: "low" },
    },
  };
  await mod.syncWeCodeGatewayModels({
    zgateService: zgate(["混元3"]),
    providerSettingsService: providerSettings([]) as never,
  });
  const filtered = mod.filterModelSelectionViewForWeCode(view);
  expect(filtered.preferredSelection).toEqual({
    providerId: "p-wecode",
    modelId: "混元3",
    options: { reasoningLevel: "high" },
  });
});

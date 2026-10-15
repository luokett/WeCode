/**
 * 峰值滞后（PEAK_LAG）实测表 vs 内置表。
 *
 * 内置表只有早期实测的 13 条；`kit/scripts/measure-peak-lag.mjs --write` 会把
 * 全库音效实测结果写到 `kit/generated/peak-lag.json`。这里做合并：**实测值优先**。
 * （实测与旧值差异可能很大：bass-hit-short 旧表 2.6 帧、实测 23.3 帧——
 *   按旧值钉帧，最响那一下会错位 20 帧 ≈ 0.7s，听感上就是"没响。")
 */
import measured from "../generated/peak-lag.json";
import { PEAK_LAG, OUTPUT_OFFSET } from "./rhythm";

export const PEAK_LAG_MEASURED: Record<string, number> = {
  ...PEAK_LAG,
  ...(measured.peakLag ?? {}),
};

export { OUTPUT_OFFSET };

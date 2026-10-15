import type { FC } from "react";
import {
  NightSubway,
  NightSubwayWithSfx,
  NIGHT_SUBWAY_DURATION,
  NIGHT_SUBWAY_WITH_SFX_DURATION,
} from "./night-subway/NightSubway";
import {
  FiveDynasties,
  FiveDynastiesWithSfx,
  FIVE_DYNASTIES_DURATION,
  FIVE_DYNASTIES_WITH_SFX_DURATION,
} from "./five-dynasties/FiveDynasties";

export type ExampleEntry = {
  id: string;
  Component: FC<Record<string, unknown>>;
  durationInFrames: number;
  note: string;
};

/**
 * 范例片：用引擎**现场写**的片子（不是装配预制件）。
 * 放在这里是为了给"怎么用引擎"一个可运行的最小样本——学它的结构，不要照搬它的皮。
 */
export const EXAMPLES: ExampleEntry[] = [
  { id: "NightSubway", Component: NightSubway, durationInFrames: NIGHT_SUBWAY_DURATION, note: "深夜末班车：派生色板 + 排版/节奏引擎（无音效）" },
  { id: "NightSubwayWithSfx", Component: NightSubwayWithSfx, durationInFrames: NIGHT_SUBWAY_WITH_SFX_DURATION, note: "同上 + 按峰值钉帧的音效" },
  { id: "FiveDynasties", Component: FiveDynasties, durationInFrames: FIVE_DYNASTIES_DURATION, note: "五代十国（史料纸墨 + 暗场峰值；38s；无音效）" },
  { id: "FiveDynastiesWithSfx", Component: FiveDynastiesWithSfx, durationInFrames: FIVE_DYNASTIES_WITH_SFX_DURATION, note: "同上 + 实测滞后的音效（翻页/砾石/渐强/低频）" },
];

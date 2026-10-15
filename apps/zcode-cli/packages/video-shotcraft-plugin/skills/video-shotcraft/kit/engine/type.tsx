/**
 * 排版引擎：任何文字 → 多通道同步入场。
 *
 * 为什么不是"某个标题组件"：标题组件只能演它自己的文案。这里给的是**机制**——
 * 你把任意文案 + 任意风格 token 交给它，它算出逐词/逐字的入场时间表并渲染。
 * 视觉风格（字体、字号、颜色、对齐）由调用方决定，引擎不预设"皮"。
 *
 * 核心纪律（来自 blur-slide 卡片，实测好用的那个）：y / blur / opacity / letterSpacing
 * 四个通道**共用同一个进度 p**、同一条缓动 —— 文字是"从虚焦里浮出来"，
 * 而不是"滑进来顺便淡一下"。拆成多条缓动就会立刻显得廉价。
 */
import React from "react";
import { useCurrentFrame } from "remotion";
import { E } from "../../demos/_fixtures/Motion";

export type RevealUnit = { text: string; start: number; dur: number; style?: React.CSSProperties };

/** CJK 感知分词：有空格按词，无空格的中文按字（逐字入场符合中文排版习惯）。 */
export function splitUnits(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (/\s/.test(trimmed)) return trimmed.split(/\s+/).filter(Boolean);
  if (/[\u3400-\u9fff\u3040-\u30ff]/.test(trimmed)) return [...trimmed];
  return [trimmed];
}

export type RevealScheduleOptions = {
  /** 起始帧 */
  start?: number;
  /** 每个单元的入场时长（帧） */
  dur?: number;
  /** 单元之间的间隔（帧）。中文逐字建议 2–3，拉丁逐词建议 3–5 */
  gap?: number;
  /** 缓动（默认 quint-out 级：起手快、尾巴长） */
  ease?: (t: number) => number;
  /** 指定"主角单元"（原文中的字面量）：入场窗口更长、最后落定 */
  emphasis?: string;
  emphasisDur?: number;
  emphasisDelay?: number;
  /** 强调单元的字距收紧（em），如 [0.03, -0.025] */
  emphasisTrack?: [number, number];
};

export function planReveal(text: string, options: RevealScheduleOptions = {}): RevealUnit[] {
  const { start = 0, dur = 20, gap = 3, emphasis, emphasisDur = 30, emphasisDelay = 6, emphasisTrack } = options;
  const units = splitUnits(text);
  let cursor = start;
  return units.map((unit) => {
    if (emphasis && unit === emphasis) {
      // 主角：先等一拍，再以更长的窗口落定（承接"最后落定"的读法）
      const unitStart = cursor + emphasisDelay;
      const schedule: RevealUnit = { text: unit, start: unitStart, dur: emphasisDur };
      if (emphasisTrack) {
        schedule.style = { letterSpacing: `${emphasisTrack[0]}em` };
        (schedule as RevealUnit & { track?: [number, number] }).track = emphasisTrack;
      }
      cursor = Math.max(cursor + gap, unitStart - 4);
      return schedule;
    }
    const unitStart = cursor;
    cursor += gap;
    return { text: unit, start: unitStart, dur };
  });
}

export type RevealProps = {
  units: RevealUnit[];
  /** 位移（px）：越大越"重"，建议 0.3–0.5 倍字号 */
  dy?: number;
  /** 最大模糊（px）：主标题 14–20，副标题 6–10 */
  blur?: number;
  gap?: string;
  style?: React.CSSProperties;
  /** 每单元自定义风格（例如强调色） */
  unitStyle?: (unit: RevealUnit, index: number) => React.CSSProperties;
  ease?: (t: number) => number;
};

/** 渲染一段多通道同步入场的文字。 */
export const Reveal: React.FC<RevealProps> = ({ units, dy = 56, blur = 16, gap = "0.24em", style, unitStyle, ease }) => {
  const frame = useCurrentFrame();
  const easeFn = ease ?? E.outQuint;
  return (
    <div style={{ display: "flex", alignItems: "baseline", gap, whiteSpace: "nowrap", ...style }}>
      {units.map((unit, index) => {
        const t = Math.max(0, Math.min(1, (frame - unit.start) / Math.max(1, unit.dur)));
        const p = easeFn(t);
        const track = (unit as RevealUnit & { track?: [number, number] }).track;
        return (
          <span
            key={`${unit.text}-${index}`}
            style={{
              display: "inline-block",
              opacity: p,
              transform: `translateY(${((1 - p) * dy).toFixed(2)}px)`,
              filter: p >= 0.999 ? undefined : `blur(${((1 - p) * blur).toFixed(2)}px)`,
              letterSpacing: track ? `${(track[0] + (track[1] - track[0]) * p).toFixed(4)}em` : undefined,
              ...unit.style,
              ...(unitStyle?.(unit, index) ?? {}),
            }}
          >
            {unit.text}
          </span>
        );
      })}
    </div>
  );
};

/** 逐行入场：多行共用同一套节奏，行间再错峰（标题两行的标准做法）。 */
export function planLines(lines: string[], options: RevealScheduleOptions & { lineGap?: number } = {}): RevealUnit[][] {
  const { lineGap = 16, ...rest } = options;
  const base = rest.start ?? 0;
  return lines.map((line, index) => planReveal(line, { ...rest, start: base + index * lineGap }));
}

/** 安全边距网格：所有绝对定位的排版都应落在这套网格上（1080p 默认边距 168）。 */
export const GRID = { width: 1920, height: 1080, margin: 168 } as const;
export const gridBox = (top: number, height?: number) => ({
  left: GRID.margin,
  right: GRID.margin,
  top,
  ...(height === undefined ? {} : { height }),
});

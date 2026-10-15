// PaperTitleBlurSlide — blur-slide 卡片的「可换文案」包装版（wrapper）。
//
// 为什么需要 wrapper：`demos/typography/blur-slide/BlurSlide.tsx` 的内容全部写死在常量里
// （H1_A / H1_B / H2 / 刊头 / 刊号 / 页码），装配时换不了文案，于是"填数据出片"落不了地。
// 这一版保留原卡片的时间线规则与视觉（同一 Stage/Look/缓动、三通道共用 p —— 这是卡片的核心），
// 只把**内容**提成 props，并让时间表按词数自动重算。
//
// 时间线规则（与卡片一致，按词数自动推）：
//   刊头/发丝线 0–24；眉题 4–22
//   主标题第一行：词间 4f、每词 22f，起始 10f
//   主标题第二行：换气 6f 后开始，前半同节奏；**强调词最后落定**、窗口更长（30f、字距收紧）
//   副标题：与主标题重叠 24f，词间 2.4f、每词 20f（幅度更小一档）
//   收尾：副标题收完后 26f snappy 画刊脚线 + 页码；最后 hold（≥30f）
// 时长由内容自动算：`paperBlurSlideDuration(props)`。
import React from "react";
import { useCurrentFrame } from "remotion";
import { LOOKS, SERIF, Stage, alpha } from "../../demos/_fixtures/Look";
import { EASE, FONT, ramp } from "../../demos/_fixtures/Polish";
import { ShotcraftWordmark } from "../../demos/_fixtures/Brand";

const L = LOOKS.paper;
const LEFT = 168;

export type PaperBlurSlideProps = {
  /** 栏目眉题（全大写小字，朱红） */
  kicker?: string;
  /** 主标题第一行（按空格分词入场） */
  titleLine1?: string;
  /** 主标题第二行 */
  titleLine2?: string;
  /** 强调词：第二行里那个词，朱红斜体、最后落定（默认取第二行最后一个词） */
  emphasisWord?: string;
  /** 副标题（无衬线小字，自动分词错峰入场） */
  subtitle?: string;
  /** 刊号大数字（后景 5% 墨色） */
  folio?: string;
  /** 刊头右侧小字 */
  masthead?: string;
  /** 页脚右侧标签 */
  pageLabel?: string;
  /** 强调色（默认纸墨 Look 的朱红） */
  accent?: string;
  /** 主标题字号（默认 170） */
  titleSize?: number;
};

const DEFAULTS: Required<Omit<PaperBlurSlideProps, "accent">> & { accent?: string } = {
  kicker: "RELEASE NOTES",
  titleLine1: "Make every launch",
  titleLine2: "feel cinematic.",
  emphasisWord: "cinematic.",
  subtitle: "Shot recipes and camera moves, crafted by your agent.",
  folio: "07",
  masthead: "N° 07 — OCTOBER 2026",
  pageLabel: "PAGE 07",
  accent: undefined,
  titleSize: 170,
};

const words = (text: string): string[] => {
  const trimmed = text.trim();
  if (!trimmed) return [];
  // 有空格按词分；中文没空格 → 按字分（逐字入场，符合中文排版习惯）
  if (/\s/.test(trimmed)) return trimmed.split(/\s+/).filter(Boolean);
  if (/[\u3400-\u9fff\u3040-\u30ff]/.test(trimmed)) return [...trimmed];
  return [trimmed];
};

/** 时间表（帧）——按词数推，规则与卡片一致 */
export function paperBlurSlideTimeline(props: PaperBlurSlideProps = {}) {
  const p = { ...DEFAULTS, ...props };
  const line1 = words(p.titleLine1);
  const line2 = words(p.titleLine2);
  const sub = words(p.subtitle);
  const line1Start = 10;
  const line1End = line1Start + Math.max(0, line1.length - 1) * 4 + 22;
  const line2Start = line1Start + 16; // 第二行在首行起 16f 后开始（原稿 26 vs 10）
  const line2Body = Math.max(0, line2.length - 1);
  const emphasisStart = line2Start + Math.max(0, line2Body - 1) * 4 + 6;
  const emphasisEnd = emphasisStart + 30;
  const subStart = Math.max(line1End - 12, 34); // 与主标题重叠约 24f
  const subEnd = sub.length ? subStart + (sub.length - 1) * 2.4 + 20 : subStart;
  const footStart = Math.round(subEnd + 4);
  const footEnd = footStart + 26;
  const total = Math.max(120, Math.ceil(footEnd + 40)); // 末尾 hold ≥ 40f
  return { line1, line2, sub, line1Start, line1End, line2Start, emphasisStart, emphasisEnd, subStart, subEnd, footStart, footEnd, total };
}

export const paperBlurSlideDuration = (props: PaperBlurSlideProps = {}): number => paperBlurSlideTimeline(props).total;

/** 静态时长（默认文案下）——供 kit 的注册表收录；换文案后用 paperBlurSlideDuration(props) 重算。 */
export const PAPER_BLUR_SLIDE_DURATION = 120;

type Word = { text: string; start: number; dur: number; style?: React.CSSProperties; track?: [number, number] };

const Words: React.FC<{ words: Word[]; dy: number; blur: number; gap: string; style: React.CSSProperties }> = ({ words: list, dy, blur, gap, style }) => {
  const frame = useCurrentFrame();
  return (
    <div style={{ display: "flex", alignItems: "baseline", gap, whiteSpace: "nowrap", ...style }}>
      {list.map((w, i) => {
        const p = ramp(frame, w.start, w.dur, EASE.out);
        return (
          <span
            key={i}
            style={{
              display: "inline-block",
              opacity: p,
              transform: `translateY(${((1 - p) * dy).toFixed(2)}px)`,
              filter: p >= 0.999 ? undefined : `blur(${((1 - p) * blur).toFixed(2)}px)`,
              letterSpacing: w.track ? `${(w.track[0] + (w.track[1] - w.track[0]) * p).toFixed(4)}em` : undefined,
              ...w.style,
            }}
          >
            {w.text}
          </span>
        );
      })}
    </div>
  );
};

export const PaperTitleBlurSlide: React.FC<PaperBlurSlideProps> = (props) => {
  const frame = useCurrentFrame();
  const cfg = { ...DEFAULTS, ...props };
  const accent = cfg.accent ?? L.accent;
  const t = paperBlurSlideTimeline(props);

  const h1a: Word[] = t.line1.map((text, i) => ({ text, start: t.line1Start + i * 4, dur: 22 }));
  const h1b: Word[] = t.line2.map((text, i) => {
    const isEmphasis = text === cfg.emphasisWord;
    return isEmphasis
      ? { text, start: t.emphasisStart, dur: 30, track: [0.03, -0.025] as [number, number], style: { fontStyle: "italic", color: accent } }
      : { text, start: t.line2Start + i * 4, dur: 22 };
  });
  const h2: Word[] = t.sub.map((text, i) => ({ text, start: t.subStart + i * 2.4, dur: 20 }));

  const push = 1 + 0.03 * ramp(frame, 0, t.total - 1, EASE.smooth);
  const rule = ramp(frame, 0, 24, EASE.snappy);
  const kick = ramp(frame, 4, 18, EASE.out);
  const folioP = ramp(frame, 0, 48, EASE.out);
  const foot = ramp(frame, t.footStart, 26, EASE.snappy);
  const headline: React.CSSProperties = {
    fontFamily: SERIF,
    fontSize: cfg.titleSize,
    fontWeight: 400,
    lineHeight: 1,
    letterSpacing: "-0.035em",
    color: L.ink,
  };

  return (
    <Stage look={L} keyLight={{ x: 0.3, y: 0.18 }} fill={null} breathe={0.6} grain={0.06} vignette={0.1}>
      <div style={{ position: "absolute", inset: 0, background: `radial-gradient(ellipse 40% 50% at 96% 100%, ${alpha(accent, 0.06)}, ${alpha(accent, 0)} 70%)` }} />
      <div
        style={{
          position: "absolute", right: 120, top: 150, fontFamily: SERIF, fontSize: 760, fontWeight: 400, lineHeight: 1, letterSpacing: "-0.06em",
          color: alpha(L.ink, 0.045 * folioP), filter: folioP >= 0.999 ? undefined : `blur(${((1 - folioP) * 24).toFixed(2)}px)`,
          transform: `translateX(${(-24 * ramp(frame, 0, t.total - 1, EASE.smooth)).toFixed(2)}px)`,
        }}
      >
        {cfg.folio}
      </div>

      <div style={{ position: "absolute", left: LEFT, right: LEFT, top: 92, display: "flex", justifyContent: "space-between", alignItems: "center", fontFamily: FONT.sans, fontSize: 24, fontWeight: 600, letterSpacing: "0.2em", color: L.ink2, opacity: 0.4 + 0.6 * rule }}>
        <ShotcraftWordmark size={24} markScale={1.5} gap={12} tone="light" color={L.ink2} />
        <span style={{ color: L.ink3 }}>{cfg.masthead}</span>
      </div>
      <div style={{ position: "absolute", left: LEFT, top: 140, width: 1920 - LEFT * 2, height: 1.5, background: alpha(L.ink, 0.22), transform: `scaleX(${rule.toFixed(4)})`, transformOrigin: "0 50%" }} />
      <div style={{ position: "absolute", left: LEFT, top: 972, width: 1920 - LEFT * 2, height: 1.5, background: alpha(L.ink, 0.18), transform: `scaleX(${foot.toFixed(4)})`, transformOrigin: "100% 50%" }} />
      <div style={{ position: "absolute", right: LEFT, top: 994, fontFamily: FONT.sans, fontSize: 24, fontWeight: 600, letterSpacing: "0.2em", color: L.ink3, opacity: foot }}>{cfg.pageLabel}</div>

      <div style={{ position: "absolute", inset: 0, transform: `scale(${push.toFixed(5)})`, transformOrigin: `${LEFT}px 560px` }}>
        <div
          style={{
            position: "absolute", left: LEFT, top: 318, display: "flex", alignItems: "center", gap: 18,
            fontFamily: FONT.sans, fontSize: 30, fontWeight: 650, letterSpacing: "0.16em", color: accent,
            opacity: kick, transform: `translateY(${((1 - kick) * 18).toFixed(2)}px)`, filter: kick >= 0.999 ? undefined : `blur(${((1 - kick) * 6).toFixed(2)}px)`,
          }}
        >
          <span style={{ width: 14, height: 14, background: accent, display: "inline-block" }} />
          {cfg.kicker}
        </div>

        <Words words={h1a} dy={64} blur={18} gap="0.24em" style={{ ...headline, position: "absolute", left: LEFT - 6, top: 384 }} />
        <Words words={h1b} dy={64} blur={18} gap="0.24em" style={{ ...headline, position: "absolute", left: LEFT - 6, top: 556 }} />
        <Words
          words={h2}
          dy={26}
          blur={9}
          gap="0.26em"
          style={{ position: "absolute", left: LEFT, top: 800, fontFamily: FONT.sans, fontSize: 46, fontWeight: 400, letterSpacing: "-0.012em", color: L.ink2, lineHeight: 1.2 }}
        />
      </div>
    </Stage>
  );
};

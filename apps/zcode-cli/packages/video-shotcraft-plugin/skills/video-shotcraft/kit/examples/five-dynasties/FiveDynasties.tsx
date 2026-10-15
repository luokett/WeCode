/**
 * 范例片：五代十国——比大多数人想象中残酷（38s / 1140f @30fps）
 *
 * 按 kit/METHODOLOGY.md 七步走（每步的产物都写进本文件）：
 *   §1 定位：一句话「907–979 的乱世把人变成了数字与粮食」；
 *      反直觉点「多数人以为乱世=打仗多，真正的残酷是**制度化的**：兵变即改朝、军中乏食则"啖人为储"」；
 *      片尾动作「记住密度：53 年 · 5 朝 · 8 姓 · 14 帝」
 *   §2 能量图：见下方 ENERGY_PLAN（低 → 中 → 中高 → 高 → 低；峰值不贴尾，落定处留 hold）
 *   §3 视觉语言（从题材推导，不用现成皮）：
 *      物料 = 史书/旧纸/铁血 → 旧纸底 + 纤维纹 + 血褐强调；字体 = 宋体（史料）+ 等宽（数字）
 *      对照关系 = 秩序 vs 崩坏 → 两强调色：血褐 #7a2b1e（崩坏）与 铁青（秩序/记录）
 *      色板由种子色**派生**（derivePalette，mood: paper）；峰值段同一粒种子换 mood: dark
 *      —— 同一身份、反相材质，表示"史书被血浸透"
 *   §4 选词：密度段用"编年轴飞掠"（自造，词汇表里没有）；峰值段抄 fracture / crash-zoom 的
 *      **技法参数**（切片碎裂 + 撞停震屏 + 过载曝光），画面内容全部重写
 *   §5 实现：engine/type（Reveal）+ engine/rhythm（拍点/峰值钉帧）+ engine/palette；音效用**实测**峰值滞后
 *   §6 闸门：qa（工程）+ vqa（视觉可测项）+ 人工逐帧；史料出处逐条印在画面上（内容闸门）
 */
import React from "react";
import { AbsoluteFill, Audio, Sequence, staticFile, useCurrentFrame } from "remotion";
import { rand } from "../../../demos/_fixtures/Motion";
import { EASE } from "../../../demos/_fixtures/Polish";
import { derivePalette, checkPalette, typeScale } from "../../engine/palette";
import { PEAK_LAG_MEASURED } from "../../engine/peakLag";
import { beatGrid, pinSfx, validateEnergyPlan, type Segment } from "../../engine/rhythm";
import { GRID, Reveal, planReveal } from "../../engine/type";

export const FIVE_DYNASTIES_DURATION = 1140; // 38s @30fps
const FPS = 30;
const BPM = 72;

// §3 视觉语言：同一粒种子、两种材质（旧纸 / 暗场）
const PAPER = derivePalette({ seed: "#7a2b1e", mood: "paper" });
const DARK = derivePalette({ seed: "#7a2b1e", mood: "dark" });
const T = typeScale(1080);
const SERIF_CN = '"Noto Serif SC", "Songti SC", SimSun, serif';
const SANS_CN = '"Microsoft YaHei", "PingFang SC", sans-serif';
const MONO = 'Consolas, "Courier New", monospace';

// §2 能量图（同时供 validateEnergyPlan 校验：峰值不贴尾、关键帧后留 hold、无废段）
export const ENERGY_PLAN: Segment[] = [
  { id: "title", intent: "定题：五代十国，907–979", energy: "低", start: 0, durationInFrames: 240, beats: [186] },
  { id: "density", intent: "更替密度：53 年 5 朝 8 姓 14 帝", energy: "中", start: 240, durationInFrames: 240, beats: [430] },
  { id: "quote", intent: "天子由兵强马壮者定——政权靠兵变更替", energy: "中高", start: 480, durationInFrames: 180, beats: [596] },
  { id: "atrocity", intent: "残酷进了日常：军中乏食则啖人为储", energy: "高", start: 660, durationInFrames: 270, beats: [872] },
  { id: "outro", intent: "代价：先变成数字，再变成粮食", energy: "低", start: 930, durationInFrames: 210, beats: [1006] },
];

const PLAN_ISSUES = validateEnergyPlan(ENERGY_PLAN, { minHoldFrames: 30, fps: FPS });

const BEATS = beatGrid(0, FIVE_DYNASTIES_DURATION, BPM, FPS);
const atBeat = (index: number): number => {
  const value = BEATS[Math.min(index, BEATS.length - 1)];
  if (value === undefined) throw new Error(`拍点不足：请求第 ${index} 拍，只有 ${BEATS.length} 拍`);
  return value;
};

// ── 小部件：旧纸纤维底（两层径向渐变 + 确定性噪点，不引入贴图） ──────────────
const PaperGrain: React.FC<{ base: string; fiber: string; count?: number; opacity?: number }> = ({ base, fiber, count = 900, opacity = 0.35 }) => (
  <AbsoluteFill style={{ background: base }}>
    {Array.from({ length: count }).map((_, i) => {
      const x = rand(i * 2 + 1) * 1920;
      const y = rand(i * 3 + 7) * 1080;
      const len = 6 + rand(i * 5 + 3) * 46;
      const vertical = rand(i * 7 + 2) > 0.55;
      return (
        <div
          key={i}
          style={{
            position: "absolute",
            left: x,
            top: y,
            width: vertical ? 1 : len,
            height: vertical ? len : 1,
            background: fiber,
            opacity: opacity * (0.25 + rand(i * 11 + 5) * 0.75),
          }}
        />
      );
    })}
  </AbsoluteFill>
);

/** 数字滚动：按帧把 0→target 推到位（等宽数字，避免跳动）。 */
const NumberRoll: React.FC<{ target: number; from: number; dur: number; style: React.CSSProperties }> = ({ target, from, dur, style }) => {
  const frame = useCurrentFrame();
  const p = EASE.snappy(Math.max(0, Math.min(1, (frame - from) / dur)));
  const value = Math.round(target * p);
  return <span style={{ fontVariantNumeric: "tabular-nums", ...style }}>{value}</span>;
};

/** 编年轴：年份刻度自右向左飞掠，五朝分段用血褐标出。 */
const YEAR_SPAN = 54; // 907 → 960
const DynastyAxis: React.FC<{ progress: number; accent: string; ink: string; muted: string }> = ({ progress, accent, ink, muted }) => {
  const dynasties = [
    { name: "后梁", from: 907, to: 923 },
    { name: "后唐", from: 923, to: 936 },
    { name: "后晋", from: 936, to: 947 },
    { name: "后汉", from: 947, to: 951 },
    { name: "后周", from: 951, to: 960 },
  ];
  const axisLeft = GRID.margin;
  const axisWidth = 1920 - GRID.margin * 2;
  const xOf = (year: number) => axisLeft + ((year - 907) / YEAR_SPAN) * axisWidth;
  return (
    <>
      <div style={{ position: "absolute", left: axisLeft, top: 700, width: axisWidth * progress, height: 2, background: ink, opacity: 0.55 }} />
      {Array.from({ length: YEAR_SPAN + 1 }).map((_, i) => {
        const year = 907 + i;
        if (i / YEAR_SPAN > progress) return null;
        const major = year % 10 === 0;
        return (
          <div key={year} style={{ position: "absolute", left: xOf(year), top: major ? 692 : 694, width: 1, height: major ? 18 : 10, background: ink, opacity: major ? 0.6 : 0.28 }} />
        );
      })}
      {dynasties.map((d, index) => {
        const appear = Math.max(0, Math.min(1, (progress - (0.18 + index * 0.14)) / 0.1));
        if (appear <= 0) return null;
        return (
          <React.Fragment key={d.name}>
            <div style={{ position: "absolute", left: xOf(d.from), top: 660, width: Math.max(2, (xOf(d.to) - xOf(d.from)) * appear), height: 6, background: accent, opacity: 0.9 }} />
            <div style={{ position: "absolute", left: xOf(d.from), top: 570, fontFamily: SERIF_CN, fontSize: T.h3, color: ink, opacity: appear }}>
              {d.name}
            </div>
          </React.Fragment>
        );
      })}
      <div style={{ position: "absolute", left: axisLeft, top: 744, fontFamily: MONO, fontSize: T.label, color: muted, opacity: progress }}>
        907 —————————— 960
      </div>
    </>
  );
};

/** 碎裂文字：水平切片 + 随机偏移/旋转（抄 fracture 与 crash-zoom 的技法参数，内容重写）。 */
const Shatter: React.FC<{ text: string; progress: number; color: string; blood: string; fontSize: number }> = ({ text, progress, color, blood, fontSize }) => {
  const strips = 16;
  return (
    <div style={{ position: "relative", height: fontSize * 1.25, width: "100%" }}>
      {Array.from({ length: strips }).map((_, i) => {
        const offset = progress * (24 + rand(i * 13 + 3) * 90) * (i % 2 === 0 ? 1 : -1);
        const rot = progress * (rand(i * 17 + 5) - 0.5) * 9;
        const blur = progress * (1 + rand(i * 19 + 7) * 3.5);
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: 0,
              top: (i * fontSize * 1.25) / strips - fontSize * 0.12,
              width: "100%",
              height: (fontSize * 1.25) / strips,
              overflow: "hidden",
              transform: `translate(${offset.toFixed(1)}px, ${(progress * progress * (i - strips / 2) * 1.6).toFixed(1)}px) rotate(${rot.toFixed(2)}deg)`,
              filter: blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : undefined,
              opacity: 1 - progress * 0.45 * rand(i * 23 + 11),
            }}
          >
            <div style={{ position: "absolute", left: 0, top: -(i * fontSize * 1.25) / strips + fontSize * 0.12, fontFamily: SERIF_CN, fontSize, fontWeight: 700, color, letterSpacing: "0.06em" }}>
              {text}
            </div>
          </div>
        );
      })}
      {/* 血色从下往上渗透 */}
      <div style={{ position: "absolute", inset: 0, background: `linear-gradient(0deg, ${blood} 0%, transparent ${Math.max(4, 70 * (1 - progress))}%)`, opacity: progress * 0.85, pointerEvents: "none" }} />
    </div>
  );
};

const SourceLine: React.FC<{ text: string; color: string; opacity: number; top: number }> = ({ text, color, opacity, top }) => (
  <div style={{ position: "absolute", left: GRID.margin, top, fontFamily: SANS_CN, fontSize: T.small, color, opacity: opacity * 0.85 }}>
    {text}
  </div>
);

export const FiveDynasties: React.FC = () => {
  const frame = useCurrentFrame();
  const contrast = checkPalette(PAPER);

  // 段落边界（与 ENERGY_PLAN 一致）
  const [title, density, quote, atrocity, outro] = ENERGY_PLAN;
  const inAtrocity = frame >= atrocity.start && frame < outro.start;

  // 峰值段：撞停震屏（抄 crash-zoom 的"撞停"参数：高频抖 + 指数衰减）
  const impactStart = atrocity.start + 150;
  const shakeT = frame - impactStart;
  const shake =
    inAtrocity && shakeT >= 0 && shakeT < 14
      ? 13 * Math.exp(-shakeT / 1.6) * Math.sin(shakeT * 9.4)
      : 0;
  const finalRise = Math.max(0, Math.min(1, (frame - title.start) / 1));

  return (
    <AbsoluteFill style={{ overflow: "hidden", background: inAtrocity ? DARK.bgDeep : PAPER.bg }}>
      {/* 材质：旧纸 vs 暗场（同一粒种子，两种 mood） */}
      {inAtrocity ? (
        <PaperGrain base={DARK.bg} fiber={DARK.accentDeep} count={380} opacity={0.5} />
      ) : (
        <PaperGrain base={PAPER.bg} fiber={PAPER.ink3} count={900} opacity={0.3} />
      )}
      <AbsoluteFill style={{ background: `radial-gradient(ellipse 120% 80% at 50% 40%, transparent 35%, ${inAtrocity ? "#000000cc" : PAPER.bgDeep} 100%)` }} />

      <AbsoluteFill style={{ transform: `translate(${shake.toFixed(2)}px, ${(shake * 0.5).toFixed(2)}px)` }}>
        {/* ── 段 1：定题 ── */}
        {frame < density.start ? (
          <AbsoluteFill>
            <Reveal
              units={planReveal("五代十国", { start: 18, dur: 30, gap: 10, ease: EASE.snappy, emphasis: "乱", emphasisDur: 34 })}
              dy={90}
              blur={26}
              gap="0.02em"
              style={{ position: "absolute", left: GRID.margin, top: 336, fontFamily: SERIF_CN, fontSize: T.display, fontWeight: 700, color: PAPER.ink, letterSpacing: "0.02em" }}
            />
            <Reveal
              units={planReveal("比大多数人想象中残酷", { start: 96, dur: 18, gap: 3, ease: EASE.snappy })}
              dy={26}
              blur={10}
              gap="0.04em"
              unitStyle={() => ({ color: PAPER.accent })}
              style={{ position: "absolute", left: GRID.margin, top: 520, fontFamily: SANS_CN, fontSize: T.h3, fontWeight: 600 }}
            />
            <div style={{ position: "absolute", right: GRID.margin, top: 100, fontFamily: MONO, fontSize: T.body, letterSpacing: "0.3em", color: PAPER.accent, opacity: 0.85 * finalRise }}>
              907 — 979
            </div>
            <SourceLine text="题解：中原五朝（后梁·后唐·后晋·后汉·后周）与南方十国，共 72 年" color={PAPER.ink2} opacity={frame > 170 ? 1 : 0} top={960} />
          </AbsoluteFill>
        ) : null}

        {/* ── 段 2：更替密度 ── */}
        {frame >= density.start && frame < quote.start ? (
          <AbsoluteFill>
            <Reveal
              units={planReveal("五十三年", { start: density.start + 10, dur: 22, gap: 5, ease: EASE.snappy })}
              dy={40}
              blur={14}
              gap="0.04em"
              style={{ position: "absolute", left: GRID.margin, top: 180, fontFamily: SERIF_CN, fontSize: T.h1, fontWeight: 700, color: PAPER.ink }}
            />
            <DynastyAxis progress={Math.max(0, Math.min(1, (frame - density.start - 30) / 150))} accent={PAPER.accent} ink={PAPER.ink} muted={PAPER.ink3} />
            <div style={{ position: "absolute", left: GRID.margin, top: 800, display: "flex", gap: 96, alignItems: "baseline" }}>
              {([
                { label: "个朝代", value: 5, from: density.start + 60 },
                { label: "个姓氏", value: 8, from: density.start + 84 },
                { label: "位皇帝", value: 14, from: density.start + 108 },
              ] as const).map((item) => (
                <div key={item.label}>
                  <NumberRoll target={item.value} from={item.from} dur={26} style={{ fontFamily: MONO, fontSize: T.h2, fontWeight: 600, color: PAPER.accent }} />
                  <div style={{ fontFamily: SANS_CN, fontSize: T.small, color: PAPER.ink2, marginTop: 8 }}>{item.label}</div>
                </div>
              ))}
            </div>
            <SourceLine text="通常说法：五十三年间中原五朝凡八姓十四帝 ——《新五代史》诸帝纪" color={PAPER.ink2} opacity={frame > 420 ? 1 : 0} top={960} />
          </AbsoluteFill>
        ) : null}

        {/* ── 段 3：军人定天子 ── */}
        {frame >= quote.start && frame < atrocity.start ? (
          <AbsoluteFill>
            {/* 底纹：密集的"兵变"二字（低透明度），让"更替"变成背景噪音 */}
            {Array.from({ length: 84 }).map((_, i) => {
              const col = i % 12;
              const row = Math.floor(i / 12);
              return (
                <div
                  key={i}
                  style={{
                    position: "absolute",
                    left: 60 + col * 152,
                    top: 90 + row * 112,
                    fontFamily: SERIF_CN,
                    fontSize: 54,
                    color: PAPER.ink3,
                    opacity: 0.06 + 0.05 * rand(i * 5 + 1),
                    transform: `rotate(${(rand(i * 7 + 3) - 0.5) * 12}deg)`,
                  }}
                >
                  兵变
                </div>
              );
            })}
            <Reveal
              units={planReveal("天子宁有种邪？", { start: quote.start + 12, dur: 20, gap: 4, ease: EASE.snappy })}
              dy={44}
              blur={16}
              gap="0.02em"
              style={{ position: "absolute", left: GRID.margin, top: 380, fontFamily: SERIF_CN, fontSize: T.h1, fontWeight: 700, color: PAPER.ink }}
            />
            <Reveal
              units={planReveal("兵强马壮者为之尔。", { start: quote.start + 62, dur: 24, gap: 4, ease: EASE.snappy, emphasis: "为之", emphasisDur: 30 })}
              dy={44}
              blur={16}
              gap="0.02em"
              unitStyle={() => ({ color: PAPER.accent })}
              style={{ position: "absolute", left: GRID.margin, top: 520, fontFamily: SERIF_CN, fontSize: T.h1, fontWeight: 700 }}
            />
            <SourceLine text="——《新五代史·安重荣传》" color={PAPER.ink2} opacity={frame > quote.start + 120 ? 1 : 0} top={660} />
          </AbsoluteFill>
        ) : null}

        {/* ── 段 4：峰值（暗场）——残酷进了日常 ── */}
        {inAtrocity ? (
          <AbsoluteFill>
            {/* 过载曝光闪（到位帧） */}
            <AbsoluteFill
              style={{
                background: DARK.accentBright,
                opacity: shakeT >= 0 && shakeT < 8 ? 0.5 * Math.exp(-shakeT / 2.2) : 0,
              }}
            />
            <div style={{ position: "absolute", left: GRID.margin, top: 300, right: GRID.margin }}>
              <Shatter
                text="啖人为储"
                progress={Math.max(0, Math.min(1, (frame - atrocity.start - 40) / 130))}
                color={DARK.ink}
                blood={DARK.accent}
                fontSize={T.display}
              />
            </div>
            <Reveal
              units={planReveal("秦宗权据蔡州，军中乏食，史载：啖人为储。", { start: atrocity.start + 30, dur: 16, gap: 2, ease: EASE.snappy })}
              dy={18}
              blur={7}
              gap="0.02em"
              style={{ position: "absolute", left: GRID.margin, right: GRID.margin, top: 560, fontFamily: SANS_CN, fontSize: T.body, color: DARK.ink2 }}
            />
            <Reveal
              units={planReveal("唐末黄巢部围陈州，设「舂磨寨」以人为粮。", { start: atrocity.start + 96, dur: 16, gap: 2, ease: EASE.snappy })}
              dy={18}
              blur={7}
              gap="0.02em"
              style={{ position: "absolute", left: GRID.margin, right: GRID.margin, top: 640, fontFamily: SANS_CN, fontSize: T.body, color: DARK.ink2 }}
            />
            <SourceLine text="史料：《旧唐书·秦宗权传》《旧唐书·黄巢传》" color={DARK.ink3} opacity={frame > atrocity.start + 170 ? 1 : 0} top={900} />
          </AbsoluteFill>
        ) : null}

        {/* ── 段 5：收尾（回旧纸）── */}
        {frame >= outro.start ? (
          <AbsoluteFill>
            <Reveal
              units={planReveal("乱世的残酷，是先把人变成数字，", { start: outro.start + 12, dur: 22, gap: 3, ease: EASE.snappy })}
              dy={30}
              blur={12}
              gap="0.03em"
              style={{ position: "absolute", left: GRID.margin, top: 400, fontFamily: SERIF_CN, fontSize: T.h2, fontWeight: 600, color: PAPER.ink }}
            />
            <Reveal
              units={planReveal("再把人变成粮食。", { start: outro.start + 76, dur: 26, gap: 4, ease: EASE.snappy, emphasis: "粮食", emphasisDur: 32 })}
              dy={30}
              blur={12}
              gap="0.03em"
              unitStyle={() => ({ color: PAPER.accent })}
              style={{ position: "absolute", left: GRID.margin, top: 540, fontFamily: SERIF_CN, fontSize: T.h2, fontWeight: 600 }}
            />
            <SourceLine text="史料：旧唐书 / 新五代史 / 资治通鉴" color={PAPER.ink2} opacity={frame > outro.start + 140 ? 1 : 0} top={960} />
          </AbsoluteFill>
        ) : null}
      </AbsoluteFill>

      {/* 帧脚注：色板自检 + 能量图校验（不合格会印在画面上，一眼可见） */}
      <div style={{ position: "absolute", left: GRID.margin, bottom: 48, fontFamily: MONO, fontSize: 18, color: inAtrocity ? DARK.ink3 : PAPER.ink3, opacity: 0.5 }}>
        {`seed #7a2b1e · ink/bg ${contrast.inkOnBg.toFixed(1)}:1 · accent/bg ${contrast.accentOnBg.toFixed(1)}:1 · bpm ${BPM}${PLAN_ISSUES.length ? ` · 能量图问题 ${PLAN_ISSUES.length}` : ""}`}
      </div>
    </AbsoluteFill>
  );
};

/** 音效：全部按**实测**峰值滞后钉帧（kit/generated/peak-lag.json）。 */
export const FIVE_DYNASTIES_SFX = pinSfx(
  [
    { peak: 186, src: "paper-page-turn-big", volume: 0.5, note: "标题落定：翻页" },
    { peak: atBeat(14), src: "paper-slice-quick", volume: 0.34, note: "五朝名依次出现" },
    { peak: atBeat(20), src: "paper-slice-quick", volume: 0.34 },
    { peak: atBeat(26), src: "paper-slice-quick", volume: 0.34 },
    { peak: 700, src: "sand-swish", volume: 0.3, note: "暗场进入" },
    { peak: 810, src: "riser-cine", volume: 0.34, note: "渐强铺垫（自带 4.1s 渐强，峰值钉在峰值段）" },
    { peak: 872, src: "gravel-fall-hit", volume: 0.5, note: "碾碎落定：砂石坠落" },
    { peak: 1006, src: "bass-hit-short", volume: 0.4, note: "结论落定" },
  ],
  { peakLag: PEAK_LAG_MEASURED },
);

export const FiveDynastiesWithSfx: React.FC = () => (
  <>
    <FiveDynasties />
    {FIVE_DYNASTIES_SFX.map((cue, index) => (
      <Sequence key={index} from={cue.from}>
        <Audio src={staticFile(`audio/sfx/${cue.src}.mp3`)} volume={cue.volume} />
      </Sequence>
    ))}
  </>
);

export const FIVE_DYNASTIES_WITH_SFX_DURATION = FIVE_DYNASTIES_DURATION;

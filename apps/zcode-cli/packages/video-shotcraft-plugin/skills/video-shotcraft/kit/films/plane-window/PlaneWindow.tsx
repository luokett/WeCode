/**
 * 现场写的一支片：为什么飞机舷窗是圆的（20s / 600f @30fps）
 *
 * 走 METHODOLOGY 的全流程，且**画面机制是本片自己写的**（不是复用某个现成镜头）：
 *
 * §1 一句话：方窗的四个直角把机身撕开了两次，圆角把它止住了。
 *    反直觉点：圆角不是审美，是让应力绕行——这一点在画面里必须"看得见"。
 *    片尾动作：记住"圆角=让应力绕行"，以后看窗就想起它。
 * §2 能量图（峰值不在结尾）：
 *      低  0–150   冷开场：金属面板 + 三个方窗轮廓浮现 + 标题
 *      中  150–360 应力场显现：等值线在四个直角挤成一束（密度=应力）
 *      高  360–420 峰值：直角起裂 → 撞停（音效峰值钉在 380f）→ 面板撕开、画面压暗
 *      低  420–600 圆角补间：方角→圆角，应力线顺畅绕行；收尾 hold ≥45f
 * §3 视觉语言：物料=航空铝/工程图纸（冷钢蓝种子 #4a6b8a）；对照=直角(裂) vs 圆角(绕行)；
 *    两强调色=结构冷蓝 vs 应力琥珀→红。色板由 derivePalette 派生，不挑预设。
 * §4 选词：camera 族（crash-zoom-punch 的撞停震屏参数）+ typography 族（Reveal 逐字入场）；
 *    只抄技法参数（震屏 13px·e^(−t/1.6)、峰值放 380f、hold ≥45f），画面全部重写。
 * §5 实现：engine/palette + engine/type + engine/rhythm + 本片自有机制「应力场等值线」。
 * §6 闸门：qa（工程）+ vqa（静止段/切换点）+ validateEnergyPlan（节奏规则）。
 *
 * 旁白：3 句由 edge-tts 生成，镜头时长**按 timing.json 反推**（不是先写死秒数）。
 */
import React from "react";
import { AbsoluteFill, Audio, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import { EASE } from "../../../demos/_fixtures/Polish";
import { rand } from "../../../demos/_fixtures/Motion";
import { checkPalette, derivePalette, typeScale } from "../../engine/palette";
import { pinSfx, validateEnergyPlan, type Segment } from "../../engine/rhythm";
import { GRID, Reveal, planReveal } from "../../engine/type";

export const PLANE_WINDOW_DURATION = 600; // 20s @30fps
const FPS = 30;

// 旁白实测时长（vo/timing.json）：s1 141f / s2 139f / s3 114f
const VO = { s1: 45, s2: 200, s3: 440 } as const; // 起始帧（前留冷开场 + 句间 hold）

// §2 能量图（交给引擎校验：峰值不许贴尾、高能 ≤3、关键帧后要留 hold）
export const ENERGY_PLAN: Segment[] = [
  { id: "open", intent: "让观众看见一排方窗，先不解释", energy: "低", start: 0, durationInFrames: 150, beats: [110] },
  { id: "stress", intent: "四个直角处应力堆积", energy: "中", start: 150, durationInFrames: 210, beats: [260, 355] },
  { id: "crack", intent: "直角起裂，机身被撕开", energy: "高", start: 360, durationInFrames: 60, beats: [380] },
  { id: "round", intent: "圆角让应力绕行", energy: "低", start: 420, durationInFrames: 180, beats: [446, 470, 554] },
];

// §3 色板：从航空铝冷蓝派生（不是挑预设）
const P = derivePalette({ seed: "#4a6b8a", mood: "dark", bgSaturation: 0.12 });
// §3.4 字体配对：一种衬线（标题）+ 一种无衬线（正文/标签）+ 一种等宽（数据）
const FONT = { serif: "Georgia, Cambria, serif", sans: '"Microsoft YaHei", "Segoe UI", system-ui, sans-serif', mono: "Consolas, monospace" };
const T = typeScale(1080);
const CONTRAST = checkPalette(P);

// §5 音效：按峰值钉帧（from = 峰值帧 − PEAK_LAG − OUTPUT_OFFSET，常数由 engine 给）
const SFX = pinSfx([
  { peak: 20, src: "whoosh-big", volume: 0.22, note: "冷开场，面板浮现" },
  { peak: 356, src: "whoosh-big", volume: 0.38, note: "应力逼近上限（实测滞后 21.4 帧）" },
  { peak: 380, src: "impact-cine-big", volume: 0.72, note: "起裂撞停（全片唯一大冲击）" },
  { peak: 470, src: "bass-hit-short", volume: 0.32, note: "圆角完成的落点" },
]);

const easeOut = EASE.out;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** 本片自有机制：圆角窗形的 SVG path（r=0 就是致命直角）。 */
function windowPath(cx: number, cy: number, w: number, h: number, r: number): string {
  const rr = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  const x0 = cx - w / 2;
  const y0 = cy - h / 2;
  const x1 = cx + w / 2;
  const y1 = cy + h / 2;
  if (rr <= 0.5) return `M${x0} ${y0} L${x1} ${y0} L${x1} ${y1} L${x0} ${y1} Z`;
  return `M${x0 + rr} ${y0} L${x1 - rr} ${y0} A${rr} ${rr} 0 0 1 ${x1} ${y0 + rr} L${x1} ${y1 - rr} A${rr} ${rr} 0 0 1 ${x1 - rr} ${y1} L${x0 + rr} ${y1} A${rr} ${rr} 0 0 1 ${x0} ${y1 - rr} L${x0} ${y0 + rr} A${rr} ${rr} 0 0 1 ${x0 + rr} ${y0} Z`;
}

/**
 * 应力场等值线：σ(p) = base + k / d(p, 角点)^0.6
 * 越靠近直角，等值线越密 —— 这就是"应力集中"的可见化。圆角变大时角点被"推远"，密度随之疏散。
 */
const StressField: React.FC<{ corners: { x: number; y: number }[]; intensity: number; radius: number }> = ({ corners, intensity, radius }) => {
  const frame = useCurrentFrame();
  const levels = 12;
  const reveal = clamp01(intensity) * clamp01(interpolate(frame, [150, 235], [0, 1], { extrapolateRight: "clamp" }));
  return (
    <>
      {corners.map((corner, ci) =>
        Array.from({ length: levels }).map((_, li) => {
          const k = 1 - li / levels;
          // 直角时角点附近线密（k 增长快）；圆角时用 radius 把"等效角点"推远 → 线变疏
          const reach = 26 + 210 * Math.pow(k, 1.55) + radius * 1.35;
          const opacity = reveal * (0.1 + 0.4 * Math.pow(k, 2.4)) * (1 - li * 0.03);
          const wobble = (rand(ci * 31 + li * 7) - 0.5) * 6;
          return (
            <div
              key={`${ci}-${li}`}
              style={{
                position: "absolute",
                left: corner.x - reach,
                top: corner.y - reach * 0.72 + wobble,
                width: reach * 2,
                height: reach * 1.44,
                borderRadius: "50%",
                border: `1.2px solid ${li % 3 === 0 ? P.accentAlt : P.accent}`,
                opacity,
                filter: li % 3 === 0 ? "none" : "blur(0.5px)",
              }}
            />
          );
        }),
      )}
    </>
  );
};

/** 裂纹：从直角起裂的锯齿（确定性随机），峰值后扩展。 */
const Crack: React.FC<{ from: { x: number; y: number }; growth: number; seed: number }> = ({ from, growth, seed }) => {
  const points: string[] = [`M${from.x} ${from.y}`];
  let x = from.x;
  let y = from.y;
  const steps = 16;
  for (let i = 0; i < steps; i += 1) {
    x += 14 + rand(seed + i * 3) * 26;
    y += (rand(seed + i * 5 + 1) - 0.42) * 30;
    points.push(`L${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  const shown = Math.max(2, Math.round(2 + (steps - 1) * clamp01(growth)));
  return (
    <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
      <path d={points.slice(0, shown + 1).join(" ")} stroke={P.accentBright} strokeWidth={2.6} fill="none" opacity={0.92} />
      <path d={points.slice(0, shown + 1).join(" ")} stroke={P.accentAlt} strokeWidth={7} fill="none" opacity={0.2} filter="blur(4px)" />
    </svg>
  );
};

export const PlaneWindow: React.FC = () => {
  const frame = useCurrentFrame();
  const title = planReveal("为什么飞机舷窗是圆的", { start: 28, gap: 3, dur: 22, ease: easeOut, emphasis: "圆" });
  const closing = planReveal("圆角不是审美，是让应力绕行", { start: VO.s3 + 6, gap: 3, dur: 20, ease: easeOut, emphasis: "绕行", emphasisTrack: [0.02, -0.02] });
  const label = planReveal("彗星号 · 1954", { start: 96, gap: 3, dur: 18, ease: easeOut });

  // 三个阶段量
  const panelIn = clamp01(interpolate(frame, [0, 40], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  const radius = interpolate(frame, [446, 496], [0, 96], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: EASE.smooth });
  const stress = frame < 150 ? 0.18 : interpolate(frame, [150, 380], [0.25, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: EASE.out });
  const crackGrowth = interpolate(frame, [374, 430], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: EASE.exit });
  const rip = clamp01(interpolate(frame, [380, 424], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  // 撞停震屏：13px 指数衰减（抄 crash-zoom-punch 卡参数，只抄参数不抄画面）
  const shake = frame >= 380 ? 13 * Math.exp(-(frame - 380) / 1.6) * Math.sin((frame - 380) * 2.1) : 0;
  const darken = clamp01(interpolate(frame, [384, 440], [0, 0.62], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  const relief = clamp01(interpolate(frame, [470, 540], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));

  const windows = [
    { cx: 520, cy: 560, w: 300, h: 210 },
    { cx: 960, cy: 560, w: 300, h: 210 },
    { cx: 1400, cy: 560, w: 300, h: 210 },
  ];
  const corners = windows.flatMap((w) => [
    { x: w.cx - w.w / 2, y: w.cy - w.h / 2 },
    { x: w.cx + w.w / 2, y: w.cy - w.h / 2 },
    { x: w.cx - w.w / 2, y: w.cy + w.h / 2 },
    { x: w.cx + w.w / 2, y: w.cy + w.h / 2 },
  ]);

  return (
    <AbsoluteFill style={{ background: P.bg, color: P.ink, fontFamily: FONT.sans }}>
      {/* 材质层：航空铝拉丝（细横线）+ 暗角；只保留必要两层，防纯色平铺 */}
      <AbsoluteFill style={{ opacity: 0.5 * panelIn }}>
        {Array.from({ length: 130 }).map((_, i) => (
          <div key={i} style={{ position: "absolute", left: 0, top: i * 8.4, width: 1920, height: 1, background: i % 2 ? P.grid : "transparent", opacity: 0.32 }} />
        ))}
      </AbsoluteFill>
      <AbsoluteFill style={{ background: `radial-gradient(ellipse 78% 62% at 50% 46%, transparent 40%, ${P.bgDeep} 100%)`, opacity: 0.9 }} />

      {/* 机身面板（撕开后两半轻微分离） */}
      <AbsoluteFill style={{ transform: `translate(${shake.toFixed(2)}px, 0) rotate(${(shake * 0.03).toFixed(3)}deg)` }}>
        <AbsoluteFill style={{ transform: `translateX(${(-rip * 46).toFixed(1)}px)` }}>
          <div style={{ position: "absolute", inset: 0, background: `linear-gradient(100deg, transparent 52%, ${P.grid} 52.2%, transparent 53%)` }} />
        </AbsoluteFill>
        {windows.map((w, i) => (
          <svg key={i} width={1920} height={1080} style={{ position: "absolute", inset: 0, transform: `translateX(${(rip * (i === 0 ? 46 : i === 2 ? -38 : 2)).toFixed(1)}px)` }}>
            <path d={windowPath(w.cx, w.cy, w.w, w.h, radius)} fill={P.bgDeep} stroke={P.ink} strokeOpacity={0.75 * panelIn} strokeWidth={3} />
            <path d={windowPath(w.cx, w.cy, w.w, w.h, radius)} fill="none" stroke={P.accentBright} strokeOpacity={0.14 * stress} strokeWidth={1.2} />
          </svg>
        ))}

        {/* 应力场等值线（机制核心） */}
        <AbsoluteFill style={{ opacity: 1 - relief * 0.72 }}>
          <StressField corners={corners} intensity={stress} radius={radius} />
        </AbsoluteFill>

        {/* 起裂 + 扩展 */}
        {frame >= 372 ? <Crack from={{ x: 520 - 150, y: 560 - 105 }} growth={crackGrowth} seed={7} /> : null}
      </AbsoluteFill>

      {/* 峰值后压暗 + 圆角完成后的"顺行"提示 */}
      <AbsoluteFill style={{ background: "#000", opacity: darken }} />
      {relief > 0 ? (
        <AbsoluteFill style={{ opacity: relief * 0.9 }}>
          {windows.map((w, i) => (
            <svg key={`r${i}`} width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
              <path d={windowPath(w.cx, w.cy, w.w, w.h, radius)} fill="none" stroke={P.accent} strokeOpacity={0.5} strokeWidth={2} strokeDasharray="14 10" />
            </svg>
          ))}
        </AbsoluteFill>
      ) : null}

      {/* 排版：标题 / 时代标签 / 收尾句（engine/type，风格由本片给） */}
      <div style={{ position: "absolute", left: GRID.margin, top: 150 }}>
        <Reveal units={title} style={{ fontFamily: FONT.serif, fontSize: T.h1, fontWeight: 600, letterSpacing: "-0.02em", color: P.ink }} />
      </div>
      <div style={{ position: "absolute", left: GRID.margin, top: 268, opacity: 0.75 }}>
        <Reveal units={label} style={{ fontSize: T.label, letterSpacing: "0.16em", color: P.accentAlt }} />
      </div>
      <div style={{ position: "absolute", left: GRID.margin, bottom: 132 }}>
        <Reveal units={closing} style={{ fontSize: T.h2, fontWeight: 600, color: P.ink, textShadow: `0 2px 22px ${P.bgDeep}` }} />
      </div>

    </AbsoluteFill>
  );
};

/** 带音效与旁白的完整版（音效/旁白用 Sequence 精确定位）。 */
export const PlaneWindowFull: React.FC = () => {
  const frame = useCurrentFrame();
  void frame;
  return (
    <AbsoluteFill>
      <PlaneWindow />
      {/* 旁白：按 vo/timing.json 的句长反推起始帧（音画对齐的根） */}
      <Sequence from={VO.s1}><Audio src={staticFile("vo/s1.mp3")} volume={1} /></Sequence>
      <Sequence from={VO.s2}><Audio src={staticFile("vo/s2.mp3")} volume={1} /></Sequence>
      <Sequence from={VO.s3}><Audio src={staticFile("vo/s3.mp3")} volume={1} /></Sequence>
      {/* 音效：峰值钉帧（from = 峰值帧 − PEAK_LAG − +1.28 帧输出偏移） */}
      {SFX.map((sfx) => (
        <Sequence key={sfx.src + sfx.from} from={sfx.from}>
          <Audio src={staticFile(`sfx/${sfx.src}.mp3`)} volume={sfx.volume} />
        </Sequence>
      ))}
      <Sequence from={0}>
        <Audio src={staticFile("bgm/tech-house.mp3")} volume={0.16} />
      </Sequence>
    </AbsoluteFill>
  );
};

export const PLANE_WINDOW_RHYTHM = validateEnergyPlan(ENERGY_PLAN, { fps: FPS });

void VO;
void CONTRAST;

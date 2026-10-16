/**
 * 现场写的一支片：为什么飞机舷窗是圆的（20s / 600f @30fps）—— v2（画面层重做）
 *
 * v1 的失败（自检结论）：机制对、设计废——同心圆环读不出"应力"、窗是空白细线框、
 * 标签压住标题、黑底白线像线框 demo。根因是没调用 kit 自带的视觉系统。
 * v2 的修法：
 *   1) 舞台改用 demos/_fixtures/Look 的 Stage（graphite）+ 键光/颗粒/暗角/呼吸
 *   2) 应力可视化换成**形状跟随的绕行流线**（逐圈外扩的 windowPath），直角处线在角上挤成束、
 *      圆角处顺畅绕行——等值线必须跟着形状走，同心圆是错的
 *   3) 加**工程数字**：应力集中系数 Kt 从 3.0 滚到 1.0（tabular-nums），这是最有说服力的证据
 *   4) 窗做出玻璃质感（外框/内暗部/斜向高光/内衬线），排版按 TYPE 层级重排，标签不再压标题
 *
 * §1 一句话：方窗的四个直角把机身撕开了两次，圆角把它止住了。反直觉点：圆角是让应力绕行。
 * §2 能量图：低(0–150) → 中(150–360 应力聚集) → 高(360–420 起裂撞停，峰值 380) → 低(420–600 圆角+hold)
 * §3 视觉语言：物料=航空铝/工程图纸；对照=直角(裂) vs 圆角(绕行)；强调色=结构钢青 vs 应力琥珀→红
 * §4 选词：crash-zoom-punch（撞停震屏 13px·e^(−t/1.6)）+ typography（逐字入场）
 * §5 实现：engine/palette + engine/type + engine/rhythm + Look 的 Stage + 本片自有机制（绕行流线 + Kt 读数）
 * §6 闸门：qa / vqa / validateEnergyPlan
 */
import React from "react";
import { AbsoluteFill, Audio, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import { EASE } from "../../../demos/_fixtures/Polish";
import { rand } from "../../../demos/_fixtures/Motion";
import { LOOKS, Stage, alpha, type } from "../../../demos/_fixtures/Look";
import { derivePalette, checkPalette } from "../../engine/palette";
import { pinSfx, validateEnergyPlan, type Segment } from "../../engine/rhythm";
import { GRID, Reveal, planReveal } from "../../engine/type";

export const PLANE_WINDOW_DURATION = 600; // 20s @30fps
const FPS = 30;

/** 旁白实测时长（vo/timing.json：s1 141f / s2 139f / s3 114f）→ 起始帧 */
const VO = { s1: 45, s2: 200, s3: 440 } as const;

export const ENERGY_PLAN: Segment[] = [
  { id: "open", intent: "让观众看见一排方窗与它的四个直角", energy: "低", start: 0, durationInFrames: 150, beats: [110] },
  { id: "stress", intent: "应力在四个直角挤成一束（Kt 攀到 3.0）", energy: "中", start: 150, durationInFrames: 210, beats: [260, 355] },
  { id: "crack", intent: "直角起裂，机身被撕开", energy: "高", start: 360, durationInFrames: 60, beats: [380] },
  { id: "round", intent: "圆角让应力绕行（Kt 落到 1.0）", energy: "低", start: 420, durationInFrames: 180, beats: [446, 470, 554] },
];

const P = derivePalette({ seed: "#4a6b8a", mood: "dark", bgSaturation: 0.1 });
const L = LOOKS.graphite;
const CONTRAST = checkPalette(P);

const SFX = pinSfx([
  { peak: 20, src: "whoosh-big", volume: 0.22, note: "冷开场" },
  { peak: 356, src: "whoosh-big", volume: 0.38, note: "应力逼近上限" },
  { peak: 380, src: "impact-cine-big", volume: 0.72, note: "起裂撞停（全片唯一大冲击）" },
  { peak: 470, src: "bass-hit-short", volume: 0.32, note: "圆角完成" },
]);

const easeOut = EASE.out;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** 圆角窗形 path（r=0 即致命直角）。 */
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
 * 绕行流线：**形状跟随**的等值线——把窗形逐圈外扩，每圈一条细线。
 * 直角时角部线距被压到最小（视觉上挤成束）；圆角变大时角部舒展开——这才是"应力集中"的画法。
 */
const FlowLines: React.FC<{ cx: number; cy: number; w: number; h: number; radius: number; stress: number; count: number; color: string; accent: string }> = ({ cx, cy, w, h, radius, stress, count, color, accent }) => {
  const frame = useCurrentFrame();
  return (
    <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
      {Array.from({ length: count }).map((_, i) => {
        const k = i / count;
        const offsetBase = 14 + i * (26 + 30 * radius * 0.02);
        const pinch = (1 - Math.min(1, radius / 96)) * (1 - k);
        const offset = offsetBase * (1 - 0.34 * pinch);
        const dash = 8 + Math.round(6 * (1 - k));
        const phase = ((frame * (0.6 + 0.5 * (1 - k))) % (dash * 3)) / (dash * 3);
        const opacity = 0.1 + 0.5 * Math.pow(1 - k, 2.1) * (0.35 + 0.65 * stress);
        const isHot = k > 0.62 && stress > 0.5;
        return (
          <path
            key={i}
            d={windowPath(cx, cy, w + offset * 2, h + offset * 2, radius + offset)}
            fill="none"
            stroke={isHot ? accent : color}
            strokeOpacity={opacity}
            strokeWidth={k > 0.75 ? 1.6 : 1.1}
            strokeDasharray={`${dash} ${dash * 2}`}
            strokeDashoffset={(phase * dash * 3).toFixed(1)}
          />
        );
      })}
    </svg>
  );
};

/** 直角处的热力斑：半径随应力涨、随圆角消退。 */
const HotCorner: React.FC<{ x: number; y: number; stress: number; radius: number; color: string }> = ({ x, y, stress, radius, color }) => {
  const fade = clamp01(1 - radius / 110);
  const r = 74 * (0.55 + 0.45 * stress) * fade;
  if (r < 4) return null;
  return (
    <div
      style={{
        position: "absolute",
        left: x - r,
        top: y - r,
        width: r * 2,
        height: r * 2,
        borderRadius: "50%",
        background: `radial-gradient(circle, ${alpha(color, 0.62 * stress * fade)} 0%, ${alpha(color, 0.16 * stress * fade)} 38%, transparent 66%)`,
        filter: "blur(6px)",
      }}
    />
  );
};

/** 舷窗本体：外框 + 玻璃（内暗部/斜向高光/内衬线）。 */
const Window: React.FC<{ cx: number; cy: number; w: number; h: number; radius: number; inOpacity: number; stress: number; gid: string }> = ({ cx, cy, w, h, radius, inOpacity, stress, gid }) => (
  <svg width={1920} height={1080} style={{ position: "absolute", inset: 0, opacity: inOpacity }}>
    <defs>
      <linearGradient id={`glass-${gid}`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#dfeaf6" stopOpacity="0.24" />
        <stop offset="38%" stopColor="#8fa7c0" stopOpacity="0.06" />
        <stop offset="66%" stopColor="#0d141d" stopOpacity="0.38" />
        <stop offset="100%" stopColor="#05080d" stopOpacity="0.62" />
      </linearGradient>
      <linearGradient id={`hl-${gid}`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#ffffff" stopOpacity="0.55" />
        <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
      </linearGradient>
    </defs>
    <path d={windowPath(cx, cy, w + 26, h + 26, radius + 12)} fill={alpha("#0a0f16", 0.92)} stroke={alpha("#c8d6e6", 0.22)} strokeWidth={1.2} />
    <path d={windowPath(cx, cy, w, h, radius)} fill={`url(#glass-${gid})`} stroke={alpha("#e8f0fa", 0.7)} strokeWidth={2.4} />
    <path d={windowPath(cx, cy, w - 16, h - 16, Math.max(0, radius - 8))} fill="none" stroke={alpha("#9fb4cc", 0.28)} strokeWidth={1} />
    <path d={windowPath(cx, cy, w - 34, h - 34, Math.max(0, radius - 16))} fill="none" stroke={`url(#hl-${gid})`} strokeWidth={26} strokeOpacity={0.14} />
    <path d={windowPath(cx, cy, w, h, radius)} fill={alpha("#46d5e8", 0.05 + 0.1 * stress)} />
  </svg>
);

const Crack: React.FC<{ from: { x: number; y: number }; growth: number; seed: number; dir?: { x: number; y: number }; width?: number }> = ({ from, growth, seed, dir = { x: 1, y: 0 }, width = 2.4 }) => {
  const pts: string[] = [`M${from.x} ${from.y}`];
  let x = from.x;
  let y = from.y;
  for (let i = 0; i < 18; i += 1) {
    x += dir.x * (30 + rand(seed + i * 3) * 46);
    y += dir.y * (30 + rand(seed + i * 5 + 1) * 40) + (rand(seed + i * 7 + 2) - 0.45) * 34;
    pts.push(`L${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  const shown = Math.max(2, Math.round(2 + 17 * clamp01(growth)));
  const d = pts.slice(0, shown + 1).join(" ");
  return (
    <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
      <path d={d} stroke={alpha("#ffd9a0", 0.92)} strokeWidth={(width * (0.7 + 0.6 * clamp01(growth))).toFixed(2)} fill="none" />
      <path d={d} stroke={alpha("#ff8a3c", 0.28)} strokeWidth={9} fill="none" filter="blur(5px)" />
      {Array.from({ length: 14 }).map((_, i) => {
        const t = clamp01(growth) * 1.15;
        const jx = from.x + (i + 1) * 30 * t * (0.6 + rand(i * 3) * 0.8);
        const jy = from.y + (rand(i * 7 + 2) - 0.45) * 240 * t;
        const o = clamp01(growth * 1.4 - i * 0.06);
        return <circle key={i} cx={jx} cy={jy} r={1.4 + rand(i * 11) * 2.2} fill="#ffd9a0" opacity={o * 0.8} />;
      })}
    </svg>
  );
};

/** 工程读数：应力集中系数 Kt（tabular-nums）。 */
const Kt: React.FC<{ value: number; muted: boolean }> = ({ value, muted }) => (
  <div style={{ position: "absolute", left: GRID.margin, top: 800, fontVariantNumeric: "tabular-nums" }}>
    <div style={{ ...type(22, 600, { mono: true, caps: true }), opacity: 0.62, color: "#c8d6e6" }}>STRESS CONCENTRATION  Kt</div>
    <div style={{ fontSize: 96, fontWeight: 700, lineHeight: 1.02, fontFamily: "Consolas, monospace", color: muted ? "#7fd7e6" : "#ffb066" }}>{value.toFixed(2)}</div>
    <div style={{ ...type(22, 500), opacity: 0.55, color: "#c8d6e6" }}>{muted ? "圆角：应力绕行" : "直角：应力堆积"}</div>
  </div>
);

export const PlaneWindow: React.FC = () => {
  const frame = useCurrentFrame();
  const title = planReveal("为什么舷窗是圆的", { start: 26, gap: 3, dur: 22, ease: easeOut, emphasis: "圆", emphasisTrack: [0.03, -0.02] });
  const kicker = planReveal("彗星号 · 1954", { start: 8, gap: 3, dur: 18, ease: easeOut });
  const closing = planReveal("圆角不是审美，是让应力绕行", { start: VO.s3 + 8, gap: 3, dur: 20, ease: easeOut, emphasis: "绕行", emphasisTrack: [0.02, -0.02] });

  const panelIn = clamp01(interpolate(frame, [0, 42], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  const radius = interpolate(frame, [446, 500], [0, 96], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: EASE.smooth });
  const stress = frame < 150 ? 0.2 : interpolate(frame, [150, 378], [0.25, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: EASE.out });
  const crackGrowth = interpolate(frame, [374, 432], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: EASE.exit });
  const rip = clamp01(interpolate(frame, [380, 426], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  const shake = frame >= 380 ? 13 * Math.exp(-(frame - 380) / 1.6) * Math.sin((frame - 380) * 2.1) : 0;
  // crash-zoom-punch 卡：6f log 空间 ease-in 急推到目标，峰值 ×2.34，随后过冲回弹到 ×2.2
  const zoomIn = frame >= 374 ? Math.exp(Math.log(1) + (Math.log(2.0) - Math.log(1)) * Math.pow(clamp01((frame - 374) / 6), 4)) : 1;
  const zoomSettle = frame >= 380 ? Math.exp(Math.log(2.0) + (Math.log(1.86) - Math.log(2.0)) * clamp01((frame - 380) / 30)) : zoomIn;
  const zoom = frame >= 380 ? zoomSettle : zoomIn;
  // 到位帧一记过曝闪光（指数衰减 ~6f）
  const flash = frame >= 380 ? Math.exp(-(frame - 380) / 5.5) * 0.5 : 0;
  const darken = clamp01(interpolate(frame, [384, 442], [0, 0.55], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  const relief = clamp01(interpolate(frame, [470, 545], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));

  const kt = 3 - 2 * clamp01(radius / 96); // 直角 3.0 → 圆角 1.0
  const ktShown = frame < 200 ? 1 : kt;

  const windows = [
    { cx: 620, cy: 620, w: 268, h: 190 },
    { cx: 1000, cy: 620, w: 268, h: 190 },
    { cx: 1380, cy: 620, w: 268, h: 190 },
  ];
  const cornersOf = (w: { cx: number; cy: number; w: number; h: number }) => [
    { x: w.cx - w.w / 2, y: w.cy - w.h / 2 },
    { x: w.cx + w.w / 2, y: w.cy - w.h / 2 },
    { x: w.cx - w.w / 2, y: w.cy + w.h / 2 },
    { x: w.cx + w.w / 2, y: w.cy + w.h / 2 },
  ];

  return (
    <Stage look={L} keyLight={{ x: 0.34, y: 0.14 }} fill={{ x: 0.88, y: 0.92 }} breathe={0.5} grain={0.05} vignette={0.12}>
      <div style={{ position: "absolute", left: 0, top: 0, width: 1920, height: 1080, transformOrigin: "486px 525px", transform: `scale(${zoom.toFixed(4)}) translate(${shake.toFixed(2)}px, 0) rotate(${(shake * 0.03).toFixed(3)}deg)` }}>
        {/* 面板两半：峰值后上下分离，裂缝里透出黑腔（撕开的重量全靠这里） */}
        <div style={{ position: "absolute", left: 0, top: 0, width: 1920, height: 556, background: `linear-gradient(180deg, ${alpha("#0b1119", 0.5)}, ${alpha("#141c27", 0.5)})`, transform: `translateY(${(-rip * 46).toFixed(1)}px)` }} />
        <div style={{ position: "absolute", left: 0, top: 556, width: 1920, height: 524, background: `linear-gradient(180deg, ${alpha("#0a0f16", 0.5)}, ${alpha("#070c13", 0.5)})`, transform: `translateY(${(rip * 30).toFixed(1)}px)` }} />
        {/* 裂口黑腔（分离后露出的深缝） */}
        <div style={{ position: "absolute", left: 0, top: 520, width: 1920, height: 72, background: "#000", opacity: rip, filter: "blur(2px)" }} />
        {/* 撕口边缘的金属毛刺（两条亮边） */}
        <div style={{ position: "absolute", left: 0, top: 548 - rip * 46, width: 1920, height: 2, background: alpha("#ffe0b0", 0.5 * rip) }} />
        <div style={{ position: "absolute", left: 0, top: 574 + rip * 30, width: 1920, height: 2, background: alpha("#c8d6e6", 0.32 * rip) }} />

        <div style={{ opacity: panelIn }}>
          {windows.map((w, i) => (
            <React.Fragment key={i}>
              <FlowLines cx={w.cx} cy={w.cy} w={w.w} h={w.h} radius={radius} stress={stress} count={7} color="#8fb6d8" accent="#ffb066" />
              {cornersOf(w).map((c, ci) => (
                <HotCorner key={ci} x={c.x} y={c.y} stress={stress} radius={radius} color="#ff8a3c" />
              ))}
              <Window cx={w.cx} cy={w.cy} w={w.w} h={w.h} radius={radius} inOpacity={panelIn} stress={stress} gid={`w${i}`} />
            </React.Fragment>
          ))}
        </div>

        {frame >= 372 ? <Crack from={{ x: 486, y: 525 }} dir={{ x: -1, y: -0.55 }} width={3.2} growth={crackGrowth} seed={7} /> : null}
        {/* 碎片：在缩放层内飞散（跟着镜头一起放大，不然会飘在玻璃中间） */}
        {rip > 0.02
          ? Array.from({ length: 18 }).map((_, i) => {
              const t = clamp01((frame - 380) / 40);
              const ang = -2.2 + rand(i * 5) * 1.6;
              const spd = 90 + rand(i * 9) * 300;
              const px = 486 + Math.cos(ang) * spd * t;
              const py = 525 + Math.sin(ang) * spd * t + 120 * t * t;
              const rot = (rand(i * 3) - 0.5) * 700 * t;
              const size = 5 + rand(i * 13) * 14;
              return (
                <div key={`d${i}`} style={{ position: "absolute", left: px, top: py, width: size * 1.7, height: size * 0.7, background: alpha("#cfdcea", 0.8 * (1 - t)), transform: `rotate(${rot.toFixed(0)}deg)`, boxShadow: `0 0 12px ${alpha("#ffd8a8", 0.45 * (1 - t))}` }} />
              );
            })
          : null}
        {/* 玻璃放射裂纹（从裂源直角向窗内散开） */}
        {frame >= 378
          ? Array.from({ length: 6 }).map((_, i) => {
              const a = 0.35 + i * 0.42;
              const len = (60 + rand(i * 17) * 90) * clamp01((frame - 378) / 26);
              return (
                <svg key={`g${i}`} width={1920} height={1080} style={{ position: "absolute", inset: 0, opacity: 0.75 }}>
                  <path d={`M486 525 L${(486 + Math.cos(a) * len).toFixed(1)} ${(525 + Math.sin(a) * len).toFixed(1)}`} stroke={alpha("#eaf2ff", 0.65)} strokeWidth={1.1} fill="none" />
                </svg>
              );
            })
          : null}
      </div>

      <AbsoluteFill style={{ background: "#000", opacity: darken }} />
      <AbsoluteFill style={{ background: "#ffe6c4", opacity: flash }} />

      <div style={{ position: "absolute", left: GRID.margin, top: 148, display: "flex", alignItems: "center", gap: 20 }}>
        <Reveal units={kicker} style={{ ...type(22, 700, { caps: true }), color: "#ffb066", letterSpacing: "0.2em" }} />
        <div style={{ width: 120, height: 1.5, background: alpha("#e8f0fa", 0.35) }} />
      </div>
      <div style={{ position: "absolute", left: GRID.margin, top: 200 }}>
        <Reveal units={title} dy={70} blur={20} gap="0.06em" ease={easeOut} style={{ ...type(132, 650, { serif: true }), color: "#f2f6fb" }} />
      </div>

      {frame >= 200 ? <Kt value={ktShown} muted={radius > 60} /> : null}

      {relief > 0 ? (
        <div style={{ position: "absolute", left: GRID.margin, bottom: 118, opacity: relief }}>
          <Reveal units={closing} dy={40} blur={12} gap="0.05em" ease={easeOut} style={{ ...type(76, 650), color: "#f2f6fb", textShadow: `0 2px 24px ${alpha("#05080d", 0.9)}` }} />
        </div>
      ) : null}
    </Stage>
  );
};

/** 完整版：旁白（按 timing 反推起始帧）+ 音效（峰值钉帧）+ 轻 BGM。 */
export const PlaneWindowFull: React.FC = () => (
  <AbsoluteFill>
    <PlaneWindow />
    <Sequence from={VO.s1}><Audio src={staticFile("vo/s1.mp3")} /></Sequence>
    <Sequence from={VO.s2}><Audio src={staticFile("vo/s2.mp3")} /></Sequence>
    <Sequence from={VO.s3}><Audio src={staticFile("vo/s3.mp3")} /></Sequence>
    {SFX.map((sfx) => (
      <Sequence key={sfx.src + sfx.from} from={sfx.from}>
        <Audio src={staticFile(`sfx/${sfx.src}.mp3`)} volume={sfx.volume} />
      </Sequence>
    ))}
    <Audio src={staticFile("bgm/tech-house.mp3")} volume={0.16} />
  </AbsoluteFill>
);

export const PLANE_WINDOW_RHYTHM = validateEnergyPlan(ENERGY_PLAN, { fps: FPS });

void CONTRAST;

/**
 * 「为什么舷窗是圆的」v5 —— 结构重做：从"一个母题撑 20 秒"改成 8 段 / 每段一种视觉模式
 *
 * 上一版（v4）的问题（主人反馈）：太简陋、太单调、内容含量少、走马观花、不吸引人。
 * 诊断：整片只有一条信息（应力集中）和一种镜头（三个方窗在画面中间），信息密度与镜头变化都太少。
 * 本版的做法（对应 METHODOLOGY §2 能量图 + §4 选词）：
 *   8 段，每段换一种"视觉模式"，并叠加标注/数字/尺寸，让画面一直有新信息进来：
 *     S1 事件（日期戳 + 航线 + 两次空难节点闪烁）
 *     S2 微距（推进到窗角裂源，标注 r = 0）
 *     S3 工程图解（蓝图网格 + 尺寸箭头 + 等值线 + Kt 公式读数）
 *     S4 **左右分屏对比**（方角 vs 圆角，同载荷同冲击，应力条 3.00 vs 1.00）
 *     S5 剖视（玻璃/密封/加强环/蒙皮 多层 + 尺寸标注 + 铆钉阵列 + 平移扫描）
 *     S6 案例蒙太奇（发动机舱门 / 检修口 / 舱门圆角，三连切）
 *     S7 结论 + 来源行
 *   旁白 6 句由 edge-tts 生成，镜头时长按 vo2/timing.json 反推（209/174/180/189/179/161 帧）。
 *
 * 复用：engine/type 的 Reveal、engine/rhythm 的 pinSfx、demos/_fixtures/Look 的 Stage/type/alpha、
 *       以及本片自有机制（windowPath 圆角补间 / 绕行流线 / 裂纹 / Kt 读数）。
 */
import React from "react";
import { AbsoluteFill, Audio, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";
import { EASE } from "../../../demos/_fixtures/Polish";
import { rand } from "../../../demos/_fixtures/Motion";
import { LOOKS, Stage, alpha, type } from "../../../demos/_fixtures/Look";
import { pinSfx, type Segment } from "../../engine/rhythm";
import { GRID, Reveal, planReveal } from "../../engine/type";

export const PLANE_WINDOW_V5_DURATION = 1272; // ≈42.4s @30fps
const FPS = 30;

/** 旁白起始帧（按 vo2/timing.json 句长 + 句间留白排；旁白是节奏的骨架） */
const VO = { n1: 30, n2: 260, n3: 455, n4: 656, n5: 866, n6: 1066 } as const;
const SHOT = { s1: 0, s2: 260, s3: 455, s4: 656, s5: 866, s6: 1066 };

export const ENERGY_PLAN_V5: Segment[] = [
  { id: "s1-event", intent: "半年内两次解体，都在三万五千英尺", energy: "低", start: 0, durationInFrames: 260, beats: [150, 225] },
  { id: "s2-macro", intent: "裂纹全部从方窗的角开始", energy: "中", start: 260, durationInFrames: 195, beats: [300, 420] },
  { id: "s3-diagram", intent: "直角把应力放大三倍（Kt 读数）", energy: "中高", start: 455, durationInFrames: 201, beats: [500, 620] },
  { id: "s4-compare", intent: "同样载荷下，方角裂、圆角不裂", energy: "高", start: 656, durationInFrames: 210, beats: [700, 780] },
  { id: "s5-section", intent: "现代舷窗：圆角 + 加强环把载荷绕开", energy: "低", start: 866, durationInFrames: 200, beats: [900, 1000] },
  { id: "s6-montage", intent: "这条规则写在所有工程手册里", energy: "中", start: 1066, durationInFrames: 110, beats: [1090, 1120, 1150] },
  { id: "s7-outro", intent: "别让应力找到尖角", energy: "低", start: 1176, durationInFrames: 96, beats: [1200] },
];

const L = LOOKS.graphite;
const LF = LOOKS.porcelain; // 工程图纸（浅底）用于 S3/S5 的图解模式

const SFX = pinSfx([
  { peak: 150, src: "whoosh-big", volume: 0.3, note: "S1 第二次事件" },
  { peak: 300, src: "whoosh-big", volume: 0.28, note: "S2 推进到裂源" },
  { peak: 620, src: "bass-hit-short", volume: 0.26, note: "S3 读数落定" },
  { peak: 700, src: "impact-cine-big", volume: 0.68, note: "S4 同一冲击（峰值）" },
  { peak: 1090, src: "whoosh-big", volume: 0.24, note: "S6 第一切" },
  { peak: 1120, src: "whoosh-big", volume: 0.24, note: "S6 第二切" },
  { peak: 1150, src: "bass-hit-short", volume: 0.22, note: "S6 第三切" },
]);

const easeOut = EASE.out;
const c01 = (v: number) => Math.min(1, Math.max(0, v));
/** 段落内的局部帧（用于"这段的第几帧"驱动的动画） */
const local = (frame: number, start: number) => frame - start;

function windowPath(cx: number, cy: number, w: number, h: number, r: number): string {
  const rr = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  const x0 = cx - w / 2;
  const y0 = cy - h / 2;
  const x1 = cx + w / 2;
  const y1 = cy + h / 2;
  if (rr <= 0.5) return `M${x0} ${y0} L${x1} ${y0} L${x1} ${y1} L${x0} ${y1} Z`;
  return `M${x0 + rr} ${y0} L${x1 - rr} ${y0} A${rr} ${rr} 0 0 1 ${x1} ${y0 + rr} L${x1} ${y1 - rr} A${rr} ${rr} 0 0 1 ${x1 - rr} ${y1} L${x0 + rr} ${y1} A${rr} ${rr} 0 0 1 ${x0} ${y1 - rr} L${x0} ${y0 + rr} A${rr} ${rr} 0 0 1 ${x0 + rr} ${y0} Z`;
}

/** 绕行流线（形状跟随的等值线；直角处挤成束） */
const FlowLines: React.FC<{ cx: number; cy: number; w: number; h: number; radius: number; stress: number; count?: number; color: string; accent: string; opacity?: number }> = ({ cx, cy, w, h, radius, stress, count = 7, color, accent, opacity = 1 }) => {
  const frame = useCurrentFrame();
  return (
    <svg width={1920} height={1080} style={{ position: "absolute", inset: 0, opacity }}>
      {Array.from({ length: count }).map((_, i) => {
        const k = i / count;
        const offsetBase = 12 + i * (24 + 30 * radius * 0.02);
        const pinch = (1 - Math.min(1, radius / 96)) * (1 - k);
        const offset = offsetBase * (1 - 0.34 * pinch);
        const dash = 8 + Math.round(6 * (1 - k));
        const phase = ((frame * (0.6 + 0.5 * (1 - k))) % (dash * 3)) / (dash * 3);
        return (
          <path key={i} d={windowPath(cx, cy, w + offset * 2, h + offset * 2, radius + offset)} fill="none"
            stroke={k > 0.62 && stress > 0.5 ? accent : color}
            strokeOpacity={(0.12 + 0.5 * Math.pow(1 - k, 2.1) * (0.35 + 0.65 * stress)).toFixed(3)}
            strokeWidth={k > 0.75 ? 1.6 : 1.1} strokeDasharray={`${dash} ${dash * 2}`} strokeDashoffset={(phase * dash * 3).toFixed(1)} />
        );
      })}
    </svg>
  );
};

/** 裂源热斑 */
const HotCorner: React.FC<{ x: number; y: number; stress: number; radius: number; r0?: number }> = ({ x, y, stress, radius, r0 = 74 }) => {
  const fade = c01(1 - radius / 110);
  const r = r0 * (0.55 + 0.45 * stress) * fade;
  if (r < 4) return null;
  return <div style={{ position: "absolute", left: x - r, top: y - r, width: r * 2, height: r * 2, borderRadius: "50%", background: `radial-gradient(circle, ${alpha("#ff8a3c", 0.62 * stress * fade)} 0%, ${alpha("#ff8a3c", 0.16 * stress * fade)} 38%, transparent 66%)`, filter: "blur(6px)" }} />;
};

const Crack: React.FC<{ from: { x: number; y: number }; growth: number; seed: number; dir?: { x: number; y: number }; width?: number; color?: string }> = ({ from, growth, seed, dir = { x: 1, y: 0 }, width = 2.4, color = "#ffd9a0" }) => {
  const pts: string[] = [`M${from.x} ${from.y}`];
  let x = from.x;
  let y = from.y;
  for (let i = 0; i < 18; i += 1) {
    x += dir.x * (26 + rand(seed + i * 3) * 40);
    y += dir.y * (26 + rand(seed + i * 5 + 1) * 34) + (rand(seed + i * 7 + 2) - 0.45) * 30;
    pts.push(`L${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  const shown = Math.max(2, Math.round(2 + 17 * c01(growth)));
  const d = pts.slice(0, shown + 1).join(" ");
  return (
    <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
      <path d={d} stroke={alpha(color, 0.92)} strokeWidth={(width * (0.7 + 0.6 * c01(growth))).toFixed(2)} fill="none" />
      <path d={d} stroke={alpha(color, 0.28)} strokeWidth={9} fill="none" filter="blur(5px)" />
    </svg>
  );
};

/** 舷窗（玻璃 + 外框 + 高光），可切换"线框/实体"两种画法 */
const Window: React.FC<{ cx: number; cy: number; w: number; h: number; radius: number; solid?: boolean; stress?: number; gid: string; opacity?: number }> = ({ cx, cy, w, h, radius, solid = true, stress = 0, gid, opacity = 1 }) => (
  <svg width={1920} height={1080} style={{ position: "absolute", inset: 0, opacity }}>
    <defs>
      <linearGradient id={`g-${gid}`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#dfeaf6" stopOpacity="0.24" />
        <stop offset="40%" stopColor="#8fa7c0" stopOpacity="0.06" />
        <stop offset="68%" stopColor="#0d141d" stopOpacity="0.38" />
        <stop offset="100%" stopColor="#05080d" stopOpacity="0.62" />
      </linearGradient>
      <linearGradient id={`h-${gid}`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#ffffff" stopOpacity="0.5" />
        <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
      </linearGradient>
    </defs>
    {solid ? (
      <>
        <path d={windowPath(cx, cy, w + 24, h + 24, radius + 11)} fill={alpha("#0a0f16", 0.92)} stroke={alpha("#c8d6e6", 0.22)} strokeWidth={1.2} />
        <path d={windowPath(cx, cy, w, h, radius)} fill={`url(#g-${gid})`} stroke={alpha("#e8f0fa", 0.7)} strokeWidth={2.2} />
        <path d={windowPath(cx, cy, w - 16, h - 16, Math.max(0, radius - 8))} fill="none" stroke={alpha("#9fb4cc", 0.28)} strokeWidth={1} />
        <path d={windowPath(cx, cy, w - 34, h - 34, Math.max(0, radius - 16))} fill="none" stroke={`url(#h-${gid})`} strokeWidth={24} strokeOpacity={0.14} />
        <path d={windowPath(cx, cy, w, h, radius)} fill={alpha("#46d5e8", 0.05 + 0.1 * stress)} />
      </>
    ) : (
      <>
        <path d={windowPath(cx, cy, w, h, radius)} fill={alpha("#e8f0fa", 0.05)} stroke={alpha("#e8f0fa", 0.85)} strokeWidth={2.6} />
        <path d={windowPath(cx, cy, w + 22, h + 22, radius + 10)} fill="none" stroke={alpha("#9fb4cc", 0.5)} strokeWidth={1} strokeDasharray="7 5" />
      </>
    )}
  </svg>
);

/** 工程标注：引线 + 方框文字（图纸模式用） */
const Callout: React.FC<{ at: { x: number; y: number }; tx: number; ty: number; text: string; tone?: "amber" | "ink"; progress?: number }> = ({ at, tx, ty, text, tone = "amber", progress = 1 }) => (
  <svg width={1920} height={1080} style={{ position: "absolute", inset: 0, opacity: c01(progress) }}>
    <path d={`M${at.x} ${at.y} L${tx} ${ty} L${tx + (tx > at.x ? 60 : -60)} ${ty}`} stroke={tone === "amber" ? alpha("#ff9a3c", 0.9) : alpha("#8fa7c0", 0.85)} strokeWidth={1.4} fill="none" />
    <circle cx={at.x} cy={at.y} r={3.4} fill={tone === "amber" ? "#ff9a3c" : "#8fa7c0"} />
    <text x={tx + (tx > at.x ? 70 : -70)} y={ty + 7} fill={tone === "amber" ? "#ffb066" : "#cfdcea"} fontSize={24} fontFamily="Consolas, monospace" textAnchor={tx > at.x ? "start" : "end"}>{text}</text>
  </svg>
);

/** 应力条对比（S4 底部）：两根等宽柱，长度随应力 */
const StressBars: React.FC<{ left: number; right: number; progress: number }> = ({ left, right, progress }) => {
  const max = 3.2;
  const p = c01(progress);
  // 两根条分列左右两半（原来共用同一个 left → 叠在一起糊成一团）
  const bar = (v: number, x: number, color: string, label: string) => (
    <div style={{ position: "absolute", left: x, top: 880, width: 620 }}>
      <div style={{ ...type(20, 700, { mono: true, caps: true }), color, opacity: 0.9 }}>{label}</div>
      <div style={{ marginTop: 6, height: 14, width: 620, background: alpha("#e8f0fa", 0.08), borderRadius: 3 }}>
        <div style={{ height: 14, width: (620 * (v / max) * p).toFixed(1), background: color, borderRadius: 3, boxShadow: `0 0 18px ${alpha(color, 0.5)}` }} />
      </div>
      <div style={{ marginTop: 4, fontFamily: "Consolas, monospace", fontSize: 30, color }}>{v.toFixed(2)}</div>
    </div>
  );
  return (
    <>
      {bar(left, 150, "#ff8a3c", "SQUARE  r = 0   Kt")}
      {bar(right, 1112, "#7fd7e6", "ROUND   r = 96  Kt")}
    </>
  );
};

export const PlaneWindowV5: React.FC = () => {
  const frame = useCurrentFrame();

  // ── S1 事件（0–260）：日期戳 + 航线 + 两次节点闪烁 ──
  const s1 = local(frame, SHOT.s1);
  const s1In = c01(s1 / 26);
  const ev1 = frame >= 120 && frame < 134 ? 1 : 0;
  const ev2 = frame >= 220 && frame < 234 ? 1 : 0;
  const title = planReveal("为什么舷窗是圆的", { start: 22, gap: 3, dur: 22, ease: easeOut, emphasis: "圆", emphasisTrack: [0.03, -0.02] });
  const stamp = planReveal("1954 · 半年 · 两次 · 35,000 ft", { start: 132, gap: 3, dur: 16, ease: easeOut });

  // ── S2 微距（260–455）：推进到窗角，裂源标注 ──
  const s2 = local(frame, SHOT.s2);
  const s2Zoom = 1 + 1.15 * c01(s2 / 60);
  const s2Crack = c01((s2 - 40) / 70);
  const macro = planReveal("裂纹全部从方窗的角开始", { start: VO.n2 - 8, gap: 3, dur: 20, ease: easeOut, emphasis: "角" });

  // ── S3 工程图解（455–656）：蓝图 + Kt 读数 ──
  const s3 = local(frame, SHOT.s3);
  const s3In = c01(s3 / 24);
  const plan = planReveal("Kt = σmax / σnom", { start: VO.n3 + 16, gap: 4, dur: 20, ease: easeOut });
  const ktDiag = 1 + 2 * c01((s3 - 20) / 90); // 1 → 3.0

  // ── S4 左右分屏（656–866）：同一冲击，左裂右不裂 ──
  const s4 = local(frame, SHOT.s4);
  const split = c01(s4 / 20);
  const impact = c01((s4 - 44) / 30);
  const shake = s4 >= 44 ? 13 * Math.exp(-(s4 - 44) / 1.6) * Math.sin((s4 - 44) * 2.1) : 0;
  const flash = s4 >= 44 ? Math.exp(-(s4 - 44) / 5.5) * 0.42 : 0;
  const compare = planReveal("只把角改圆，应力几乎不再堆积", { start: VO.n4 - 6, gap: 3, dur: 20, ease: easeOut, emphasis: "圆角", emphasisTrack: [0.02, -0.02] });

  // ── S5 剖视（866–1066）：多层结构 + 尺寸 + 加强环 ──
  const s5 = local(frame, SHOT.s5);
  const s5In = c01(s5 / 26);
  const scan = interpolate(s5, [20, 200], [-260, 260], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const ring = c01((s5 - 50) / 60);
  const section = planReveal("圆角 + 一圈加强环，把载荷绕开", { start: VO.n5 - 4, gap: 3, dur: 20, ease: easeOut, emphasis: "加强环" });

  // ── S6 案例蒙太奇（1066–1176）：三连切 ──
  const caseIdx = frame < 1090 ? 0 : frame < 1120 ? 1 : 2;
  const caseProgress = c01((local(frame, SHOT.s6) % 30) / 16);

  // ── S7 结论（1176–1272） ──
  const outro = planReveal("别让应力找到尖角", { start: 1186, gap: 3.5, dur: 24, ease: easeOut, emphasis: "尖角", emphasisTrack: [0.03, -0.03] });

  return (
    <AbsoluteFill style={{ background: "#05080d" }}>
      {/* ══ S1 事件 ══ */}
      {frame < SHOT.s2 + 10 ? (
        <Stage look={L} keyLight={{ x: 0.36, y: 0.12 }} breathe={0.5} grain={0.05} vignette={0.14} intensity={1 - ev1 * 0.3 - ev2 * 0.3}>
          {/* 机身弧线 + 一排方窗（侧视图） */}
          <svg width={1920} height={1080} style={{ position: "absolute", inset: 0, opacity: s1In }}>
            <path d="M120 700 C 420 520, 1480 500, 1820 660 L1820 690 C 1450 545, 430 565, 120 736 Z" fill={alpha("#8fa7c0", 0.1)} stroke={alpha("#c8d6e6", 0.4)} strokeWidth={2} />
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <rect key={i} x={470 + i * 190} y={614 - i * 3} width={96} height={68} rx={0} fill={alpha("#46d5e8", 0.06)} stroke={alpha("#e8f0fa", 0.55)} strokeWidth={2} />
            ))}
            <text x={470} y={806} fill={alpha("#c8d6e6", 0.75)} fontSize={26} fontFamily="Consolas, monospace">DE HAVILLAND COMET · SIDE VIEW</text>
          </svg>
          {/* 两次空难：节点 + 高度 */}
          {[{ x: 620, y: 560, on: ev1, d: "1954.01.10" }, { x: 1240, y: 556, on: ev2, d: "1954.04.08" }].map((e, i) => (
            <div key={i} style={{ position: "absolute", left: e.x, top: e.y, opacity: c01(s1 / 40) }}>
              <div style={{ width: 14, height: 14, borderRadius: 8, background: e.on ? "#ff5a5a" : alpha("#ff5a5a", 0.5), boxShadow: `0 0 ${e.on ? 34 : 10}px ${alpha("#ff5a5a", 0.8)}` }} />
              <div style={{ marginTop: 10, fontFamily: "Consolas, monospace", fontSize: 22, color: alpha("#ffd0d0", 0.85) }}>{e.d}</div>
              <div style={{ fontFamily: "Consolas, monospace", fontSize: 20, color: alpha("#ffd0d0", 0.6) }}>35,000 ft · 解体</div>
            </div>
          ))}
          {stamp.length ? (
            <div style={{ position: "absolute", left: GRID.margin, top: 156 }}>
              <Reveal units={stamp} style={{ ...type(30, 700, { mono: true, caps: true }), color: "#ffb066" }} />
            </div>
          ) : null}
          <div style={{ position: "absolute", left: GRID.margin, top: 206 }}>
            <Reveal units={title} dy={64} blur={18} gap="0.06em" ease={easeOut} style={{ ...type(126, 650, { serif: true }), color: "#f2f6fb" }} />
          </div>
        </Stage>
      ) : null}

      {/* ══ S2 微距裂源 ══ */}
      {frame >= SHOT.s2 - 8 && frame < SHOT.s3 - 6 ? (
        <Stage look={L} keyLight={{ x: 0.7, y: 0.2 }} grain={0.06} vignette={0.16}>
          <div style={{ position: "absolute", inset: 0, transformOrigin: "560px 620px", transform: `scale(${(s2Zoom * 1.6).toFixed(3)})` }}>
            <Window cx={560} cy={620} w={420} h={300} radius={0} solid={false} gid="macro" opacity={c01(s2 / 18)} />
            <FlowLines cx={560} cy={620} w={420} h={300} radius={0} stress={0.85} count={8} color="#8fb6d8" accent="#ffb066" />
            <HotCorner x={560 - 210} y={620 - 150} stress={1} radius={0} r0={120} />
            {[0, 1, 2, 3].map((i) => (
              <HotCorner key={i} x={560 + (i % 2 ? 210 : -210)} y={620 + (i < 2 ? -150 : 150)} stress={1} radius={0} r0={96} />
            ))}
            <Crack from={{ x: 350, y: 470 }} dir={{ x: -1, y: -0.5 }} growth={s2Crack} seed={11} width={3.4} />
            <Crack from={{ x: 770, y: 470 }} dir={{ x: 1, y: -0.45 }} growth={c01((s2 - 52) / 70)} seed={23} width={3} />
          </div>
          <Callout at={{ x: 350, y: 470 }} tx={210} ty={300} text="裂纹源  r = 0" progress={(s2 - 60) / 30} />
          <Callout at={{ x: 770, y: 470 }} tx={1300} ty={286} text="直角：应力找不到去处" progress={(s2 - 74) / 30} />
          <div style={{ position: "absolute", left: GRID.margin, bottom: 128 }}>
            <Reveal units={macro} dy={34} blur={10} gap="0.05em" ease={easeOut} style={{ ...type(72, 650), color: "#f2f6fb" }} />
          </div>
        </Stage>
      ) : null}

      {/* ══ S3 工程图解（蓝图）══ */}
      {frame >= SHOT.s3 - 6 && frame < SHOT.s4 - 6 ? (
        <Stage look={LF} keyLight={{ x: 0.5, y: 0.1 }} grain={0.03} vignette={0.08} intensity={0.6}>
          <AbsoluteFill style={{ background: alpha("#0b1119", 0.9), opacity: s3In }} />
          {/* 蓝图网格 */}
          <AbsoluteFill style={{ opacity: 0.35 * s3In }}>
            {Array.from({ length: 22 }).map((_, i) => (
              <div key={`h${i}`} style={{ position: "absolute", left: 0, top: i * 52, width: 1920, height: 1, background: alpha("#4a7fb5", 0.5) }} />
            ))}
            {Array.from({ length: 38 }).map((_, i) => (
              <div key={`v${i}`} style={{ position: "absolute", left: i * 52, top: 0, width: 1, height: 1080, background: alpha("#4a7fb5", 0.5) }} />
            ))}
          </AbsoluteFill>
          <div style={{ opacity: s3In }}>
            <Window cx={760} cy={560} w={420} h={300} radius={0} solid={false} gid="diag" />
            <FlowLines cx={760} cy={560} w={420} h={300} radius={0} stress={1} count={10} color="#8fb6d8" accent="#ffb066" />
            {[0, 1, 2, 3].map((i) => (
              <HotCorner key={i} x={760 + (i % 2 ? 210 : -210)} y={560 + (i < 2 ? -150 : 150)} stress={1} radius={0} r0={92} />
            ))}
            {/* 尺寸线与箭头 */}
            <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
              <path d="M550 420 L970 420" stroke={alpha("#cfdcea", 0.8)} strokeWidth={1.2} />
              <path d="M550 414 L550 426 M970 414 L970 426" stroke={alpha("#cfdcea", 0.8)} strokeWidth={1.2} />
              <text x={700} y={406} fill={alpha("#cfdcea", 0.85)} fontSize={22} fontFamily="Consolas, monospace">420</text>
              <path d="M1010 410 L1010 710" stroke={alpha("#cfdcea", 0.8)} strokeWidth={1.2} />
              <text x={1022} y={566} fill={alpha("#cfdcea", 0.85)} fontSize={22} fontFamily="Consolas, monospace">300</text>
              <circle cx={760} cy={560} r={7} fill="none" stroke="#ff9a3c" strokeWidth={1.6} />
            </svg>
            <Callout at={{ x: 550, y: 410 }} tx={260} ty={300} text="r = 0（直角）" progress={(s3 - 20) / 30} />
          </div>
          {/* Kt 公式 + 读数 */}
          <div style={{ position: "absolute", right: 150, top: 300, opacity: s3In }}>
            <Reveal units={plan} style={{ ...type(40, 650, { mono: true }), color: "#eaf2ff" }} />
            <div style={{ marginTop: 20, fontFamily: "Consolas, monospace", fontSize: 110, fontWeight: 700, color: "#ffb066" }}>{ktDiag.toFixed(2)}</div>
            <div style={{ ...type(24, 500), color: alpha("#cfdcea", 0.7) }}>应力集中系数（直角）</div>
          </div>
        </Stage>
      ) : null}

      {/* ══ S4 左右分屏对比 ══ */}
      {frame >= SHOT.s4 - 6 && frame < SHOT.s5 - 6 ? (
        <Stage look={L} keyLight={{ x: 0.5, y: 0.12 }} grain={0.05} vignette={0.14}>
          <div style={{ position: "absolute", inset: 0, transform: `translate(${shake.toFixed(2)}px, 0)` }}>
            {/* 中缝 */}
            <div style={{ position: "absolute", left: 958, top: 120, width: 2, height: 800, background: alpha("#e8f0fa", 0.25 * split) }} />
            {/* 左：方角 */}
            <div style={{ position: "absolute", left: 0, top: 0, width: 958, height: 1080, opacity: split, overflow: "hidden" }}>
              <Window cx={480} cy={520} w={300} h={220} radius={0} gid="cmpL" />
              <FlowLines cx={480} cy={520} w={300} h={220} radius={0} stress={1} count={9} color="#8fb6d8" accent="#ffb066" opacity={split} />
              {[0, 1, 2, 3].map((i) => (
                <HotCorner key={i} x={480 + (i % 2 ? 150 : -150)} y={520 + (i < 2 ? -110 : 110)} stress={1} radius={0} r0={70} />
              ))}
              {impact > 0 ? <Crack from={{ x: 330, y: 410 }} dir={{ x: -1, y: -0.5 }} growth={impact} seed={5} width={3.2} /> : null}
              {impact > 0.05 ? <Crack from={{ x: 630, y: 630 }} dir={{ x: 1, y: 0.5 }} growth={impact} seed={19} width={2.6} /> : null}
              <div style={{ position: "absolute", left: 150, top: 268, ...type(30, 700, { mono: true, caps: true }), color: "#ffb066" }}>SQUARE  r = 0</div>
            </div>
            {/* 右：圆角 */}
            <div style={{ position: "absolute", left: 962, top: 0, width: 958, height: 1080, opacity: split }}>
              <Window cx={478} cy={520} w={300} h={220} radius={96} gid="cmpR" />
              <FlowLines cx={478} cy={520} w={300} h={220} radius={96} stress={0.35} count={9} color="#7fd7e6" accent="#7fd7e6" opacity={split} />
              <div style={{ position: "absolute", left: 150, top: 268, ...type(30, 700, { mono: true, caps: true }), color: "#7fd7e6" }}>ROUND  r = 96</div>
            </div>
            <StressBars left={3 * impact} right={1 * (1 - 0.15 * impact)} progress={impact} />
            <AbsoluteFill style={{ background: "#ffd9a8", opacity: flash }} />
          </div>
          <div style={{ position: "absolute", left: GRID.margin, top: 150 }}>
            <Reveal units={compare} dy={36} blur={12} gap="0.05em" ease={easeOut} style={{ ...type(64, 650), color: "#f2f6fb" }} />
          </div>
        </Stage>
      ) : null}

      {/* ══ S5 剖视（尺寸 + 加强环）══ */}
      {frame >= SHOT.s5 - 6 && frame < SHOT.s6 - 4 ? (
        <Stage look={L} keyLight={{ x: 0.4, y: 0.16 }} grain={0.05} vignette={0.14}>
          <div style={{ position: "absolute", inset: 0, transform: `translateX(${(-scan).toFixed(1)}px)`, opacity: s5In }}>
            <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
              {/* 蒙皮（上下两块）+ 舷窗剖面（多层弧） */}
              <rect x={200} y={330} width={1520} height={70} fill={alpha("#8fa7c0", 0.22)} stroke={alpha("#cfdcea", 0.5)} strokeWidth={1.4} />
              <rect x={200} y={700} width={1520} height={70} fill={alpha("#8fa7c0", 0.22)} stroke={alpha("#cfdcea", 0.5)} strokeWidth={1.4} />
              {/* 窗洞（上下面板之间的开口，圆角） */}
              <path d={`M820 400 L1100 400 A30 30 0 0 1 1130 430 L1130 670 A30 30 0 0 1 1100 700 L820 700 A30 30 0 0 1 790 670 L790 430 A30 30 0 0 1 820 400 Z`} fill={alpha("#05080d", 0.9)} stroke={alpha("#cfdcea", 0.6)} strokeWidth={1.6} />
              {/* 玻璃 */}
              <rect x={846} y={430} width={228} height={240} rx={12} fill={alpha("#9fd0e8", 0.18)} stroke={alpha("#bfe6f5", 0.7)} strokeWidth={1.6} />
              {/* 加强环（两侧环） */}
              <circle cx={790} cy={550} r={26 * ring} fill="none" stroke="#7fd7e6" strokeWidth={7} opacity={ring} />
              <circle cx={1130} cy={550} r={26 * ring} fill="none" stroke="#7fd7e6" strokeWidth={7} opacity={ring} />
              {/* 铆钉阵列 */}
              {Array.from({ length: 18 }).map((_, i) => (
                <g key={i} opacity={0.5 * s5In}>
                  <circle cx={250 + i * 84} cy={366} r={5} fill="#cfdcea" />
                  <circle cx={250 + i * 84} cy={734} r={5} fill="#cfdcea" />
                </g>
              ))}
              {/* 尺寸线 */}
              <path d="M790 300 L1130 300" stroke={alpha("#cfdcea", 0.75)} strokeWidth={1.2} />
              <path d="M790 294 L790 306 M1130 294 L1130 306" stroke={alpha("#cfdcea", 0.75)} strokeWidth={1.2} />
              <text x={918} y={288} fill={alpha("#cfdcea", 0.85)} fontSize={22} fontFamily="Consolas, monospace">WINDOW 340</text>
              <text x={1180} y={556} fill={alpha("#7fd7e6", 0.9)} fontSize={22} fontFamily="Consolas, monospace">RING R 26</text>
              <text x={420} y={420} fill={alpha("#cfdcea", 0.7)} fontSize={22} fontFamily="Consolas, monospace">SKIN t = 1.0 mm</text>
              <text x={420} y={796} fill={alpha("#cfdcea", 0.7)} fontSize={22} fontFamily="Consolas, monospace">SECTION A–A</text>
            </svg>
          </div>
          <div style={{ position: "absolute", left: GRID.margin, bottom: 120 }}>
            <Reveal units={section} dy={34} blur={10} gap="0.05em" ease={easeOut} style={{ ...type(68, 650), color: "#f2f6fb" }} />
          </div>
        </Stage>
      ) : null}

      {/* ══ S6 案例蒙太奇（三连切）══ */}
      {frame >= SHOT.s6 && frame < SHOT.s7 ? (
        <Stage look={L} keyLight={{ x: 0.5, y: 0.14 }} grain={0.06} vignette={0.16}>
          <div style={{ position: "absolute", inset: 0, opacity: caseProgress }}>
            {caseIdx === 0 ? (
              <svg width={1920} height={1080} style={{ position: "absolute", inset: 0 }}>
                <rect x={700} y={420} width={520} height={260} rx={70} fill={alpha("#46d5e8", 0.1)} stroke={alpha("#e8f0fa", 0.7)} strokeWidth={2.4} />
                <rect x={760} y={470} width={400} height={160} rx={40} fill="none" stroke={alpha("#9fb4cc", 0.6)} strokeWidth={1.2} strokeDasharray="8 6" />
                <text x={700} y={740} fill={alpha("#cfdcea", 0.85)} fontSize={28} fontFamily="Consolas, monospace">ENGINE ACCESS DOOR — 圆角舱门</text>
              </svg>
            ) : caseIdx === 1 ? (
              <svg width={1920} height={1080} style={{ position: 'absolute', inset: 0 }}>
                <circle cx={960} cy={540} r={150} fill={alpha("#46d5e8", 0.08)} stroke={alpha("#e8f0fa", 0.7)} strokeWidth={2.4} />
                <circle cx={960} cy={540} r={104} fill="none" stroke={alpha("#9fb4cc", 0.6)} strokeWidth={1.2} strokeDasharray="8 6" />
                <text x={960} y={760} fill={alpha("#cfdcea", 0.85)} fontSize={28} fontFamily="Consolas, monospace" textAnchor="middle">INSPECTION PORT — 圆形检修口</text>
              </svg>
            ) : (
              <svg width={1920} height={1080} style={{ position: 'absolute', inset: 0 }}>
                <rect x={780} y={350} width={360} height={420} rx={54} fill={alpha("#46d5e8", 0.08)} stroke={alpha("#e8f0fa", 0.7)} strokeWidth={2.4} />
                <rect x={830} y={400} width={260} height={320} rx={36} fill="none" stroke={alpha("#9fb4cc", 0.6)} strokeWidth={1.2} strokeDasharray="8 6" />
                <text x={960} y={840} fill={alpha("#cfdcea", 0.85)} fontSize={28} fontFamily="Consolas, monospace" textAnchor="middle">CARGO DOOR — 货舱门</text>
              </svg>
            )}
          </div>
          <div style={{ position: "absolute", left: GRID.margin, top: 150 }}>
            <div style={{ ...type(30, 700, { mono: true, caps: true }), color: "#ffb066" }}>THE SAME RULE</div>
            <div style={{ ...type(56, 650), color: "#f2f6fb", marginTop: 12 }}>舱门、检修口、发动机盖 —— 全是圆角</div>
          </div>
        </Stage>
      ) : null}

      {/* ══ S7 结论 ══ */}
      {frame >= SHOT.s7 ? (
        <Stage look={L} keyLight={{ x: 0.42, y: 0.16 }} breathe={0.6} grain={0.05} vignette={0.16}>
          <AbsoluteFill style={{ opacity: interpolate(frame, [SHOT.s7, SHOT.s7 + 24], [0.35, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) }}>
            <Window cx={960} cy={560} w={520} h={380} radius={150} gid="outro" stress={0} />
            <FlowLines cx={960} cy={560} w={520} h={380} radius={150} stress={0.3} count={9} color="#7fd7e6" accent="#7fd7e6" />
          </AbsoluteFill>
          <div style={{ position: "absolute", left: GRID.margin, bottom: 210 }}>
            <Reveal units={outro} dy={44} blur={14} gap="0.06em" ease={easeOut} style={{ ...type(96, 650, { serif: true }), color: "#f2f6fb", textShadow: `0 2px 26px ${alpha("#05080d", 0.9)}` }} />
          </div>
          <div style={{ position: "absolute", left: GRID.margin, bottom: 120, ...type(22, 500, { mono: true }), color: alpha("#cfdcea", 0.55) }}>
            素材：video-shotcraft 音效库（Mixkit） · 旁白：edge-tts · 图表：本片自绘
          </div>
        </Stage>
      ) : null}

      {/* 旁白 + 音效 */}
      <Sequence from={VO.n1}><Audio src={staticFile("vo2/n1.mp3")} /></Sequence>
      <Sequence from={VO.n2}><Audio src={staticFile("vo2/n2.mp3")} /></Sequence>
      <Sequence from={VO.n3}><Audio src={staticFile("vo2/n3.mp3")} /></Sequence>
      <Sequence from={VO.n4}><Audio src={staticFile("vo2/n4.mp3")} /></Sequence>
      <Sequence from={VO.n5}><Audio src={staticFile("vo2/n5.mp3")} /></Sequence>
      <Sequence from={VO.n6}><Audio src={staticFile("vo2/n6.mp3")} /></Sequence>
      {SFX.map((sfx) => (
        <Sequence key={sfx.src + sfx.from} from={sfx.from}>
          <Audio src={staticFile(`sfx/${sfx.src}.mp3`)} volume={sfx.volume} />
        </Sequence>
      ))}
      <Audio src={staticFile("bgm/tech-house.mp3")} volume={0.14} />
    </AbsoluteFill>
  );
};

void FPS;
void easeOut;

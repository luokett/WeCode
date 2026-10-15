import React from "react";
import { AbsoluteFill } from "remotion";
import { COLORS, FONT, alpha, clamp, mix, mixColor, ramp } from "./theme";

/** 深墨蓝制图台 + 极淡网格 + 暗角。全片共用的舞台（准则 Q3：镜头要稳，不加手持抖动） */
export const Stage: React.FC<{ grid?: number; gridOffset?: number; tint?: string }> = ({
  grid = 0.5,
  gridOffset = 0,
  tint,
}) => (
  <AbsoluteFill style={{ background: `radial-gradient(120% 90% at 50% 42%, #0b1119 0%, ${COLORS.bg} 55%, ${COLORS.bgDeep} 100%)` }}>
    {grid > 0.01 && (
      <AbsoluteFill style={{ opacity: grid, transform: `translateY(${gridOffset}px)` }}>
        <svg width="1920" height="1080" style={{ position: "absolute" }}>
          <defs>
            <pattern id="gridP" width="48" height="48" patternUnits="userSpaceOnUse">
              <path d="M48 0H0V48" fill="none" stroke={COLORS.grid} strokeWidth="1" />
            </pattern>
            <pattern id="gridP2" width="240" height="240" patternUnits="userSpaceOnUse">
              <path d="M240 0H0V240" fill="none" stroke={COLORS.gridStrong} strokeWidth="1.2" />
            </pattern>
          </defs>
          <rect width="1920" height="1080" fill="url(#gridP)" />
          <rect width="1920" height="1080" fill="url(#gridP2)" />
        </svg>
      </AbsoluteFill>
    )}
    {tint && <AbsoluteFill style={{ background: tint, mixBlendMode: "screen" }} />}
    <AbsoluteFill
      style={{
        background: "radial-gradient(78% 68% at 50% 48%, rgba(0,0,0,0) 40%, rgba(2,4,8,0.72) 100%)",
        pointerEvents: "none",
      }}
    />
  </AbsoluteFill>
);

/** 字幕（准则 Q11：叙事字幕有效字高 ≥56px@1080p，这里给 62px 档） */
export const Caption: React.FC<{
  text: string;
  sub?: string;
  opacity?: number;
  y?: number;
  accent?: string;
  size?: number;
}> = ({ text, sub, opacity = 1, y = 906, accent = COLORS.amber, size = 62 }) => (
  <div
    style={{
      position: "absolute",
      left: 0,
      right: 0,
      top: y,
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      gap: 14,
      opacity: clamp(opacity),
      transform: `translateY(${(1 - clamp(opacity)) * 18}px)`,
    }}
  >
    <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
      <div style={{ width: 44, height: 3, background: accent, borderRadius: 2, opacity: 0.85 }} />
      <div
        style={{
          fontFamily: FONT.sans,
          fontSize: size,
          fontWeight: 600,
          color: COLORS.ink,
          letterSpacing: "0.01em",
          textShadow: "0 2px 22px rgba(0,0,0,0.85)",
        }}
      >
        {text}
      </div>
      <div style={{ width: 44, height: 3, background: accent, borderRadius: 2, opacity: 0.85 }} />
    </div>
    {sub && (
      <div
        style={{
          fontFamily: FONT.sans,
          fontSize: 34,
          color: COLORS.muted,
          letterSpacing: "0.06em",
          textShadow: "0 2px 18px rgba(0,0,0,0.8)",
        }}
      >
        {sub}
      </div>
    )}
  </div>
);

/** 场景眉题（左上角小节标签） */
export const SceneTag: React.FC<{ index: string; title: string; opacity?: number; color?: string }> = ({
  index,
  title,
  opacity = 1,
  color = COLORS.amber,
}) => (
  <div
    style={{
      position: "absolute",
      left: 96,
      top: 78,
      display: "flex",
      alignItems: "center",
      gap: 16,
      opacity: clamp(opacity),
    }}
  >
    <div
      style={{
        fontFamily: FONT.mono,
        fontSize: 26,
        color: COLORS.bg,
        background: color,
        padding: "3px 11px",
        borderRadius: 5,
        fontWeight: 700,
      }}
    >
      {index}
    </div>
    <div style={{ fontFamily: FONT.sans, fontSize: 30, color: COLORS.inkDim, letterSpacing: "0.14em" }}>{title}</div>
  </div>
);

/** 数学式：Cambria 衬线 + 上下限用绝对定位排，避免 unicode 上下标的糊字 */
export const Formula: React.FC<{
  children: React.ReactNode;
  size?: number;
  opacity?: number;
  color?: string;
  y?: number;
}> = ({ children, size = 74, opacity = 1, color = COLORS.ink, y = 0 }) => (
  <div
    style={{
      fontFamily: FONT.math,
      fontSize: size,
      color,
      opacity: clamp(opacity),
      transform: `translateY(${y}px)`,
      letterSpacing: "0.01em",
      whiteSpace: "nowrap",
      textShadow: "0 3px 26px rgba(0,0,0,0.8)",
    }}
  >
    {children}
  </div>
);

/** 积分号带上下限：用纵向 flex 排，上下限不会和积分号笔画打架 */
export const Int: React.FC<{ lo: string; hi: string; size?: number; color?: string }> = ({
  lo,
  hi,
  size = 74,
  color = "inherit",
}) => (
  <span
    style={{
      display: "inline-flex",
      flexDirection: "column",
      alignItems: "center",
      verticalAlign: "middle",
      margin: `0 ${(size * 0.07).toFixed(1)}px`,
      color,
    }}
  >
    <span style={{ fontSize: size * 0.3, lineHeight: 1.15 }}>{hi}</span>
    <span style={{ fontSize: size * 1.3, lineHeight: 0.86 }}>∫</span>
    <span style={{ fontSize: size * 0.3, lineHeight: 1.15, alignSelf: "flex-start", marginLeft: size * 0.05 }}>
      {lo}
    </span>
  </span>
);

/** 大号读数（数字滚动） */
export const Readout: React.FC<{
  value: string;
  size?: number;
  color?: string;
  opacity?: number;
  label?: string;
  labelColor?: string;
}> = ({ value, size = 210, color = COLORS.amber, opacity = 1, label, labelColor = COLORS.muted }) => (
  <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, opacity: clamp(opacity) }}>
    <div
      style={{
        fontFamily: FONT.math,
        fontSize: size,
        lineHeight: 1,
        color,
        fontVariantNumeric: "tabular-nums",
        textShadow: `0 0 60px ${alpha(color, 0.35)}, 0 4px 30px rgba(0,0,0,0.8)`,
      }}
    >
      {value}
    </div>
    {label && (
      <div style={{ fontFamily: FONT.sans, fontSize: 34, color: labelColor, letterSpacing: "0.1em" }}>{label}</div>
    )}
  </div>
);

/** 结论印章：一个词砸下来（"有限" / "无限"） */
export const Stamp: React.FC<{
  text: string;
  progress: number;
  color: string;
  glow?: number;
  size?: number;
}> = ({ text, progress, color, glow = 0, size = 46 }) => {
  const p = clamp(progress);
  const s = mix(1.7, 1, p);
  const rot = mix(-5.5, -2.5, p);
  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "10px 30px",
        border: `3px solid ${color}`,
        borderRadius: 8,
        transform: `scale(${s}) rotate(${rot}deg)`,
        opacity: p,
        boxShadow: `0 0 ${28 * glow}px ${alpha(color, 0.55 * glow)}, inset 0 0 ${20 * glow}px ${alpha(color, 0.25 * glow)}`,
      }}
    >
      <span
        style={{
          fontFamily: FONT.sans,
          fontSize: size,
          fontWeight: 800,
          letterSpacing: "0.32em",
          color,
          textIndent: "0.32em",
        }}
      >
        {text}
      </span>
    </div>
  );
};

/** 发丝分隔线 */
export const HairLine: React.FC<{ w: number; color?: string; opacity?: number; vertical?: boolean }> = ({
  w,
  color = COLORS.mutedDeep,
  opacity = 1,
  vertical = false,
}) => (
  <div
    style={{
      width: vertical ? 1 : w,
      height: vertical ? w : 1,
      background: `linear-gradient(${vertical ? "180deg" : "90deg"}, ${alpha(color, 0)} 0%, ${alpha(
        color,
        1
      )} 50%, ${alpha(color, 0)} 100%)`,
      opacity,
    }}
  />
);

/** 冲白曝光闪（crash-zoom 到位帧） */
export const ExposureFlash: React.FC<{ progress: number; color?: string; max?: number }> = ({
  progress,
  color = "#ffd9a8",
  max = 0.5,
}) => {
  const p = clamp(progress);
  if (p <= 0 || p >= 1) return null;
  return (
    <AbsoluteFill
      style={{ background: color, opacity: max * Math.pow(1 - p, 2.4), mixBlendMode: "screen", pointerEvents: "none" }}
    />
  );
};

/** 暗场压边：目标外压暗，把视线锁在主角上 */
export const SpotDarken: React.FC<{ cx: number; cy: number; r: number; amount: number }> = ({
  cx,
  cy,
  r,
  amount,
}) => (
  <AbsoluteFill
    style={{
      background: `radial-gradient(circle ${r}px at ${cx}px ${cy}px, rgba(0,0,0,0) 0%, rgba(2,4,8,${
        0.9 * clamp(amount)
      }) 100%)`,
      pointerEvents: "none",
    }}
  />
);

/** 文字底衬：压过浅色/高亮背景时保证对比度（Q11 要求配 scrim） */
export const Scrim: React.FC<{ cx: number; cy: number; rx: number; ry: number; opacity?: number }> = ({
  cx,
  cy,
  rx,
  ry,
  opacity = 1,
}) => (
  <div
    style={{
      position: "absolute",
      inset: 0,
      background: `radial-gradient(ellipse ${rx}px ${ry}px at ${cx}px ${cy}px, rgba(4,6,10,${
        0.92 * opacity
      }) 0%, rgba(4,6,10,${0.7 * opacity}) 48%, rgba(4,6,10,0) 78%)`,
      pointerEvents: "none",
    }}
  />
);

export const num = (v: number, digits = 4) => v.toFixed(digits);

/** 缓动揭示：y 位移 + 模糊 + 透明度三通道同曲线（blur-slide 卡的语法） */
export const revealStyle = (p: number, dy = 26, blur = 14): React.CSSProperties => {
  const t = clamp(p);
  return {
    opacity: t,
    transform: `translateY(${(1 - t) * dy}px)`,
    filter: t >= 0.999 ? undefined : `blur(${(1 - t) * blur}px)`,
  };
};

export { ramp, mix, mixColor, clamp };

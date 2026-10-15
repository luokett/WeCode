/**
 * 调色派生器：从**题材的种子色**派生出整套色板，而不是从 8 套预设里挑一个。
 *
 * 为什么这么做：预设色板（`demos/_fixtures/Look.tsx` 里的 8 套）用两次以上就会"撞脸"。
 * 方法论 §3 要求"配色从题材/素材派生"：拿到题材的主色（截图主色、实拍图、品牌色、
 * 甚至一个意象的色相），由它推出背景/主体/两个强调色，并保证对比度可用。
 *
 * 两个强调色默认承载叙事对立（方法论 §3.2）：accent 用种子色本身，
 * accentAlt 取其补色附近（默认 +156°，可调），于是"有限 vs 无限""旧 vs 新"这类
 * 对照关系天然有颜色承载。
 */

export type Mood = "dark" | "light" | "paper" | "neon";

export type Palette = {
  bg: string;
  bgDeep: string;
  grid: string;
  ink: string;
  ink2: string;
  ink3: string;
  accent: string;
  accentBright: string;
  accentDeep: string;
  accentAlt: string;
  accentAltDeep: string;
};

type Hsl = { h: number; s: number; l: number };

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

function hslToHex({ h, s, l }: Hsl): string {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const color = l - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)));
    return Math.round(255 * clamp(color)).toString(16).padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

function hexToHsl(hex: string): Hsl {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h =
    max === r ? ((g - b) / d + (g < b ? 6 : 0)) * 60 : max === g ? ((b - r) / d + 2) * 60 : ((r - g) / d + 4) * 60;
  return { h, s, l };
}

/** 相对亮度（WCAG 用的那个），用于对比度检查。 */
function luminance(hex: string): number {
  const clean = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(clean.slice(i, i + 2), 16) / 255);
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(a: string, b: string): number {
  const [la, lb] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (la + 0.05) / (lb + 0.05);
}

export type DeriveOptions = {
  /** 种子：`#rrggbb` 或色相角（0–360） */
  seed: string | number;
  /** dark（默认）/ light / paper / neon 决定背景走向 */
  mood?: Mood;
  /** 强调色对：第二个强调色的色相偏移（默认 +156°，靠近补色） */
  accentAltShift?: number;
  /** 背景饱和度上限（防"脏底"） */
  bgSaturation?: number;
};

export function derivePalette(options: DeriveOptions): Palette {
  const { seed, mood = "dark", accentAltShift = 156, bgSaturation } = options;
  const base: Hsl = typeof seed === "number" ? { h: seed, s: 0.72, l: 0.6 } : hexToHsl(seed);
  const h = base.h;
  const bgS = bgSaturation ?? (mood === "neon" ? 0.35 : mood === "paper" ? 0.22 : 0.18);
  const accent: Hsl = { h, s: clamp(base.s * 1.05, 0.35, 0.95), l: mood === "paper" || mood === "light" ? 0.44 : 0.62 };
  const alt: Hsl = { h: (h + accentAltShift) % 360, s: accent.s, l: accent.l };

  const bg: Hsl =
    mood === "paper"
      ? { h, s: bgS * 0.5, l: 0.94 }
      : mood === "light"
        ? { h, s: bgS * 0.5, l: 0.97 }
        : mood === "neon"
          ? { h, s: bgS, l: 0.05 }
          : { h, s: bgS, l: 0.055 };
  const bgDeep: Hsl = { ...bg, l: mood === "paper" ? 0.9 : Math.max(0.02, bg.l - 0.025) };
  const ink: Hsl =
    mood === "paper" || mood === "light"
      ? { h, s: 0.14, l: 0.13 }
      : { h, s: 0.12, l: 0.95 };

  return {
    bg: hslToHex(bg),
    bgDeep: hslToHex(bgDeep),
    grid: hslToHex({ h, s: bgS * 0.9, l: bg.l + (mood === "paper" || mood === "light" ? -0.06 : 0.05) }),
    ink: hslToHex(ink),
    ink2: hslToHex({ ...ink, l: ink.l + (ink.l < 0.5 ? 0.18 : -0.18) }),
    ink3: hslToHex({ ...ink, l: ink.l + (ink.l < 0.5 ? 0.32 : -0.32), s: 0.08 }),
    accent: hslToHex(accent),
    accentBright: hslToHex({ ...accent, l: clamp(accent.l + 0.18, 0, 0.96) }),
    accentDeep: hslToHex({ ...accent, l: clamp(accent.l - 0.24, 0.05, 1) }),
    accentAlt: hslToHex(alt),
    accentAltDeep: hslToHex({ ...alt, l: clamp(alt.l - 0.24, 0.05, 1) }),
  };
}

/** 派生色板的对比度自检：正文/背景 ≥ 7 最好，≥ 4.5 可用。 */
export function checkPalette(palette: Palette): { ok: boolean; inkOnBg: number; accentOnBg: number } {
  const inkOnBg = contrastRatio(palette.ink, palette.bg);
  const accentOnBg = contrastRatio(palette.accent, palette.bg);
  return { ok: inkOnBg >= 4.5 && accentOnBg >= 3, inkOnBg, accentOnBg };
}

/** 字号层级：按画布高度取基准（1080p 基准 40px 正文字号）。 */
export function typeScale(canvasHeight = 1080) {
  const unit = canvasHeight / 27; // ≈40 @1080
  return {
    mega: Math.round(unit * 6.5),
    display: Math.round(unit * 4.5),
    h1: Math.round(unit * 3),
    h2: Math.round(unit * 2.1),
    h3: Math.round(unit * 1.5),
    body: Math.round(unit),
    small: Math.round(unit * 0.8),
    label: Math.round(unit * 0.55),
  };
}

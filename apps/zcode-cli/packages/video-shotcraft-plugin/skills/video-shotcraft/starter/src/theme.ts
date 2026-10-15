// 视觉设计 spec（skill 准则 2：视觉语言从题材生长，不另造一套皮）
// 题材 = 数学/几何证明。舞台取"深墨蓝制图台"：近黑底 + 极淡网格 + 粉笔白，
// 两个强调色承担叙事对立——琥珀=有限/体积，青=无限/表面积。

export const COLORS = {
  bg: "#070a10",
  bgDeep: "#04060a",
  grid: "#131f2e",
  gridStrong: "#1b2b3d",
  ink: "#f4f1e8",
  inkDim: "#c9c6bd",
  muted: "#8494a8",
  mutedDeep: "#4c5a6b",
  amber: "#e9a83c",
  amberBright: "#ffcf7a",
  amberDeep: "#8a5312",
  cyan: "#46d5e8",
  cyanBright: "#a8f0fa",
  cyanDeep: "#12606e",
  steel: "#5b74a9",
  steelHi: "#9fb8cf",
  steelLo: "#232f3d",
} as const;

export const FONT = {
  // 数学符号/拉丁文用衬线（Cambria 有完整 ∫ ∞ √ π 字形），中文用雅黑
  math: 'Cambria, Georgia, "Times New Roman", serif',
  sans: '"Microsoft YaHei", "Segoe UI", Arial, sans-serif',
  mono: 'Consolas, "Courier New", monospace',
} as const;

export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const mixColor = (a: string, b: string, t: number) => {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  const c = pa.map((v, i) => Math.round(mix(v, pb[i], clamp(t))));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
};
export const alpha = (hex: string, a: number) => {
  const p = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${p[0]},${p[1]},${p[2]},${clamp(a)})`;
};

// 缓动词汇表。全片禁止线性匀速（准则 R2）。
export const EASE = {
  linear: (t: number) => t,
  smooth: (t: number) => t * t * (3 - 2 * t),
  inPow: (n: number) => (t: number) => Math.pow(t, n),
  outPow: (n: number) => (t: number) => 1 - Math.pow(1 - t, n),
  // 急推专用：强 ease-in，速度峰值落在到位帧（crash-zoom-punch 卡）
  exit: (t: number) => t * t * t * t,
  swift: (t: number) => 1 - Math.pow(1 - t, 3),
  outQuint: (t: number) => 1 - Math.pow(1 - t, 5),
  outExpo: (t: number) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  outBack: (s = 1.7) => (t: number) => 1 + (s + 1) * Math.pow(t - 1, 3) + s * Math.pow(t - 1, 2),
  // 阻尼余弦：落位后一次可见回弹（crash-zoom 回弹款）
  dampedCos: (decay = 2.2, period = 5.2) => (t: number) => Math.exp(-t / decay) * Math.cos((Math.PI * t) / period),
} as const;

/** ramp(f, start, dur, ease) → 0..1，与镜头卡参考实现同签名 */
export const ramp = (f: number, start: number, dur: number, ease: (t: number) => number = EASE.smooth) =>
  dur <= 0 ? (f >= start ? 1 : 0) : ease(clamp((f - start) / dur));

/** 错峰：第 i 个元素相对基准延后 stagger 帧 */
export const stagger = (f: number, start: number, dur: number, i: number, gap: number, ease?: (t: number) => number) =>
  ramp(f, start + i * gap, dur, ease);

export const lerpLog = (a: number, b: number, t: number) => Math.exp(mix(Math.log(a), Math.log(b), t));

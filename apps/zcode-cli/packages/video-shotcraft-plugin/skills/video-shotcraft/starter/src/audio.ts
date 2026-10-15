// 声音设计（准则 S1–S5）
//
// 钉帧语义：每条钉的是"这一击的**峰值**应该落在哪一帧"，而不是文件起始帧。
// 起始帧由 S5 的统一公式反推：
//     from = 目标峰值帧 − 音源峰值滞后 − 输出音轨偏移
// 两个量都是实测值（见下），不逐条手改帧号。
//
// 实测记录（30fps / 48kHz / h264+aac / Remotion 4.0.484，2026-10-15）：
//   输出音轨偏移 = +1.28 帧（2048 samples @48kHz，AAC encoder priming 指纹），
//   四支不同音效（impact-cine-big / impact-zoom-quick / bass-hit-short / whoosh-big）
//   独立测得 +1.28 / +1.29 / +1.28 / +1.29，一致 → 判定为管线常数。
//   音源峰值滞后逐文件实测（帧）：见 PEAK_LAG。
//
// 素材全部取自 video-shotcraft 的音频库（Mixkit license），
// 词汇表按"片种"选：whoosh(运镜)/impact(落地)/riser(铺垫)/sparkle(光效)/foley(拟音)。

/** 输出音轨相对时间线的固定滞后（实测，帧） */
export const OUTPUT_OFFSET = 1.28;

/** 各音源"文件头 → 峰值"的滞后（实测，帧） */
export const PEAK_LAG: Record<string, number> = {
  "chalk-line": 0.8,
  "marker-pen-line": 4.1,
  "typewriter-hit-soft": 4.2,
  "typewriter-hit-single": 5.1,
  "whoosh-fast": 21.4,
  "whoosh-big": 21.4,
  "air-zoom-vacuum": 13.0,
  "bass-hit-short": 2.6,
  "sparkle": 44.3,
  "sparkle-poof-hit": 1.4,
  "shimmer-sparkle-sweep": 29.4,
  "data-compute": 20.5,
  "water-splash": 11.4,
  // 自带 65 帧渐强的电影冲击：引子本身就是"蓄力"，砸点在第 65 帧
  "impact-cine-big": 65.2,
};

export type Cue = {
  /** 目标峰值帧（全片绝对帧号） */
  peak: number;
  src: string;
  volume: number;
  /** 长样本必须显式截断（S4），单位帧 */
  dur?: number;
  note: string;
};

const S1 = 0;
const S2 = 140;
const S3 = 330;
const S4 = 545;
const S5 = 755;

const cues: Cue[] = [
  // ── S1 开场：粉笔描线 → 标题逐字压印 ────────────────────────────
  { peak: S1 + 12, src: "chalk-line", volume: 0.32, dur: 28, note: "坐标轴画出（粉笔拟音）" },
  { peak: S1 + 50, src: "marker-pen-line", volume: 0.3, dur: 56, note: "y=1/x 曲线描画" },
  // 标题六字压印：双样本交替 + 音量阶梯递减，防机枪感（S2）
  { peak: S1 + 79, src: "typewriter-hit-soft", volume: 0.36, dur: 10, note: "标题字 1" },
  { peak: S1 + 83, src: "typewriter-hit-single", volume: 0.32, dur: 10, note: "标题字 2" },
  { peak: S1 + 87, src: "typewriter-hit-soft", volume: 0.29, dur: 10, note: "标题字 3" },
  { peak: S1 + 91, src: "typewriter-hit-single", volume: 0.26, dur: 10, note: "标题字 4" },
  { peak: S1 + 95, src: "typewriter-hit-soft", volume: 0.23, dur: 10, note: "标题字 5" },
  { peak: S1 + 99, src: "typewriter-hit-single", volume: 0.2, dur: 10, note: "标题字 6" },
  { peak: S1 + 110, src: "marker-pen-line", volume: 0.3, dur: 20, note: "标题马克笔下划线" },
  { peak: S1 + 114, src: "typewriter-hit-soft", volume: 0.26, dur: 12, note: "副标打字" },

  // ── S2 旋转成曲面 ──────────────────────────────────────────────
  { peak: S2 + 6, src: "whoosh-fast", volume: 0.24, dur: 26, note: "旋转轴显影" },
  { peak: S2 + 40, src: "whoosh-big", volume: 0.3, dur: 70, note: "曲线开始绕轴旋转（扫掠主声）" },
  { peak: S2 + 142, src: "sparkle", volume: 1.0, dur: 40, note: "截面环显影（素材峰值 −6.7dB，给增益补偿）" },
  { peak: S2 + 156, src: "shimmer-sparkle-sweep", volume: 0.2, dur: 40, note: "尾端伸向无穷的光" },

  // ── S3 体积：读数滚动 + 灌液 ───────────────────────────────────
  { peak: S3 + 18, src: "typewriter-hit-soft", volume: 0.26, dur: 12, note: "积分式第一行" },
  { peak: S3 + 60, src: "typewriter-hit-soft", volume: 0.24, dur: 12, note: "第二行求原函数" },
  { peak: S3 + 102, src: "typewriter-hit-single", volume: 0.26, dur: 12, note: "落成 = π" },
  { peak: S3 + 140, src: "data-compute", volume: 0.34, dur: 90, note: "读数 0 → π 滚动" },
  { peak: S3 + 156, src: "water-splash", volume: 0.26, dur: 90, note: "油漆灌入号角（拟音，S4）" },
  { peak: S3 + 182, src: "bass-hit-short", volume: 0.3, dur: 22, note: "「有限」印章落定" },

  // ── S4 表面积：文件自带渐强的电影冲击，砸点钉在撞停帧 ───────────
  { peak: S4 + 18, src: "typewriter-hit-soft", volume: 0.26, dur: 12, note: "表面积积分式" },
  { peak: S4 + 56, src: "typewriter-hit-soft", volume: 0.24, dur: 12, note: "放大不等式" },
  { peak: S4 + 92, src: "typewriter-hit-soft", volume: 0.24, dur: 12, note: "与调和级数同阶" },
  { peak: S4 + 105, src: "shimmer-sparkle-sweep", volume: 0.18, dur: 80, note: "青光滑过曲面（面积微元累积）" },
  // 这一条同时承担 riser：文件 0–65 帧是渐强，正好铺满推导段
  { peak: S4 + 142, src: "impact-cine-big", volume: 0.55, dur: 115, note: "∞ 砸入撞停（全片最强 hit）" },
  { peak: S4 + 169, src: "sparkle-poof-hit", volume: 0.3, dur: 22, note: "「无限」印章落定" },

  // ── S5 急推 + 悖论收尾 ─────────────────────────────────────────
  { peak: S5 + 13, src: "whoosh-big", volume: 0.2, dur: 34, note: "大全景建立（承接 S4 的转场）" },
  { peak: S5 + 36, src: "air-zoom-vacuum", volume: 0.42, dur: 16, note: "6f 急推（峰值钉在到位帧）" },
  { peak: S5 + 36, src: "bass-hit-short", volume: 0.34, dur: 22, note: "撞停的重量层" },
  { peak: S5 + 56, src: "typewriter-hit-soft", volume: 0.26, dur: 12, note: "悖论第一句" },
  { peak: S5 + 82, src: "typewriter-hit-soft", volume: 0.24, dur: 12, note: "悖论第二句" },
  { peak: S5 + 100, src: "marker-pen-line", volume: 0.3, dur: 20, note: "「漆不满」下划线" },
  { peak: S5 + 135, src: "shimmer-sparkle-sweep", volume: 0.2, dur: 34, note: "文案砂化散开" },
  { peak: S5 + 158, src: "sparkle", volume: 1.1, dur: 40, note: "收尾字标凝聚" },
];

export type Sfx = { from: number; src: string; volume: number; dur: number; note: string };

/** 渲染层统一换算：from = 目标峰值帧 − 峰值滞后 − 输出偏移（S5） */
export const SFX: Sfx[] = cues.map((c) => ({
  from: Math.max(0, Math.round(c.peak - (PEAK_LAG[c.src] ?? 0) - OUTPUT_OFFSET)),
  src: c.src,
  volume: c.volume,
  dur: c.dur ?? 90,
  note: c.note,
}));

/**
 * 节奏引擎：把「能量图」变成可校验的切点/时长/音效对位。
 *
 * 为什么需要：节奏是最容易"看起来还行但其实很业余"的地方——峰值放错位置（放在结尾）、
 * 段与段之间没有留呼吸、音效钉在文件头而不是峰值上。这些都能用规则算出来，不该靠手感。
 *
 * 实测常数（来自已验收成片，30fps / 48kHz / h264+aac / Remotion 4.0.484）：
 *   - 输出音轨固定偏移 OUTPUT_OFFSET = +1.28 帧（2048 samples @48kHz，AAC encoder priming 指纹）
 *   - 音源"文件头 → 峰值"的滞后逐文件实测，见 PEAK_LAG
 * 起始帧公式：from = 目标峰值帧 − PEAK_LAG − OUTPUT_OFFSET（**按峰值钉帧，不要按文件头对齐**）
 */

export const OUTPUT_OFFSET = 1.28;

/** 常用音效的峰值滞后（帧，实测）。加新音效时先实测再补表。 */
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
  // 自带 65 帧渐强的电影冲击：引子本身就是"蓄力"，砸点在 65 帧处
  "impact-cine-big": 65.2,
};

export type EnergyLevel = "低" | "中" | "中高" | "高";

export type Segment = {
  id: string;
  /** 这段让观众知道了什么（一句话；写不出来就是废段） */
  intent: string;
  energy: EnergyLevel;
  start: number;
  durationInFrames: number;
  /** 关键信息落定的帧（绝对帧号）——这些点之后必须有 hold */
  beats?: number[];
};

export type RhythmIssue = { level: "error" | "warn"; segmentId: string; message: string };

/** 校验能量图：峰值位置、冲击数量、呼吸留白、废段。 */
export function validateEnergyPlan(segments: Segment[], options: { minHoldFrames?: number; fps?: number } = {}): RhythmIssue[] {
  const { minHoldFrames = 30, fps = 30 } = options;
  const issues: RhythmIssue[] = [];
  const total = segments.reduce((a, s) => a + s.durationInFrames, 0);
  const peaks = segments.filter((s) => s.energy === "高");

  if (peaks.length > 3) {
    issues.push({ level: "warn", segmentId: peaks.map((p) => p.id).join("/"), message: `全片"高"能段 ${peaks.length} 处（准则建议 ≤3）：冲击用多了就没有冲击` });
  }
  for (const segment of segments) {
    if (!segment.intent.trim()) {
      issues.push({ level: "error", segmentId: segment.id, message: "缺 intent（说不出这段让观众知道了什么）" });
    }
    const end = segment.start + segment.durationInFrames;
    if (segment.energy === "高" && end >= total - minHoldFrames) {
      issues.push({ level: "error", segmentId: segment.id, message: `峰值贴到片尾（准则 Q8：收尾要静，峰值放在"揭示"那一帧）` });
    }
    for (const beat of segment.beats ?? []) {
      const holdFrames = end - beat;
      if (holdFrames < minHoldFrames) {
        issues.push({ level: "warn", segmentId: segment.id, message: `关键帧 ${beat} 之后只剩 ${holdFrames}f（建议 ≥${minHoldFrames}f 呼吸）` });
      }
    }
    if (segment.durationInFrames < Math.round(0.6 * fps)) {
      issues.push({ level: "warn", segmentId: segment.id, message: `段长 ${segment.durationInFrames}f 过短（<0.6s），观众来不及读` });
    }
  }
  return issues;
}

export type SfxCue = {
  /** 目标峰值帧（全片绝对帧号）——这条音效"最响的那一下"要落在哪 */
  peak: number;
  src: string;
  volume: number;
  /** 长样本显式截断（帧）；不写则用样本自身长度 */
  dur?: number;
  note?: string;
};

export type PinnedSfx = { from: number; src: string; volume: number; dur?: number; note?: string };

/** 按峰值钉帧：from = 峰值帧 − 音源峰值滞后 − 输出音轨偏移。 */
export function pinSfx(cues: SfxCue[], options: { peakLag?: Record<string, number>; outputOffset?: number } = {}): PinnedSfx[] {
  const lag = options.peakLag ?? PEAK_LAG;
  const offset = options.outputOffset ?? OUTPUT_OFFSET;
  return cues.map((cue) => {
    if (!Number.isFinite(cue.peak)) {
      // 常见来源：用拍点数组时下标越界（beats[i] === undefined）——这类错要当场报出来，
      // 否则会以"Sequence from=NaN"的形式在渲染阶段炸，排查成本高得多。
      throw new Error(`pinSfx: cue "${cue.src}" 的 peak 不是有效数字（${cue.peak}）；检查拍点下标是否越界`);
    }
    const from = Math.max(0, Math.round(cue.peak - (lag[cue.src] ?? 0) - offset));
    if (!Number.isFinite(from)) {
      throw new Error(`pinSfx: cue "${cue.src}" 算出的起始帧无效（peak=${cue.peak}, lag=${lag[cue.src] ?? 0}）`);
    }
    return { from, src: cue.src, volume: cue.volume, ...(cue.dur === undefined ? {} : { dur: cue.dur }), ...(cue.note ? { note: cue.note } : {}) };
  });
}

/** 按拍点铺切点：把"每拍一刀"落成实际帧号（bpm 制）。 */
export function beatGrid(from: number, to: number, bpm: number, fps = 30): number[] {
  const framesPerBeat = (60 / bpm) * fps;
  const out: number[] = [];
  for (let f = from; f <= to; f += framesPerBeat) out.push(Math.round(f));
  return out;
}

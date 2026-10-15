/**
 * 范例片：深夜末班车（12s / 360f @30fps）
 *
 * 这支片是"用引擎现场写"的示范，不是拼装预制件：
 *   - 色板：由题材种子色 #0f8a8a（地铁线路青绿）**派生**（mood: neon），不是从 8 套预设里挑
 *   - 排版：engine/type 的 Reveal（中文字）、主角词最后落定
 *   - 节奏：engine/rhythm 的 beatGrid（bpm 92）决定硬切点；pinSfx 按峰值钉音效
 *   - 镜头语言：只用一个极缓推近（1→1.05）+ 硬切 + 一条扫过的顶灯带
 *     —— 刻意与"纸墨产品片"（纸底、刊头、逐词浮出的长镜头）完全不同
 *
 * 对应 METHODOLOGY 的走法：
 *   §1 一句话"末班车装下的不是人，是灯与影子" / 反直觉点"白天装三千人，此刻只装一盏灯" / 片尾动作"记住夜班也会到站"
 *   §2 能量图：低（推近+标题）→ 中（三句硬切，节拍推进）→ 低（收尾 hold）
 *   §3 物料=夜/霓虹/车厢顶灯；对照=拥挤 vs 空荡；两强调色=线路青绿（现实）vs 暖橙（温度）
 *   §4 选词：jump-cut 类（节奏打断）+ 逐字入场标题；抄参数（硬切在拍点上、hold ≥ 45f）
 *   §5 实现：engine/palette + engine/type + engine/rhythm
 */
import React from "react";
import { AbsoluteFill, Audio, Sequence, staticFile, useCurrentFrame } from "remotion";
import { rand } from "../../../demos/_fixtures/Motion";
import { EASE } from "../../../demos/_fixtures/Polish";
import { derivePalette, checkPalette, typeScale } from "../../engine/palette";
import { beatGrid, pinSfx } from "../../engine/rhythm";
import { GRID, Reveal, planReveal } from "../../engine/type";

export const NIGHT_SUBWAY_DURATION = 360; // 12s @30fps
const FPS = 30;
const BPM = 92;

// §3 视觉语言：从一个种子色派生整套色板（不是挑预设）
const P = derivePalette({ seed: "#0f8a8a", mood: "neon" });
const T = typeScale(1080);
const CONTRAST = checkPalette(P); // 自检：不合格就该换种子色

const ease = EASE.snappy;

/** 顶灯带：一条细横光带，缓慢呼吸 + 收尾扫过。 */
const CeilingStrip: React.FC<{ y: number; width: number; phase: number; sweep?: number }> = ({ y, width, phase, sweep = 0 }) => (
  <div
    style={{
      position: "absolute",
      left: 0,
      top: y,
      width: 1920,
      height: width,
      background: `linear-gradient(90deg, ${P.accentDeep} 0%, ${P.accentBright} 50%, ${P.accentDeep} 100%)`,
      opacity: 0.12 + 0.1 * phase,
      transform: `translateX(${(-160 + 320 * sweep).toFixed(1)}px)`,
      filter: `blur(${(2 + 6 * (1 - phase)).toFixed(2)}px)`,
    }}
  />
);

/** 尘埃：确定性随机的小光点（不随时间乱跳，只缓慢漂移）。 */
const Dust: React.FC<{ count: number; drift: number }> = ({ count, drift }) => (
  <>
    {Array.from({ length: count }).map((_, i) => {
      const rx = rand(i * 3 + 1);
      const ry = rand(i * 7 + 2);
      const rs = rand(i * 11 + 3);
      const x = 1920 * rx + drift * (0.6 + rs);
      const y = 1080 * ry - drift * (0.3 + rs * 0.5);
      return (
        <div
          key={i}
          style={{
            position: "absolute",
            left: x,
            top: y,
            width: 2 + rs * 4,
            height: 2 + rs * 4,
            borderRadius: 99,
            background: i % 5 === 0 ? P.accentAlt : P.ink,
            opacity: 0.05 + rs * 0.12,
          }}
        />
      );
    })}
  </>
);

type Card = { from: number; to: number; text: string; emphasis?: string; accent?: string };

export const NightSubway: React.FC = () => {
  const frame = useCurrentFrame();
  const push = 1 + 0.05 * EASE.smooth(Math.min(1, frame / (NIGHT_SUBWAY_DURATION - 1)));
  const breathe = 0.5 - 0.5 * Math.cos((frame / (2.6 * FPS)) * Math.PI * 2);

  // §2 能量图 → 拍点决定硬切（engine/rhythm）
  const beats = beatGrid(0, NIGHT_SUBWAY_DURATION, BPM, FPS);
  const act2Start = beats[6]; // 第 6 拍进入正文段
  const cards: Card[] = [
    { from: act2Start, to: act2Start + Math.round(2.2 * FPS), text: "白天它装下三千人" },
    { from: act2Start + Math.round(2.2 * FPS), to: act2Start + Math.round(4.4 * FPS), text: "此刻只装一盏灯", emphasis: "一盏灯", accent: P.accentAlt },
    { from: act2Start + Math.round(4.4 * FPS), to: act2Start + Math.round(6.6 * FPS), text: "和你的影子" },
  ];
  const act3Start = cards[2].to;
  const holdStart = act3Start + Math.round(1.6 * FPS);
  const sweep = EASE.snappy(Math.min(1, Math.max(0, (frame - holdStart) / 40)));

  // 标题与收尾：engine/type 的时间表
  const titleUnits = planReveal("末班车", { start: 8, dur: 26, gap: 6, ease, emphasis: "车", emphasisDur: 34 });
  const subUnits = planReveal("23:47 · 空荡的车厢", { start: 40, dur: 18, gap: 2, ease });
  const endUnits = planReveal("夜班，也会到站。", { start: act3Start + 6, dur: 20, gap: 3, ease, emphasis: "到站", emphasisDur: 28 });

  return (
    <AbsoluteFill style={{ background: P.bgDeep, overflow: "hidden" }}>
      {/* 舞台：派生色板 + 一层顶灯辉光 + 暗角（材质只保留必要的两层） */}
      <div style={{ position: "absolute", inset: 0, background: `radial-gradient(ellipse 70% 45% at 50% -8%, ${P.accentDeep}55, ${P.bgDeep} 62%)` }} />
      <CeilingStrip y={250} width={3} phase={breathe} sweep={sweep} />
      <CeilingStrip y={286} width={1} phase={1 - breathe} sweep={sweep} />
      <Dust count={46} drift={frame * 0.6} />
      <div style={{ position: "absolute", inset: 0, background: `radial-gradient(ellipse 90% 70% at 50% 55%, rgba(0,0,0,0) 40%, rgba(0,0,0,.72) 100%)` }} />

      <AbsoluteFill style={{ transform: `scale(${push.toFixed(5)})`, transformOrigin: "50% 58%" }}>
        {/* Act 1：标题（0–act2Start） */}
        {frame < act2Start ? (
          <AbsoluteFill>
            <Reveal units={titleUnits} dy={70} blur={22} gap="0.06em" ease={ease} style={{ position: "absolute", left: GRID.margin, top: 420, fontFamily: '"Noto Serif SC", "Songti SC", serif', fontSize: T.display, fontWeight: 700, color: P.ink, letterSpacing: "-0.02em" }} />
            <Reveal units={subUnits} dy={22} blur={8} gap="0.3em" ease={ease} style={{ position: "absolute", left: GRID.margin, top: 620, fontFamily: '"Microsoft YaHei", sans-serif', fontSize: T.h3, color: P.ink2 }} />
          </AbsoluteFill>
        ) : null}

        {/* Act 2：三句按拍硬切（无过渡——节奏打断本身就是内容） */}
        {cards.map((card) =>
          frame >= card.from && frame < card.to ? (
            <Reveal
              key={card.text}
              units={planReveal(card.text, {
                start: card.from + 1,
                dur: 14,
                gap: 2,
                ease,
                ...(card.emphasis ? { emphasis: card.emphasis, emphasisDur: 22 } : {}),
              })}
              dy={34}
              blur={12}
              gap="0.08em"
              ease={ease}
              unitStyle={(unit) => (card.emphasis && unit.text === card.emphasis ? { color: card.accent ?? P.accentAlt } : { color: P.ink })}
              style={{ position: "absolute", left: GRID.margin, top: 470, fontFamily: '"Microsoft YaHei", sans-serif', fontSize: T.h1, fontWeight: 650, letterSpacing: "-0.01em" }}
            />
          ) : null,
        )}

        {/* Act 3：收尾 + hold（≥45f 呼吸） */}
        {frame >= act3Start ? (
          <Reveal units={endUnits} dy={28} blur={10} gap="0.06em" ease={ease} style={{ position: "absolute", left: GRID.margin, top: 486, fontFamily: '"Noto Serif SC", "Songti SC", serif', fontSize: T.h2, fontWeight: 600, color: P.ink }} />
        ) : null}
      </AbsoluteFill>

      {/* 帧脚注：把自检结果印在画面上（对比度不合格会立刻被看见） */}
      <div style={{ position: "absolute", left: GRID.margin, bottom: 56, fontFamily: "Consolas, monospace", fontSize: 20, letterSpacing: "0.18em", color: P.ink3, opacity: 0.55 }}>
        {`seed #0f8a8a · contrast ${CONTRAST.inkOnBg.toFixed(1)}:1 / accent ${CONTRAST.accentOnBg.toFixed(1)}:1 · bpm ${BPM}`}
      </div>
    </AbsoluteFill>
  );
};

/** 音效：按峰值钉帧（engine/rhythm）——三段硬切各一记轻击，收尾一记 bass。 */
/** 带音效的成片：把 pinSfx 的结果挂成 Audio 序列。 */
export const NightSubwayWithSfx: React.FC = () => (
  <>
    <NightSubway />
    {NIGHT_SUBWAY_SFX.map((cue, index) => (
      <Sequence key={index} from={cue.from}>
        <Audio src={staticFile(`audio/sfx/${cue.src}.mp3`)} volume={cue.volume} />
      </Sequence>
    ))}
  </>
);

export const NIGHT_SUBWAY_WITH_SFX_DURATION = NIGHT_SUBWAY_DURATION;

/** 拍点（供分镜与音效共用，避免各自算一遍）。 */
const BEATS = beatGrid(0, NIGHT_SUBWAY_DURATION, BPM, FPS);
/** 把"第 n 拍"安全地取出来（下标越界会立刻抛错，而不是让 NaN 流到渲染阶段）。 */
const atBeat = (index: number): number => {
  const value = BEATS[Math.min(index, BEATS.length - 1)];
  if (value === undefined) throw new Error(`拍点不足：请求第 ${index} 拍，只有 ${BEATS.length} 拍`);
  return value;
};

export const NIGHT_SUBWAY_SFX = pinSfx([
  // 三句硬切各一记轻击：峰值钉在切点帧上（按峰值钉帧，不是按文件头）
  { peak: atBeat(6), src: "typewriter-hit-single", volume: 0.32 },
  { peak: atBeat(13), src: "typewriter-hit-single", volume: 0.32 },
  { peak: atBeat(19), src: "typewriter-hit-single", volume: 0.32 },
  { peak: NIGHT_SUBWAY_DURATION - 70, src: "bass-hit-short", volume: 0.42 },
]);

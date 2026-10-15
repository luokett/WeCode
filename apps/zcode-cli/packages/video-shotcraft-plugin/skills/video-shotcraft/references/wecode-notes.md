# WeCode / Windows 实测踩坑（本项目追加，非上游内容）

本文件记录在本机（Windows + WeCode）用本技能做出第一支成片（`托里拆利小号`，32.4s）
时**实际撞到并解决**的问题，以及几条实测常数。下次做片先读这页，能省一轮返工。

## 1. Windows 文件名大小写不敏感 —— 会把组件顶成 undefined

`src/horn.ts` 与 `src/Horn.tsx` 同时存在时，两者在 Windows 上被视作同一路径，
后写的覆盖先写的，于是 `<Horn>` 解析成 `undefined`，**后面所有场景一起崩**（表现为整段黑屏或渲染中断）。

- 规则：同一目录**不要**出现仅大小写不同的文件名。
- 数学/几何模块建议用 `geometry.ts`、`math.ts` 这类小写名，组件保持 `Horn.tsx`，从命名上避开冲突。
- 排查信号：某个组件"明明存在却 undefined"，且文件名与另一个文件仅差大小写。

## 2. 音效要按「峰值帧」钉，不能按文件头对齐

音效文件常有渐强引子。例：`impact-cine-big` 前 1.27s 是渐强，**峰值在第 65 帧**；
若按"文件头对齐"钉帧，等于把最强那一击整个截掉（听感上"该响的地方没响"）。

```
from = 目标峰值帧 − 音源峰值滞后(PEAK_LAG) − 输出音轨偏移(OUTPUT_OFFSET)
```

- `PEAK_LAG` **逐文件实测**，不要估。
- 好处：这条音效自带的 65 帧渐强可以顺手当 riser 用，不必另配。

## 3. 输出音轨偏移 = **+1.28 帧**（48kHz，AAC priming）

在 SFX-only 混音上实测：四支互不相关的音效（impact-cine-big / impact-zoom-quick /
bass-hit-short / whoosh-big）独立测得 **+1.28 / +1.29 / +1.28 / +1.29** ——
完全一致，符合 48kHz 下 AAC encoder priming ≈ 2048 samples 的指纹，**判定为管线常数**。

- 在渲染层统一扣除，不要在每条音效上各调一次。
- 补偿后复测 8 条音效：**最大残差 0.48 帧（16ms）**，已到整数帧的理论极限。

## 4. 旁白 TTS：本机现状

- 本机只有 Windows SAPI 的 Huihui（zh-CN），机械感明显；
- PyPI 被 SSL 拦截，`pip install edge-tts` 装不上。
- 结论：走本技能的原生形态——**屏幕字幕承担解说**（叙事字幕 62px、辅助文字 34px，
  均过 `references/aesthetic-rules.md` 的可读性线）。要真配音需先解决 PyPI 网络。

## 5. BGM：本包已内置 5 首

`assets/audio/bgm/`：`bgm-tech-house` / `house-vibez` / `cat-walk` / `tonight-hiphop` /
`g-eazy-nba-type`（Mixkit license，出处见 `assets/audio/ATTRIBUTION.md`；试听笔记见
`assets/audio/AUDITION-2026-07-27.md`）。

- 环境**放不了音频**，无法在成片里试听定曲 → 只能按类型判据（如"强鼓点电子底"）先选，
  换曲只改 `public/audio/bgm/` 里的文件名，时间线不用动。
- 建议 BGM 音量 0.34 左右，给 SFX 留 headroom，1s 淡入 / 1.7s 淡出。

## 6. 视频没有现成的视觉验收子代理

`visual-judge` 的适用范围只有 pptx / docx / xlsx / pdf / poster / chart，**不含视频**。
视频的逐帧自检要自己做：关键帧 `remotion still` 出静帧 + 成片抽帧，归档到 `out/qa/`，
再对照 `references/aesthetic-rules.md` 逐条过（含有意偏离也要写明理由）。

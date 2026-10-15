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

## 4. 旁白 TTS：已打通（必须走镜像装 edge-tts）

- 直连 PyPI 会被 SSL 拦截，**走镜像即可装上**：
  `python -m pip install edge-tts -i https://pypi.tuna.tsinghua.edu.cn/simple`
  （本机已验：装上 `edge-tts 7.3.1`；网络需要代理时先设 `HTTPS_PROXY`/`HTTP_PROXY`）
- 生成旁白 + 句级字幕时间轴，直接用脚手架脚本：
  `node starter/scripts/tts.mjs script.json --voice zh-CN-YunxiNeural`
  → `out/audio/<id>.mp3`（已从 24kHz 单声道重采样为 **48kHz 立体声**）+ `<id>.vtt` + `timing.json`（秒/帧/采样）
- **镜头时长按 `timing.json` 反推**，不要先写死秒数再配音（准则 S1）。
- 备选：Windows SAPI 的 Huihui（zh-CN）机械感明显，只在镜像也装不上时才用。

## 5. 脚手架与脚本（`starter/`，从已验收成片抽出来的）

新片**从这里起，不要从零写**：

- `starter/src/theme.ts` 设计令牌（色板/字体/缓动词汇表/ramp·stagger·lerpLog）
- `starter/src/ui.tsx` 视觉原语（Stage/Caption/Formula/Int/Readout/Stamp/HairLine/ExposureFlash/SpotDarken/Scrim）
- `starter/src/audio.ts` SFX 钉帧表（`OUTPUT_OFFSET` + 实测 `PEAK_LAG` + `from = 峰值帧 − PEAK_LAG − OUTPUT_OFFSET`）
- `starter/scripts/tts.mjs` 旁白+字幕时间轴；`starter/scripts/qa.mjs` 工程闸门（分辨率/帧率/时长/音轨/48kHz，可抽静帧）；`starter/scripts/batch.mjs` 批量出片（jobs.json → N 支）
- ffmpeg/ffprobe 位置由 `starter/scripts/tools.mjs` 自动解析（环境变量 → PATH → `D:\VideoTools\ffmpeg\bin`）

用法见 `starter/README.md`。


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

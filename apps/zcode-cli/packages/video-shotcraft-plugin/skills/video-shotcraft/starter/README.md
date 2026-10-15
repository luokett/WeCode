# starter：可复用脚手架（从已验收成片里抽出来的）

这套基座来自本机已经出过成片的那支片（托里拆利小号，32.4s/1080p，README 见项目目录）。
**新片从这里起，不要从零写** —— 设计令牌、UI 原语、音频钉帧表、工程闸门脚本都已验过。

## 里面有什么

| 文件 | 作用 | 换题材时要改什么 |
| --- | --- | --- |
| `src/theme.ts` | 设计令牌：色板、字体栈、缓动词汇表（`EASE`）、`ramp/stagger/lerpLog/mixColor/alpha` | **只改色板与字体**（视觉语言要从题材生长）；缓动词汇表别动 |
| `src/ui.tsx` | 视觉原语：`Stage`(网格舞台) `Caption`(叙事字幕) `SceneTag` `Formula` `Int` `Readout` `Stamp` `HairLine` `ExposureFlash` `SpotDarken` `Scrim` `num` `revealStyle` | 基本不用改；缺什么再补 |
| `src/audio.ts` | SFX 钉帧：`OUTPUT_OFFSET`(实测 +1.28 帧) + `PEAK_LAG`(13 条实测) + `from = 峰值帧 − PEAK_LAG − OUTPUT_OFFSET` | 加新音效时**实测它的 PEAK_LAG** 再填表 |
| `src/Root.tsx` `src/index.ts` | 最小工程骨架（一个 `Main` 合成） | 换成分镜组件、改 `durationInFrames` |
| `scripts/tts.mjs` | 旁白 + 句级字幕时间轴（edge-tts → 48k 立体声 + `timing.json`） | 用 `timing.json` **反推**镜头时长 |
| `scripts/qa.mjs` | 工程闸门：分辨率/帧率/时长/音轨/48kHz，可顺带抽静帧 | 传 `--expect-seconds` 卡时长 |
| `scripts/batch.mjs` | 批量出片：`jobs.json` → N 支片，可选带 QA | 铺量前先用一支验通 |

## 起手步骤

```bash
cp -r <技能目录>/starter ./my-video && cd my-video
npm install
# 1) 先定叙事与分镜（读 ../references/pipeline.md 与 aesthetic-rules.md）
# 2) 旁白（可选但推荐）：写 script.json 后
node scripts/tts.mjs script.json --voice zh-CN-YunxiNeural     # → out/audio/*.mp3 + timing.json
# 3) 按 timing.json 反推每段时长，改 Root.tsx 的 durationInFrames
# 4) 渲染 + 工程闸门
npx remotion render src/index.ts Main out/main.mp4 --crf=16
node scripts/qa.mjs out/main.mp4 --expect-seconds <timing 总长> --stills 300,700,930
```

## 硬性约定（踩过坑的，别改）

- **同目录不要出现仅大小写不同的文件名**（Windows 会把 `horn.ts` 与 `Horn.tsx` 视作同一路径，组件变 `undefined`）。
- **音效按峰值帧钉**，不按文件头；`PEAK_LAG` 逐文件实测。
- **输出音轨偏移 +1.28 帧**（48kHz AAC priming）在渲染层统一扣除，别逐条手调。
- 渲染复用本机 Chrome：`--browser-executable "<Chrome 路径>"`（省掉 Remotion 的 150MB 浏览器下载）。
- ffmpeg 用本机已有版本（见 `../references/wecode-notes.md`）。

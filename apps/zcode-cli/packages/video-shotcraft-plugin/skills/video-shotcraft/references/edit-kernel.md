# 剪辑内核：拿到原片，剪出成片

这套东西解决的是**另一种任务**：不是"用代码画出每一帧"，而是**手上已经有素材**——下载的片段、
别人的成片、手机录的、自己渲染出来的镜头——要把它剪成一支有节奏、有包装、有声音设计的片子。

生成型任务（写代码画帧）走 `references/pipeline.md` + `references/shots/`；
剪辑型任务走这里。两者可以在同一支片里混用：先用镜头卡渲染几个镜头，再用剪辑内核把它们和
实拍素材剪在一起。

## 为什么要有"时间线 → 计划 → ffmpeg"这一层

直接拼一条巨型 ffmpeg 命令的问题：改一处就全崩、报错看不懂、无法 review。所以拆成三步：

```
timeline.json  ──compile──▶  plan.json  ──render──▶  film.mp4
   （怎么剪）                  （语义计划）              （怎么渲）
```

- **timeline.json**：人写/agent 写。片段、字幕、字卡、音效，全是可读的 JSON。
- **plan.json**：编译产物。所有相对位置算成绝对时刻、所有素材校验过存在性、所有排版问题
  在这里被 lint 出来。**能被 diff、能被审**。
- **render**：只认计划。换渲染后端（ffmpeg / Remotion / 云端）只换这一层。

## 工具一览（都在 `kit/edit/`）

| 工具 | 干什么 | 典型用法 |
|---|---|---|
| `probe.mjs` | 探测任何素材的时长/分辨率/帧率/音轨（图片也认） | `node kit/edit/probe.mjs media/*.mp4` |
| `import.mjs` | 素材导入：统一规格 + 代理 + 缩略图 + `index.json` | `node kit/edit/import.mjs raw/ --out media/` |
| `compile.mjs` | 时间线 → 语义计划（校验 + lint） | `node kit/edit/compile.mjs timeline.json --out plan.json` |
| `render.mjs` | 计划 → ffmpeg 出片（三段式） | `node kit/edit/render.mjs plan.json --out out/film.mp4` |
| `beats.mjs` | 节拍检测 + 切点吸附到节拍 | `node kit/edit/beats.mjs bgm.mp3 --snap timeline.json` |
| `narrate.mjs` | 旁白合成（edge-tts）→ 自动字幕 + 音乐自动闪避 | `node kit/edit/narrate.mjs timeline.json --text "句1\|句2"` |
| `timeline-html.mjs` | 只读时间线预览（自包含 HTML，可在对话里直接渲染） | `node kit/edit/timeline-html.mjs timeline.json --plan plan.json --out tl.html` |
| `presets.mjs` | 转场白名单 + 调色预设（compile/render 共用一张表） | — |

`render.mjs` 支持 `--preview`：半分辨率 + 关颗粒 + crf 30，字号与图形同步缩放，**版式与成片一致**。
改时间线时先看预览，确认版式再出正片——省的是几分钟一次的全量渲染。

## 渲染三段式

```
① 归一化   每段素材按 output 规格（分辨率/帧率/SAR/像素格式）转成同规格无音轨片段
           并在这里施加"段级"处理：裁切 → Ken Burns → 定格 → 倒放 → 变速 → 段级调色 → 填满画布
② 底片     无转场：concat 拼成 base.mp4（一次编码）
           有转场：各段作为独立输入走 xfade 链（转场期间两段重叠）
③ 包装     冻结尾巴 → 淡入淡出 → 调色 → 泛光/暗角/颗粒 → 图形层 → 叠加层 → 文字层 → 混音/闪避/响度
```

顺序不是随便排的：文字层放最后，所以**字幕永远压在叠加层之上**（画中画/网格盖不住字）；
淡入淡出放在文字层之前，所以片尾卡是"压在已经黑掉的画面上"。

## 时间线字段

### 顶层

| 字段 | 说明 |
|---|---|
| `output` | `{width, height, fps, crf, sampleRate, channels}`；fps 建议跟素材一致（24fps 素材转 30 会出重复帧抖动） |
| `mainVideoTrack` | 主轨 id，默认 `v1`。主轨片段省略 `at` 时**按顺序自动接**前一段之后 |
| `grade` | 整片调色预设：`none/warmfilm/golden/bleach/cool/muted/night` |
| `finish` | `{vignette, grain, bloom}`，0–1；颗粒会让 x264 码率飙升，交付版建议 ≤0.15 |
| `fadeIn` / `fadeOut` | `fadeOut: {at, duration}`（秒）；片尾卡要靠它压黑底 |
| `loudness` | `true` → -14 LUFS / 真峰 -1.5dB（网络视频常用）；或 `{target, truePeak}` |
| `ducking` | 闪避参数覆盖 `{threshold, ratio, attack, release, levelSc}`；默认实测压 8.1dB |
| `duration` | 显式片长（秒）；不写就由画面/字幕/字卡/图形的最右端决定 |

### 轨道

`kind` 取值：`video`（含叠加轨）、`audio`、`subtitle`、`title`（字卡/标注）、`draw`（细线/色块）。

### 片段（video 轨）

| 字段 | 说明 |
|---|---|
| `src` / `in` / `out` | 素材与源时间窗（秒）。`in` 省略=0，`out` 省略=素材末尾 |
| `duration` | 显式屏幕时长（秒）；**图片素材必填**（图片没有自身时长） |
| `speed` | 变速；屏幕时长 = (out−in)/speed，自带音轨在渲染期用 atempo 跟上 |
| `reverse` | 倒放（>12s 会告警：reverse 要缓存整段帧） |
| `crop` | `{x,y,w,h}` 源像素裁切（重构画面用），宽高会偶数化 |
| `freeze` | `{at, duration}` 段内定格：在 `at` 秒处停住 `duration` 秒 |
| `kenburns` | 图片推拉 `{zoomFrom, zoomTo, fromX, fromY, toX, toY}`（0–1 是画面比例位置） |
| `fit` | `cover`（默认裁满）/ `contain`（留黑边）/ `stretch` |
| `transition` | `{type, duration}` **入场**转场，type 取 xfade 内置名（fade/zoomin/circleopen/smoothleft/dissolve/wipeleft/fadeblack…） |
| `grade` | 段级调色覆盖（如回忆段单独走 `cool`） |
| `zoom` | 放大镜 `{at, duration, w, h, x, y, outW, atX, atY}`；`w/h/x/y` 是**源片坐标**，`outW/atX/atY` 是输出坐标 |
| `mute` / `gain` | 是否静音自带音轨 / 自带音轨增益 |
| `at` | 显式落点（秒）；用了转场时会被重叠时间轴重算并告警 |

**叠加轨**（非主轨的 video 轨）：`x/y/width/height` 是精确框（给了 height 就按 cover 裁切，
分屏网格靠它）；`opacity < 1` 做半透明叠影（双重曝光就是两段各半透明压在一起）；
`src` 是 PNG 就按图片处理（水印/logo，保留 alpha）。

### 文字层

`title` / `subtitle` 共用：`text`（`\n` 换行）、`size`、`x`、`y`、`color`、`box`（半透明底板）、
`border`（描边宽度）、`mono`（等宽字体，**含中文会自动回落到中文字体**，因为 Consolas 没有 CJK 字形）、
`anim`（`slideUp/slideDown/slideLeft/slideRight/fade`）、`stagger`（逐行错峰秒数）。
`at` + `duration` 定位。字幕默认底部居中、带描边与底板；标题卡默认整块居中。

### 图形层（`draw`）

`shape`（`line`/`box`）、`x/y/w/h`、`thickness`、`color`、`opacity`、`grow`（随 t 从 0 长到 w）。
用来做章节分隔线、进度条、HUD 条。

### 音频

`src/in/out/at`、`gain`、`fadeIn/fadeOut`、`loop`、`speed`（atempo）、`duck`（true = 被人声侧链压下去，
**只有长音乐铺底该标**）。

## 编译期 lint（能算出来的就别留给眼睛）

`compile.mjs` 会报四类排版事故，都是实测踩过的：

1. **文字撞车**：两个字卡/字幕时间重叠且垂直区间相交 → 会互相压字
2. **字幕读不过来**：>8 字/秒，或时长 <800ms
3. **叠加压字**：不透明叠加框（分屏格/画中画）盖住文字带
4. **图形越界**：细线/色块画到画布外

这些是**告警**不是错误：确实想这么排就照做，但它会明确告诉你代价。

## 声音设计

- **氛围优先**：自然类题材（乡野、纪实）靠环境声建立空间，比铺 BGM 有效。Mixkit 的音效页
  有直链（`assets.mixkit.co/active_storage/sfx/<id>/<id>-preview.mp3`），标题与 id 同页可查。
- **选音乐用客观指标**：不能试听时，把候选按 5 秒分段算 RMS 波动，**波动小的是铺底型**（持续、
  不抢戏），波动大的是鼓点型。比按标题猜靠谱。
- **闪避**：音乐标 `duck: true`，渲染期用 `sidechaincompress` 让人声一出现音乐自动让位。
  默认参数（threshold 0.015 / ratio 12 / level_sc 3）是扫参数实测出来的，压 8.1dB；
  最初的 threshold 0.03/ratio 8 只压 2.2dB，等于没闪避。
- **节拍吸附**：`beats.mjs` 用短时能量 novelty + 自相关估 BPM，再按拍长约束拾取起音、生成
  规整网格；`--snap` 把每个片段的**结束时刻**吸附到最近网格点（默认容差 120ms）。
  吸附用网格而不是原始起音——原起音会被 hi-hat 带偏。
- **响度**：`loudness: true` 走单遍 loudnorm 到 -14 LUFS（实测落 -15.1，单遍的正常偏差）。

## 旁白

`narrate.mjs` 用 edge-tts 合成神经语音（`zh-CN-YunxiNeural` 等），量出每句真实时长，
把字幕卡到音频起止上，并自动给长音乐标 duck。**注意 edge-tts 在 Windows 收尾会抛
`Event loop is closed`，但音频已经写出来了**——判断成功看文件，不要看退出码。

## 交付前自检

1. `compile.mjs` 的告警逐条看（lint 就是给你看的）
2. `--preview` 快速看版式，抽静帧**自己逐张看**（别只看一帧就交）
3. `qa.mjs out/film.mp4 --expect-seconds X --fps Y --width W --height H` → 工程闸门
4. `vqa.mjs out/film.mp4` → 最长静止段、场景变化密度
5. 音频电平：`ffmpeg -i out.mp4 -af astats -f null -` 看 Peak/RMS；有 loudnorm 就再用
   `ebur128` 核一次 LUFS
6. `timeline-html.mjs` 出时间线预览，交付时一并给出

**动过的坑**（都写在代码注释里，这里列索引）：drawtext 表达式里的逗号必须整体加引号
（`x/y` 也要）、`libass` 的 PlayRes 在 1080p 上要手工折算（本内核因此全走 drawtext）、
TTC 字体集合加载不稳（用单面 TTF）、颗粒与码率的权衡、一个滤镜输出标签只能被消费一次（要 asplit）、
`tpad` 冻结末帧避免"视频流断了音频还在走"。

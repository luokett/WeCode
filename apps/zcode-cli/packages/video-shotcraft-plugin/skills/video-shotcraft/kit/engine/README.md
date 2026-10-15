# engine：机制层（给方法，不给皮）

这里是**内容无关的机制**。用它写镜头时，风格、文案、编排全部由你这支片的题材决定——
所以同一个引擎做十支片，十支长得不一样。

## 界线（重要）

| | 用途 | 会不会导致千篇一律 |
| --- | --- | --- |
| `kit/engine/**` | 写镜头用的机制（相机/排版/节奏/调色） | 不会——它不含任何文案与"皮" |
| `demos/_fixtures/**`、`assets/lib/**` | 已被调好的机制与通用部件（舞台/粒子/相机/摇镜） | 不会——但它们自带某些 look/风格参数，**换片时重新取值** |
| `demos/**`（148 个）、`references/shots/**`（125 卡） | **技法参照**：读它的参数与节奏，画面重写 | 不会——前提是"只抄技法，不抄画面" |
| `kit/lib/assemble.tsx` + wrapper | 快速拼片通道（film.json 装配现成组件） | **会**——只在赶工/试片时用，正经片子请走 engine |

## 现成机制在哪（别重复造）

| 需要什么 | 用这个 |
| --- | --- |
| 缓动词汇、插值、分段、确定性随机、分辨率无关舞台 | `demos/_fixtures/Motion.tsx`（`E` / `lerp` / `seg` / `rand` / `DesignStage`） |
| 舞台/网格地/浮尘/发光/字号层级/8 套预设 look | `demos/_fixtures/Look.tsx`（`Stage` / `GridFloor` / `Dust` / `type()` / `glow` / `TYPE` / `LOOKS`） |
| 2.5D 页面相机（关键帧机位） | `demos/_fixtures/PageCam2D.tsx` |
| 相机/速度/阻尼/手持抖动/随机 | `assets/lib/helpers/{camera,motion,rand,shake}.ts`（`velocityAt` / `dampedSettle` / `lagged` / `mulberry32` / `handheld`） |
| 通用部件：字幕/卡片/数字滚动/闪切/页面相机/竖排 ticker | `assets/lib/{Caption,ClipCard,DigitRoll,FlashCut,PageCam,VerticalTicker}.tsx` |

## 本次新增的三个引擎

### `engine/type.tsx` — 排版引擎
任意文案 → 多通道同步入场（y / blur / opacity / 字距**共用同一个 p**，这是"从虚焦浮出来"的关键）。
- `splitUnits(text)`：CJK 感知分词（中文按字、拉丁按词）
- `planReveal(text, opts)` / `planLines(lines, opts)`：算时间表（可指定"主角词"最后落定）
- `<Reveal units={...} />`：渲染；风格（字体/色/字号）由调用方给，引擎不预设
- `GRID` / `gridBox()`：安全边距网格

### `engine/rhythm.ts` — 节奏引擎
- `validateEnergyPlan(segments)`：峰值不许贴片尾、全片"高"能 ≤3、关键帧后必须留 hold、废段（无 intent）报警
- `pinSfx(cues)`：**按峰值钉帧**（`from = 峰值帧 − PEAK_LAG − OUTPUT_OFFSET`，两个量都是实测常数）
- `beatGrid(from, to, bpm)`：拍点 → 帧号（卡点用）

### `engine/palette.ts` — 调色派生
- `derivePalette({ seed, mood })`：从**题材种子色**（截图主色/品牌色/意象色相）派生 bg/ink/grid/两强调色
- `checkPalette(palette)`：对比度自检（正文/背景、强调色/背景）
- `typeScale(canvasHeight)`：字号层级
- 两个强调色默认承载"叙事对立"（accent 取种子色，accentAlt 取补色附近）

## 写镜头的顺序（对应 METHODOLOGY §2–§6）

1. 能量图 → `validateEnergyPlan` 过一遍，先把节奏定死
2. 种子色 → `derivePalette` 出色板 → `checkPalette` 确认对比度
3. 逐段选词（卡片意图匹配）→ 抄参数
4. 用 `type/rhythm/palette` + fixtures + helpers **写这支片自己的镜头**
5. `pinSfx` 钉音效 → `qa.mjs`（工程）+ `vqa.mjs`（视觉可测项）+ 人工逐帧与"上一支片并排"（防撞脸）

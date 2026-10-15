# kit：镜头组件工具箱（填 film.json → 出片）

把 `demos/` 里那批**可运行的镜头组件**变成"可检索、可装配、可验证"的工具箱，而不是"读卡片再手写"。

## 三个文件的分工

| 文件 | 是什么 | 谁生成 |
| --- | --- | --- |
| `registry.json` | 索引：**148 个镜头组件**的 id / 类别 / 时长 / 一句话 / 对应镜头卡 / 实现文件 | `node kit/scripts/gen-registry.mjs` |
| `generated/registry.gen.tsx` | TS 注册表：`SHOTS[id] → { Component, durationInFrames }`（装配器按 id 取组件） | 同上（自动生成，别手改） |
| `lib/assemble.tsx` | 声明式装配：`FilmSpec`（段落列表）→ 一段接一段的成片，支持字幕与音轨 | 手写，稳定 |
| `lib/FilmRoot.tsx` | 注册两类 Composition：`Film`（成片）+ `shot__<id>`（每个组件单独一条，便于预览/冒烟） | 手写，稳定 |

## 依赖（实测，缺一个就打包失败）

生成的注册表会 import **全部 148 个组件**，所以**组件库的依赖必须一次装齐**（不是只装你用到的）：

```bash
npm install three @react-three/fiber @remotion/motion-blur@<与核心同版本>
```

- `three` + `@react-three/fiber`：3D 类镜头（`camera/*` 的多层/空间演示等）
- `@remotion/motion-blur`：运动模糊类镜头（急推、撞停）
- 其余只用 `react` / `remotion`（骨架里已含）

**⚠️ 版本必须钉死一致（踩过）**：所有 `@remotion/*` 包与 `remotion` 必须**同一个精确版本**（骨架里是 `4.0.484`）。
`npm install @remotion/motion-blur`（不带版本）会装上比核心新的版本，Remotion 随即警告
"React context and hooks not working / **Failed renders and unclear errors**" —— 实际表现就是渲染时抛一个
看不出原因的 React 异常栈。**装依赖时永远带 `@<核心版本>`**。

失败特征对照：
| 现象 | 根因 |
| --- | --- |
| `C:\node_modules doesn't exist or is not a directory` | 依赖缺失（webpack 一路向上找不到包） |
| 渲染时抛 React 异常、看不出原因 | `@remotion/*` 版本不一致 |

## 用法

```bash
# 1) 把工具箱拷进工程（连同组件与公共资产）
cp -r <技能目录>/kit <技能目录>/demos <技能目录>/assets ./            # 保持三者的相对位置
cp -r <技能目录>/starter/* ./                                        # 骨架：package.json / tsconfig / scripts

# 2) src/index.ts 指向装配 Root
echo 'import { registerRoot } from "remotion"; import { FilmRoot } from "../kit/lib/FilmRoot"; registerRoot(FilmRoot);' > src/index.ts

# 3) 写 film.json（段落 = 注册表里的组件 id + 可选参数/字幕）
#    查可用 id：node -e "console.log(require('./kit/registry.json').shots.map(s=>s.id).join('\n'))"

# 4) 渲染 + 工程闸门
npm install
npx remotion render src/index.ts Film out/film.mp4 --props=film.json \
  --browser-executable "<本机 Chrome 路径>" --gl=angle --crf=16
node scripts/qa.mjs out/film.mp4 --expect-seconds <片长>
```

单个镜头预览（调试某张卡时用）：

```bash
npx remotion still src/index.ts "shot__camera_crash_zoom_punch_CrashZoomReal" out/qa/shot.png --frame=60
```

## film.json 格式

```jsonc
{
  "fps": 30,
  "segments": [
    { "shot": "opening/letterspace-materialize/LetterspaceMaterialize", "caption": "开场字幕" },
    { "shot": "data/chart-live-moves/OscilloscopeStreamV2" },
    { "shot": "typography/blur-slide/BlurSlide", "durationInFrames": 90 },
    { "shot": "outro/grain-dissolve/GrainDissolve" }
  ],
  "audio": [{ "src": "audio/sfx/impact/impact-cine-big.mp3", "volume": 0.6, "from": 105 }]
}
```

- `shot`：**必填**，registry 里的 id；写错渲染时会显示"缺少组件：<id>"。
- `durationInFrames`：不写就用组件自带的 `_DURATION`。
- `audio[].src`：相对 `public/`（音效在 `assets/audio/sfx/<类别>/`，BGM 在 `assets/audio/bgm/`）。

## 实测踩坑（试片时真撞到的）

1. **Composition id 不能有下划线**。Remotion 只接受 `a-z A-Z 0-9 CJK 和 -`；`shot__xxx` 会直接抛错
   `Composition id can only contain ...`。本工具箱用 `shot-<id>`（`-` 连接），见 `lib/FilmRoot.tsx` 的 `shotCompositionId()`。
   查 id：`npx remotion compositions src/index.ts`。
2. **`@remotion/*` 版本必须与核心一致**（见上节），否则报错是"看不出原因的 React 异常栈"。
3. **注册表全量 import** → 依赖必须一次装齐（`three` / `@react-three/fiber` / `@remotion/motion-blur`）。

## 能力边界（诚实说明）

- **装配层是可用的**：段落编排、字幕、音轨、时长计算、单镜头预览都已打通。
- **组件参数化程度参差**：这 148 个组件里多数是"示范实现"，内容写死在自己的 demo 场景里（上游只给 1 个组件写了 props 类型）。所以：
  - 直接装配 → 能用它们**演示的镜头语言**，但画面内容是组件自带的；
  - 要换成你的内容（文案/截图/数据）→ 需要**包一层**（`kit/lib` 里加 wrapper，或改组件内部的常量）。
- **判断哪一类**：看 `registry.json` 的 `summary` 与对应 `cardFile` 的"适用范围"；`typography/*`（字幕/标题类）通常最容易换文案，`data/*` 与 `interaction/*` 多为固定示范。

## 下一步（把边界推掉）

1. 给高频组件补 wrapper（props 化内容：文案、数值、色彩、素材路径），按使用频率排优先级。
2. `smoke-render.mjs`：扫注册表把 148 个组件各渲一帧 → 产出预览图（兼作 registry 缩略图）并当回归测试。
3. `vqa.mjs`：视觉可检查项（字号/安全边距/运动占比/是否有过冲与过渡）+ 与参考片并排关键帧对比。

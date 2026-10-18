---
name: video-production
description: 产品宣传片/演示视频的制作方法论。Use when the user asks for a product promo, launch video, demo video, feature video, motion graphics, or wants to turn an app/UI into a video, or asks why a video looks cheap/AI-generated. Covers tool selection (openfilm, video-shotcraft/Remotion, ffmpeg), fact gathering, evidence-backed selling points, shot-language variety, and validation. 做产品视频/宣传片/演示视频、把真实界面做成视频、或觉得视频"平铺/单调/廉价"时使用。
---

# 产品视频制作方法论

核心原则：**先采集事实，再定卖点，最后才写画面。** 不要一上来就陈列界面截图。

## 一、先选工具

| 需求 | 用什么 | 理由 |
|---|---|---|
| 真实界面 + 网页镜头，需要逐帧可视化编辑 | **openfilm**（本插件 `skills/openfilm`） | `film.html` + `frame(t)`，Studio 可视化改，`look` 确定性验收 |
| 镜头配方卡 + 已验证模板 + 声音设计，追求电影感 | **video-shotcraft**（Remotion） | 125 张镜头卡、Ink Press 模板、SFX 钉帧、工程闸门 |
| 剪辑已有素材/录屏/成片 | **video-shotcraft 的 `kit/edit/` + ffmpeg** | 时间线、转场、字幕、调色、卡点 |
| 只做数据/图表动画 | openfilm 或 Remotion 均可 | 看是否需要浏览器编辑器 |

工具细节、安装与路径见 `references/toolchain.md`。

## 一·五、首次使用：先做环境引导（硬性规则）

WeCode 安装包**不内置** openfilm / ffmpeg / Chromium。第一次做视频时：

1. 运行 `node <插件目录>/scripts/doctor.mjs`（或 `setup-video-tools.ps1 -Check`）。
2. 缺工具时，把“缺什么、多大、从哪下、装到哪”列给用户，**明确询问是否安装**。
3. **只有用户明确同意后**，才运行 `setup-video-tools.ps1 -Yes`。
4. 安装完成后复检，之后统一用
   `%USERPROFILE%\.wecode\video-tools\bin\openfilm.cmd` 代替 `npx openfilm`。
5. 用户拒绝时，给出手动安装命令后停止，不要反复劝。

**未经同意不得下载/安装任何东西。** 完整流程见 `references/guided-setup.md`。

## 二、四步流程

### 1. 采集事实（不要只看旧截图）

- 读交付文档、需求、更新日志、README。
- 查**真实数据**：会话库/用量表/工具调用。WeCode 的库在
  `~/.wecode/cli/db/db.sqlite`，重点表：
  - `model_usage`：input/output/cache_read/cache_creation tokens、TTFT、duration
  - `turn_usage`：每轮汇总
  - `tool_usage`：Bash/Read/Edit/Write/WebFetch 调用次数、成功数、耗时、exit_code
- 抓**当前版本**的真实界面：启动打包版，用 CDP（`--remote-debugging-port` +
  `Emulation.setDeviceMetricsOverride`）以 2x 像素截图。不要用几个月前的旧图。
- 确认隐私边界：邮箱、余额、密钥、收款码、会话标题；发布版必须遮罩或裁掉。

### 2. 提炼卖点

- 每个卖点必须有**数字或真实画面**支撑；没有实据的不写。
- 区分产品事实（UI/功能）与派生指标（缓存命中率、平均耗时）；派生指标标注“本机实测”。
- 先写一张“卖点 → 证据 → 镜头”的表，再写分镜。

### 3. 分镜（强制轮换镜头语言）

不要全片都是“左边文字 + 右边截图”。至少使用 4 种不同构图/运镜，
详见 `references/shot-language.md`：冷开场、全屏覆盖、3D 翻卡、推近细节、
数据大字、非对称分屏、遮罩转场、终端实况。

### 4. 验收

- `openfilm look`：乱序双渲染是否一致、文字是否被裁、字体/音频是否缺失。
- `ffprobe`：分辨率、帧率、时长、音轨、码率。
- 隐私检查：逐帧看邮箱/余额/密钥/收款码。
- **界面效果由用户人工验收**；agent 不写批量截图验收脚本。

## 三、视觉规则（避免“AI 廉价感”）

- 避免鲜艳渐变（尤其蓝紫青）、高饱和发光、彩色光晕。
- 优先近黑底 + 暖白/象牙文字 + 少量哑光沙金/灰蓝强调。
- 靠版式、留白、字重对比、细线、3D 透视和推近制造质感。
- 产品界面截图保持原样；视频图形层保持中性，让真实 UI 成为焦点。
- 字幕用实色，避免彩虹渐变和发光描边；中文用显式换行，避免字体宽度导致的断词。

## 四、环境自检

```bash
node <本插件目录>/scripts/doctor.mjs
```

会检查 Node、ffmpeg、Edge/Chrome、openfilm Chromium 缓存、Remotion 安装情况。
缺什么按 `references/toolchain.md` 的建议补。

## 五、常见坑

- **3D 变换 + `overflow:hidden`** 在 Chromium 会把图层裁掉。圆角/边框/阴影放到
  `<img>` 自己身上，容器不要 `overflow:hidden`。
- openfilm 首次下载 Chromium 约 114MB；国内用 npmmirror，别硬等官方 CDN。
- 强杀 openfilm 会留下 `playwright-core install` 子进程和 `__dirlock`，下一次会卡 0%。
- Remotion 渲染优先复用本机 Edge/Chrome（`--browser-executable`），别重复下载
  Chrome Headless Shell（约 150MB）。
- **不要随商业客户端打包 Remotion 的 `node_modules`**（约 1GB，且商用许可需确认）；
  内置模板、按需安装。
- 同一支片里不要反复用同一种转场；硬切、翻卡、遮罩、推近要交替。

## 六、参考文档

- `references/toolchain.md`：工具清单、命令、路径、安装与代理
- `references/shot-language.md`：8 种镜头语言与实现要点
- `references/promo-playbook.md`：完整执行清单（采集 SQL、分镜模板、验收表）

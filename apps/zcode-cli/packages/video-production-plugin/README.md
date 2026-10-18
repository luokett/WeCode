# video-production 插件（内置方法论）

把“怎么做一个不像 AI 模板的产品宣传片”沉淀成 agent 可执行的流程，并告诉它本机/软件里已经有哪些视频工具。

## 包含两个技能

| 技能 | 作用 |
|---|---|
| `video-production` | 方法论：信息采集 → 卖点提炼 → 镜头语言轮换 → 验收 |
| `openfilm` | 上游 openfilm 技能（MIT），让 agent 用 `npx -y openfilm@latest` 建片、编辑、验收、渲染 |

Remotion 不重复内置：`video-shotcraft` 插件已经带了镜头配方卡、模板和 Remotion 工程说明；本插件只负责“什么时候该用它”。

## 为什么不在安装包里塞 Remotion / Chromium

- Remotion 模板源码约 8MB，但 `node_modules` 约 1GB；且 Remotion 对公司商用有独立许可，随商业客户端分发有合规风险。
- openfilm 首次运行需要约 114MB 的 headless Chromium；国内从官方 CDN 下载很慢，可用 `PLAYWRIGHT_DOWNLOAD_HOST` 指向 npmmirror。

结论：**技能和模板内置，运行时按需安装/复用本机浏览器**。`scripts/doctor.mjs` 会检查缺什么。

## 首次使用：引导式安装

安装包只带方法论和技能，不带 openfilm / ffmpeg / Chromium 运行时。第一次做视频时：

```bash
# 1. 只检查，不下载
powershell -ExecutionPolicy Bypass -File <插件目录>/scripts/setup-video-tools.ps1 -Check

# 2. 把清单和体积给用户看，得到明确同意后
powershell -ExecutionPolicy Bypass -File <插件目录>/scripts/setup-video-tools.ps1 -Yes
```

安装到 `~/.wecode/video-tools`，不修改系统 PATH。之后统一用
`%USERPROFILE%\.wecode\video-tools\bin\openfilm.cmd`。

## 快速自检

```bash
node <插件目录>/scripts/doctor.mjs
```

输出本地工具、Node、ffmpeg、Edge/Chrome、openfilm Chromium、Remotion 的状态与建议动作。

## 许可

- 本插件：MIT。
- `skills/openfilm/SKILL.md` 来自 https://github.com/openfilm/openfilm（MIT）。
- Remotion 的许可按其官方条款执行；商用前请自行确认。

# 首次使用：环境引导（必须先问用户）

WeCode 安装包**不内置** openfilm / ffmpeg / Chromium 这些运行时，只内置方法论和技能。
当用户第一次要求做视频时，agent 先检测、再列清单、**征得明确同意后**才下载安装。

## 硬性规则

1. **未经用户明确同意，不得下载或安装任何工具。**
2. 安装只写到用户目录 `~/.wecode/video-tools`，不修改系统 PATH、不写注册表。
3. 先给用户看：缺什么、多大、从哪下、装到哪、许可是什么。
4. 用户拒绝时，不要反复劝；给出“手动安装”选项后停止。

## 第一步：检测

```bash
node <插件目录>/scripts/doctor.mjs
# 或只看安装计划，不做任何改动：
powershell -ExecutionPolicy Bypass -File <插件目录>/scripts/setup-video-tools.ps1 -Check
```

Windows 上 WeCode 自带 Electron Node（v24），但**没有 npm/npx**；脚本会在需要时安装便携 Node。

## 第二步：把计划给用户

示例话术：

> 做这支视频需要先装三个工具，全部装在 `C:\Users\<你>\.wecode\video-tools`，不动系统环境：
> - Node 22.18 便携版（约 30MB，npmmirror）——如果系统已有 Node 22+ 则跳过
> - openfilm 0.1.7 + playwright-core（约 16MB，npm）
> - ffmpeg（约 80MB，ffmpeg-static）——如果系统已有则跳过
> - 浏览器：检测到 Edge，直接复用，不下载 Chromium；没有 Edge/Chrome 时才下载约 114MB
>
> 总共约 96MB（不含已有的 Node/ffmpeg）。是否继续？

## 第三步：用户同意后安装

```bash
powershell -ExecutionPolicy Bypass -File <插件目录>/scripts/setup-video-tools.ps1 -Yes
```

脚本会：
1. 必要时下载便携 Node（npmmirror）。
2. `npm install openfilm@0.1.7 playwright-core@1.61.1` 到 `video-tools/app`。
3. 必要时安装 `ffmpeg-static`，把 `ffmpeg.exe` 复制到 `video-tools/bin`。
4. 检测 Edge/Chrome，把路径写进 `video-tools/config.json`。
5. 生成 `video-tools/bin/openfilm.cmd`（带 `--import patch-openfilm.mjs`）。
6. 运行 `openfilm --version` 自检。

## 第四步：之后都用本地启动器

```bash
%USERPROFILE%\.wecode\video-tools\bin\openfilm.cmd open <folder>
%USERPROFILE%\.wecode\video-tools\bin\openfilm.cmd look
%USERPROFILE%\.wecode\video-tools\bin\openfilm.cmd render
```

启动器会：
- 把 `video-tools/bin` 加进 PATH，让 openfilm 找到本地 ffmpeg；
- 如果 `config.json` 里有浏览器路径，让 Playwright 直接用它，**不再下载 Chromium**。

## 手动安装（用户拒绝自动安装时）

```bash
npm install -g openfilm
# 或
npx -y openfilm@latest
```

然后按 openfilm 的提示安装 ffmpeg / Chromium。不要假装已经装好。

## 卸载

删除 `~/.wecode/video-tools` 即可，不影响 WeCode 本体。

## macOS / Linux

当前脚本只覆盖 Windows。macOS/Linux 用：
```bash
npm install -g openfilm
# ffmpeg: brew install ffmpeg / apt install ffmpeg
# 浏览器：系统 Chrome/Chromium，或让 openfilm 自行下载
```

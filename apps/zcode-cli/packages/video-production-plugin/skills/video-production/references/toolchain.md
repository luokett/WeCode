# 工具链清单（WeCode 环境）

## 1. openfilm（网页即镜头）

- 包：`openfilm@0.1.7`（MIT）
- 命令：
  ```bash
  npx -y openfilm@latest                    # 打印 MANUAL
  npx -y openfilm@latest open <folder>      # 新建/打开工程并启动 Studio
  npx -y openfilm@latest look [t|a-b]       # 接触表 + 确定性检查 + 音频分析
  npx -y openfilm@latest render [a-b]       # 出 MP4
  ```
- 工程结构：`film.html` + 若干镜头页（`window.film = { frame(t), duration }`）+ `assets/`。
- Studio：`open` 会打印 `http://127.0.0.1:4747/...`，浏览器里可逐帧看、拖时间线、改文字。
- 首次运行下载 headless Chromium（约 114MB）。国内：
  ```bash
  export PLAYWRIGHT_DOWNLOAD_HOST=https://cdn.npmmirror.com/binaries/playwright
  ```
- 常见故障：强杀后 `ms-playwright/__dirlock` 残留 → 清掉子进程和锁再重试。
- 输出：H.264 + AAC，默认 30fps；`--4k`、`--blur`、`--alpha` 见 `render --help`。

## 2. video-shotcraft / Remotion（镜头卡 + 模板）

- 插件路径：`apps/zcode-cli/packages/video-shotcraft-plugin/skills/video-shotcraft/`
- 模板：`template/`（Ink Press，36.2s，纸墨风）；脚手架：`starter/`
- 安装与渲染：
  ```bash
  cd template
  npm install
  npx remotion render src/index.ts AiflPromo out/promo.mp4 \
    --browser-executable "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
  ```
- 复用本机浏览器，避免再下载 Chrome Headless Shell（约 150MB）。
- 本机参考工程：`D:\VideoProjects\remotion-demo`（只作参考，不在 WeCode 安装包里）。
- **许可**：Remotion 对个人/小团队免费，公司商用需按其条款确认；不要把
  `node_modules` 随商业客户端打包。
- 剪辑已有素材走 `kit/edit/`，读 `references/edit-kernel.md`。

## 3. ffmpeg / ffprobe

- 本机：`D:\VideoTools\ffmpeg\bin\ffmpeg.exe`（9.0.1，含 x264/x265/libass/nvenc）
- 常用：
  ```bash
  ffprobe -v error -show_entries format=duration,size:stream=codec_name,width,height,r_frame_rate -of default=noprint_wrappers=1 in.mp4
  ffmpeg -y -ss 12.5 -i in.mp4 -frames:v 1 check.png          # 抽帧核对
  ffmpeg -y -i in.png -vf "crop=3200:840:0:0" out.png         # 裁切截图
  ```
- openfilm 内部也用它混音和编码，不必额外转码。

## 4. 真实界面采集（CDP）

- 启动当前打包版：
  ```bash
  WeCode.exe --remote-debugging-port=9223 --force-device-scale-factor=2
  ```
- 通过 `http://127.0.0.1:9223/json/list` 找 page target，用 WebSocket 发：
  - `Runtime.evaluate`：点击、滚动、读 DOM
  - `Emulation.setDeviceMetricsOverride { width:1600, height:1000, deviceScaleFactor:2 }`
  - `Page.captureScreenshot` → 3200×2000 PNG
- 数据隔离：先把 `~/.wecode` 移走，复制 `v2` + `cli/db/db.sqlite` 进去再启动；
  抓完立刻恢复。**不要直接改真实数据目录。**
- 打包版路径：`packages/desktop/dist/win-unpacked/WeCode.exe`

## 5. 真实数据（WeCode 会话库）

- 路径：`~/.wecode/cli/db/db.sqlite`
- 只读打开：
  ```js
  import { DatabaseSync } from "node:sqlite";
  const db = new DatabaseSync("C:/Users/11/.wecode/cli/db/db.sqlite", { readOnly: true });
  ```
- 关键表：`model_usage`、`turn_usage`、`tool_usage`、`session`、`message`、`part`。
- 缓存口径：先看 `raw_usage_json` 判断 `input_tokens` 是否已含缓存命中；
  若已含，命中率 = `cache_read / input`；若不含，分母再加 `cache_read + cache_creation`。
  口径没确认前不要在片子里写具体百分比。

## 6. 浏览器

- Edge：`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`
- Chrome：`C:\Program Files\Google\Chrome\Application\chrome.exe`
- openfilm 的 headless shell 缓存：`%LOCALAPPDATA%\ms-playwright\chromium_headless_shell-*`

## 7. 环境自检

```bash
node <本插件目录>/scripts/doctor.mjs          # 人类可读
node <本插件目录>/scripts/doctor.mjs --json   # 机器可读
```

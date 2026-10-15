# video-shotcraft 插件（内置技能）

把开源项目 [video-shotcraft](https://github.com/Vincentwei1021/video-shotcraft) 作为**内置技能**装进 WeCode：
让模型**写代码（Remotion）逐帧画出电影感产品视频**，不是接 API 出片。

- 许可：Apache-2.0（上游可商用），出处与省略项见 `skills/video-shotcraft/LICENSE.md`
- 内容：技能说明 + 125 张镜头配方卡 + 已验收模板工程 + 镜头实现源码（demos）+ 镜头预览 + 音效 + **5 首 BGM**
- 体积：约 59 MB
- 实测产物：本机用本技能做出过一支完整成片（托里拆利小号，32.4s/1080p/带音效与 BGM）；
  实测踩坑与常数（Windows 大小写文件名、音效峰值钉帧、+1.28 帧 AAC priming 偏移、TTS 镜像安装）见
  `skills/video-shotcraft/references/wecode-notes.md`
- **脚手架**：`skills/video-shotcraft/starter/`（从上述成片抽出的设计令牌 + 视觉原语 + SFX 钉帧表
  + 旁白/工程闸门/批量三个脚本），新片从这里起，别从零写

## 为什么选它

主人之前 `D:\VideoProjects\remotion-demo` 的结论是「**瓶颈是视觉设计，不是渲染引擎**」，且当时遗留三项：
切换生硬/画面静止、音频没配乐音效、字幕粒度。video-shotcraft 正好补的是前两项——
**调好的镜头动效库 + 卡点 + 声音设计 + 逐帧 QA**。

## 环境依赖（渲染链路）

| 需要 | 本机现状 |
| --- | --- |
| Node / npm | 已有（Node 24） |
| Remotion | 模板 `template/` 自带 package.json，`npm i` 即可 |
| ffmpeg | **已有**：`D:\VideoTools\ffmpeg\bin\ffmpeg.exe`（9.0.1，含 x264/x265/libass/nvenc） |
| 无头浏览器 | Remotion 默认下载 Chrome Headless Shell（~150MB）；本机有 Edge/Chrome，建议用 `--browser-executable` 复用，免下载 |
| Python 3.13 + edge-tts | 仅在需要 TTS 旁白时用（主人旧项目已装过） |

## 用法

技能装好后，在会话里直接说，例如：

- 「用 video-shotcraft 把当前项目做成一支宣传片」
- 「按 Ink Press 模板做一个 30 秒产品视频」
- 「用 crash-zoom-punch 这张镜头卡做一个特写急推镜头」

模型会读 `SKILL.md` → 选模式（直接用模板 / 自主创作 / 共同创作）→ 抓页面截图 → 分镜 → Remotion 实现 → 渲染 → 逐帧 QA。

## 自检

```bash
node -e "const f=require('fs');const s=f.readFileSync('skills/video-shotcraft/SKILL.md','utf8');console.log(s.slice(0,120))"
```

（技能由 agent 读取，本插件不含 MCP 服务与可执行入口。）

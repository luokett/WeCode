# video-shotcraft 资源许可与出处

本目录下的技能内容来自开源项目 **video-shotcraft**，按 Apache-2.0 许可引入并做少量适配：

- 上游：https://github.com/Vincentwei1021/video-shotcraft
- 作者：Vincent Wei
- 许可：Apache-2.0（见同目录 `LICENSE`）
- 引入版本：`main` 分支，2026-10-15 拉取

## 本目录包含

`SKILL.md`、`references/`（镜头配方卡 + 工作流/美学/卡点/评审规则）、`template/`（已验收的 Remotion 模板工程）、
`shot-polish/`、`demos/`（镜头卡对应的可复用实现源码）、`gallery/`（镜头预览）、
`assets/audio/sfx`（转场/动作音效）、`assets/audio/bgm`（5 首背景音乐，Mixkit license）、
`assets/brand`、`assets/lib`、`assets/scripts`；音频出处见 `assets/audio/ATTRIBUTION.md`。

## 本目录未包含（有意省略，避免安装包膨胀）

- `assets/readme/`（README 配图）、`videos/`、`workbench/`（Motion Workbench UI）、
  `publish/`（社交平台上传脚本）、`jianying-export/`（剪映草稿导出）、`agents/`（上游为 Codex 准备的 agent 清单）。
- 若技能流程提到上述产物（如剪映草稿、Workbench），按需跳过即可。

## 本项目的修改

- `SKILL.md` 顶部追加「WeCode 环境适配」小节（本机 ffmpeg 路径、浏览器复用、渲染命令、踩坑索引），其余内容保持上游原样。
- 新增 `references/wecode-notes.md`（本项目实测踩坑与常数：Windows 大小写文件名、音效峰值钉帧、+1.28 帧 AAC priming 偏移、TTS 镜像安装、视频逐帧自检）。
- 新增 `starter/`（**非上游内容**）：从本机已验收成片（托里拆利小号）抽出的可复用基座——
  设计令牌、视觉原语、SFX 钉帧表，以及旁白（`scripts/tts.mjs`）、工程闸门（`scripts/qa.mjs`）、
  批量出片（`scripts/batch.mjs`）三个脚本；版权归本项目。
- 未修改任何上游镜头卡、模板与 demos 源码。

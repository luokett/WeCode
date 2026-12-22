# WeCode 3.17.1 产品规格

## 目标

在已回退的基线（文件树等同 `29628c9a`）上重新实现 WeCode 更新，版本号固定为 `3.17.1`。本版是正式 Windows NSIS 安装包，不是便携版；产品品牌为 WeCode。

## 行为规则

1. **登录可选**：冷启动、无可用 provider、JWT 失效、会话过期、退出登录均不得强制进入登录页；直接进入主界面未连接状态。连接入口保留在左下角用户区，用户自选打开；登录页可跳过。
2. **默认连接**：API Key 连接默认选择 WeCode，默认线路 `https://icestream.cc.cd/v1`，模型为 `deepseek-v4.1-flash` 与 `deepseek-v4.1-flash-免费`。
3. **网站调节轮换**：模型请求出口统一处理 WeCode 自有线路。每 10 分钟后台读取站点 `/api/status` 的 `data.api_info`；合并顺序为 icestream 默认第一、网站新增线路随后、`https://api.luonew.fun/v1` 始终兜底。网络失败或 502/503/504/530 时同一请求换下一线路；成功线路粘住，失败线路冷却 60 秒；用户取消不重发；非 WeCode provider 不受影响。
4. **轻量**：轻量指调用与安装轻量。文档、PDF、演示、表格、搜图、插件/技能创建器、指南等非核心官方插件默认关闭，用户可在设置中自选开启；浏览器操作保留默认开启。仓库内无视频制作 skill，不删除核心媒体输入/预览能力。打包继续裁剪 sourcemap、测试、示例、文档与非目标平台 native 资源。
5. **品牌**：安装包、exe、窗口、关于页、欢迎/登录页、主要用户可见文案、图标与卸载显示名均为 WeCode。内部包名、协议 scheme、数据目录与既有内部标识保持兼容，不做全仓机械改名。
6. **分发**：正式产物为 `WeCode-3.17.1-win-x64.exe`（NSIS），挂网站下载入口；不以便携 zip 代替。更新元数据与下载入口须指向同一正式包并校验字节/hash。

## 状态所有者与边界

- 登录门禁状态由 UI Root/WelcomeScreen 既有状态机拥有；本版只关闭强制触发，不新增平行登录状态。
- 线路名单、粘性与冷却由模型请求出口的单一 rotator 拥有；网站 `api_info` 是远程名单事实源，内置名单只提供默认与兜底。
- 插件默认启用事实由 official plugin definitions 与 shared 默认名单共同声明，两处必须机械一致。
- 产品身份由 desktop product identity 单一配置拥有，electron-builder 与运行时展示从该身份派生。

## 验收

- 无配置冷启动进入主界面；左下角可打开连接；跳过后仍在主界面。
- 默认 provider 为 WeCode/icestream；模拟 icestream 网络失败或 530 时自动切 api 并成功；网站名单变更后 10 分钟内跟随；取消不重发。
- 默认启用插件仅 browser-use 与内部 node-repl-host；其余非核心插件默认关闭但可开启。
- `pnpm typecheck`、`pnpm lint`、架构检查与相关测试通过；Windows 产物为 NSIS 安装包，文件名、exe、图标、版本均为 WeCode 3.17.1。
- 网站下载入口与 `latest.yml` 指向正式包，下载字节与 hash 复测一致。桌面实机安装/冷启动若无法在本环境验证，必须如实标注。

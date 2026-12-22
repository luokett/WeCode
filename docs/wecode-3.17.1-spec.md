# WeCode 3.17.1 更新规格（wecode 分支）

基线：origin/wecode 65e33cb9（3.16.11）。保留本分支已有的 New API 登录（zgate）、
数据目录、余额/积分换算、品牌改动；不从 main/ZCode 线整包搬运。

## 需求与验收
1. 版本号 3.17.1（根 package.json 及打包产物一致）。
2. 可选登录：冷启动不强制弹登录页；未登录可进主界面；左下角用户区可自选连接
   （已有 onLogin 入口保留）；会话过期不自动弹登录页打断使用，改为可从左下角重连。
   已保存会话仍自动恢复、静默换钥照旧。
3. 线路：默认 https://icestream.cc.cd；网站 /api/status 的 api_info 调节线路名单
   （顺序即优先级），https://api.luonew.fun 永远保留兜底。模型请求与 zgate
   账户请求在网络失败或 502/503/504/530 时同请求轮换下一条；成功线路粘住；
   失败线路冷却 60 秒；用户取消不轮换；非 WeCode 域名不拦截。
   名单后台刷新（10 分钟量级），刷新失败保留旧名单。
4. 轻量（调用与安装轻量，非便携版）：video-shotcraft / video-production
   视频插件从官方插件定义与桌面打包 staging 中去掉；documents/pdf/presentations/
   spreadsheets/image-search/plugin-creator/skill-creator/zcode-guide/visualize
   默认关闭（设置里可开）；仅 browser-use 与 node-repl-host 默认开。
   shared 默认名单与 CLI 定义保持一致。
5. 正式 NSIS 安装包，品牌 WeCode；挂网站下载入口 + latest.yml；
   网站 api_info icestream 第一、api 第二。Windows 实机冷启动本环境无法验证，
   须如实标注。

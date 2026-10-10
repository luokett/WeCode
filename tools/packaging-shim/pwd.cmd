@echo off
REM ============================================================================
REM WeCode Windows 打包辅助（自有文件；官方更新不会碰）
REM
REM 解决的问题：electron-builder 用 `pnpm --workspace-root exec pwd` 探测
REM workspace root，但 Windows 下 pnpm 的 exec 用 Unix shell 执行 pwd，
REM 返回 POSIX 路径（/d/tmp/...）。electron-builder 拿它和 Windows 路径
REM 比较必然失配，于是把 packages/ui 等 workspace 包误判为"包外"，
REM asar 安全检查直接拒绝打包（报 "outside the package to a system or unsafe path"）。
REM
REM 用法：打包前把本目录加入 PATH 前置，让 pwd 返回 Windows 风格路径：
REM   export PATH="/d/tmp/zcode-src/ZCode/tools/packaging-shim:$PATH"
REM   corepack pnpm --filter @zcode/desktop run bundle -- --os win --arch x64
REM ============================================================================
node -e "console.log(process.cwd())"

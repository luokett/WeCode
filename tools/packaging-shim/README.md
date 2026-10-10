# Windows 打包辅助（WeCode 自有）

打包 Windows 安装包时，本机环境有两个坑，与代码无关，在此记录修法。

## 坑 1：workspace root 探测返回 POSIX 路径（已修）

electron-builder 用 `pnpm --workspace-root exec pwd` 探测 workspace root，
但 Windows 下 pnpm 的 `exec` 用 Unix shell 跑 `pwd`，返回 `/d/tmp/...`。
electron-builder 拿它和 Windows 路径比较必然失配，于是把 `packages/ui`
等 workspace 包误判为「包外」，asar 安全检查直接拒绝打包：

```
Cannot copy file [...\desktop\node_modules\@zcode\ui\node_modules\@ai-sdk\gateway\LICENSE]
symlinked to file [...\packages\ui\node_modules\@ai-sdk\gateway\LICENSE]
outside the package to a system or unsafe path
```

**修法**：打包前把本目录加到 PATH 前置，让 `pwd` 返回 Windows 路径：

```bash
export PATH="/d/tmp/zcode-src/ZCode/tools/packaging-shim:$PATH"
```

## 坑 2：winCodeSign / NSIS 工具包解压失败（环境权限，需人工处理）

electron-builder 解压 `winCodeSign` 与 `nsis` 工具包时，包里含 macOS 的
`.dylib` 符号链接，**Windows 非管理员账户无法创建符号链接**：

```
ERROR: Cannot create symbolic link : 客户端没有所需的特权 :
  ...\winCodeSign\...\darwin\10.12\lib\libcrypto.dylib
```

这不影响 Windows 打包所需文件（那些 dylib 是 macOS 用的），但
app-builder 把解压错误视为失败，导致最终 NSIS 安装包生成不了。

**解决方案（任选其一）**：

1. **开启 Windows 开发者模式**（推荐，一劳永逸）
   设置 → 系统 → 开发者选项 → 开发人员模式 = 开
   之后非管理员也能创建符号链接。

2. **用管理员权限运行打包命令**。

3. **直接交付绿色版**：`dist/win-unpacked/` 已经可用（含 WeCode.exe），
   只是没有 NSIS 安装器。压缩该目录即可分发。

## 完整打包命令

```bash
cd /d/tmp/zcode-src/ZCode
export HTTPS_PROXY=http://127.0.0.1:7897 HTTP_PROXY=http://127.0.0.1:7897
export PATH="/d/tmp/zcode-src/ZCode/tools/packaging-shim:$PATH"
corepack pnpm --filter @zcode/desktop run bundle -- --os win --arch x64
```

产物：`packages/desktop/dist/win-unpacked/`（绿色版）、`dist/*.exe`（NSIS 安装包）

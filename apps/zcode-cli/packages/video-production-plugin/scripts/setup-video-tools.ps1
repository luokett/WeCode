# 视频工具链引导式安装（Windows）
#
# 只安装到用户目录 ~/.wecode/video-tools，不修改系统 PATH、不写注册表。
# 默认只打印计划；必须由用户明确同意后，agent 才加 -Yes 执行。
#
#   powershell -ExecutionPolicy Bypass -File setup-video-tools.ps1 -Check
#   powershell -ExecutionPolicy Bypass -File setup-video-tools.ps1 -Yes
param(
  [switch]$Yes,
  [switch]$Check
)

$ErrorActionPreference = "Stop"

$Tools   = Join-Path $env:USERPROFILE ".wecode\video-tools"
$AppDir  = Join-Path $Tools "app"
$BinDir  = Join-Path $Tools "bin"
$NodeDir = Join-Path $Tools "node"
$Config  = Join-Path $Tools "config.json"
$PluginRoot = Split-Path -Parent $PSScriptRoot
$PatchSource = Join-Path $PSScriptRoot "patch-openfilm.mjs"

function Find-CommandPath([string]$name) {
  $cmd = Get-Command $name -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  return $null
}

# --- Node -------------------------------------------------------------------
$systemNode = Find-CommandPath "node"
$systemNpm  = Find-CommandPath "npm"
$nodeOk = $false
$nodeVersion = ""
if ($systemNode) {
  try {
    $nodeVersion = (& $systemNode --version).Trim()
    $nodeOk = ([version]($nodeVersion.TrimStart("v")) -ge [version]"22.18.0")
  } catch {}
}
$needNode = -not $nodeOk

# --- openfilm ---------------------------------------------------------------
$openfilmBin = Join-Path $AppDir "node_modules\openfilm\bin\openfilm.mjs"
$needOpenfilm = -not (Test-Path $openfilmBin)

# --- ffmpeg -----------------------------------------------------------------
$ffmpegCandidates = @(
  (Find-CommandPath "ffmpeg"),
  "D:\VideoTools\ffmpeg\bin\ffmpeg.exe",
  (Join-Path $BinDir "ffmpeg.exe")
) | Where-Object { $_ -and (Test-Path $_) }
$ffmpegPath = $ffmpegCandidates | Select-Object -First 1
$needFfmpeg = -not $ffmpegPath

# --- 浏览器 -----------------------------------------------------------------
$browserCandidates = @(
  "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
  "C:\Program Files\Microsoft\Edge\Application\msedge.exe",
  "C:\Program Files\Google\Chrome\Application\chrome.exe",
  "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path $_ }
$browser = $browserCandidates | Select-Object -First 1

# --- 计划 -------------------------------------------------------------------
$nodePlan = if ($needNode) { "需下载便携 Node 22.18（约 30MB，npmmirror）" } else { "系统 Node $nodeVersion（满足 >=22.18）" }
$ofPlan   = if ($needOpenfilm) { "需安装 openfilm 0.1.7 + playwright-core（约 16MB）" } else { "已安装" }
$ffPlan   = if ($needFfmpeg) { "需安装 ffmpeg-static（约 80MB）" } else { "已有：$ffmpegPath" }
$brPlan   = if ($browser) { "复用系统浏览器：$browser（不下载 Chromium）" } else { "未检测到 Edge/Chrome；首次运行会下载 Chromium 约 114MB" }

Write-Host ""
Write-Host "视频工具链安装计划"
Write-Host "  安装目录 : $Tools"
Write-Host "  Node     : $nodePlan"
Write-Host "  openfilm : $ofPlan"
Write-Host "  ffmpeg   : $ffPlan"
Write-Host "  浏览器   : $brPlan"
Write-Host ""

if ($Check) {
  if ($needNode -or $needOpenfilm -or $needFfmpeg) {
    Write-Host "状态：需要安装。请先向用户列出以上清单并征得同意，再加 -Yes 执行。"
    exit 0
  }
  Write-Host "状态：已就绪。"
  exit 0
}

if (-not $Yes) {
  Write-Host "未执行安装。请先征得用户明确同意，再加 -Yes 运行。"
  exit 2
}

New-Item -ItemType Directory -Force -Path $Tools, $AppDir, $BinDir | Out-Null

# --- 便携 Node ---------------------------------------------------------------
$nodeExe = if ($systemNode -and $nodeOk) { $systemNode } else { Join-Path $NodeDir "node.exe" }
$npmCmd  = if ($systemNpm -and $nodeOk) { $systemNpm }  else { Join-Path $NodeDir "npm.cmd" }

if ($needNode) {
  $zip = Join-Path $env:TEMP "wecode-node-v22.18.0-win-x64.zip"
  $url = "https://npmmirror.com/mirrors/node/v22.18.0/node-v22.18.0-win-x64.zip"
  Write-Host "下载 Node：$url"
  Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing
  Expand-Archive -Path $zip -DestinationPath $Tools -Force
  $extracted = Join-Path $Tools "node-v22.18.0-win-x64"
  if (Test-Path $extracted) { Move-Item $extracted $NodeDir -Force }
  Remove-Item $zip -Force -ErrorAction SilentlyContinue
  if (-not (Test-Path $nodeExe)) { throw "Node 解压失败：$nodeExe 不存在" }
}

# --- openfilm + playwright-core ---------------------------------------------
if ($needOpenfilm) {
  Write-Host "安装 openfilm + playwright-core ..."
  & $npmCmd install --prefix $AppDir --no-audit --no-fund openfilm@0.1.7 playwright-core@1.61.1
  if ($LASTEXITCODE -ne 0) { throw "openfilm 安装失败（npm exit $LASTEXITCODE）" }
}

# --- ffmpeg -----------------------------------------------------------------
if ($needFfmpeg) {
  Write-Host "安装 ffmpeg-static ..."
  & $npmCmd install --prefix $AppDir --no-audit --no-fund ffmpeg-static@5.3.0
  if ($LASTEXITCODE -ne 0) { throw "ffmpeg-static 安装失败（npm exit $LASTEXITCODE）" }
  Push-Location $AppDir
  try { $ff = (& $nodeExe -p "require('ffmpeg-static')").Trim() } finally { Pop-Location }
  if ($ff -and (Test-Path $ff)) {
    Copy-Item $ff (Join-Path $BinDir "ffmpeg.exe") -Force
    $ffmpegPath = Join-Path $BinDir "ffmpeg.exe"
  } else {
    throw "ffmpeg-static 已安装但找不到二进制；请手动安装 ffmpeg"
  }
}

# --- 启动器与配置 -----------------------------------------------------------
Copy-Item $PatchSource (Join-Path $AppDir "patch-openfilm.mjs") -Force

$cmd = @"
@echo off
setlocal
set "TOOLS=%~dp0.."
if exist "%TOOLS%\node\node.exe" (
  "%TOOLS%\node\node.exe" --import "%TOOLS%\app\patch-openfilm.mjs" "%TOOLS%\app\node_modules\openfilm\bin\openfilm.mjs" %*
) else (
  node --import "%TOOLS%\app\patch-openfilm.mjs" "%TOOLS%\app\node_modules\openfilm\bin\openfilm.mjs" %*
)
"@
Set-Content -Path (Join-Path $BinDir "openfilm.cmd") -Value $cmd -Encoding ASCII

$config = @{
  node = $nodeExe
  npm = $npmCmd
  ffmpeg = $ffmpegPath
  chromium = $browser
  openfilm = $openfilmBin
  installedAt = (Get-Date).ToString("o")
}
$config | ConvertTo-Json | Set-Content -Path $Config -Encoding UTF8

Write-Host ""
Write-Host "安装完成。"
Write-Host "  openfilm 启动器 : $(Join-Path $BinDir 'openfilm.cmd')"
Write-Host "  ffmpeg          : $ffmpegPath"
Write-Host "  浏览器          : $(if ($browser) { $browser } else { '未检测到，首次运行按需下载 Chromium' })"
Write-Host ""
Write-Host "验证："
& (Join-Path $BinDir "openfilm.cmd") --version

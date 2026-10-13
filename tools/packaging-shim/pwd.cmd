@echo off
REM electron-builder workspace-root probe shim (WeCode-owned file).
REM electron-builder runs: pnpm --workspace-root exec pwd
REM Under Git Bash that resolves to Git pwd.exe, which prints a POSIX path
REM (/d/...). electron-builder compares it against Windows paths and fails to
REM detect the workspace root; without it every file whose real path sits under
REM D:\tmp is rejected, because the asar denylist
REM contains /tmp and on this drive path.resolve("/tmp") is exactly
REM D:\tmp, the project's parent directory.
REM Printing the native Windows cwd keeps the workspace exemption working.
cd

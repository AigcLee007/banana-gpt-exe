@echo off
setlocal
chcp 65001 >nul
set "PREVIEW_ROOT=%~dp0..\..\output\workbench\r107-pack"
set "PREVIEW_EXE=%PREVIEW_ROOT%\win-unpacked\艾特智绘.exe"
if not exist "%PREVIEW_EXE%" (
  echo Missing the Windows workbench preview. See docs/workbench-s0.md.
  exit /b 1
)
if not exist "%PREVIEW_ROOT%\win-unpacked\resources\app.asar" exit /b 1
if /i "%~1"=="--check" exit /b 0
set "VITE_DEV_SERVER_URL="
set "AITTCO_WORKBENCH=1"
set "ELECTRON_RUN_AS_NODE="
start "" "%PREVIEW_EXE%" "--user-data-dir=%PREVIEW_ROOT%\preview-profile"

@echo off
setlocal
cd /d "%~dp0"
if not exist ".tools\node\node.exe" (
  echo Project tools are not installed. Run INSTALL.bat first.
  pause
  exit /b 1
)
if not exist "node_modules" (
  echo Dependencies are missing. Run INSTALL.bat first.
  pause
  exit /b 1
)
set "PATH=%CD%\.tools\node;%CD%\.tools\ffmpeg\bin;%PATH%"
echo Starting UltraFast...
echo Website: http://localhost:3000
echo API:     http://localhost:4100/health
echo Keep this window open while using the app.
".tools\node\npm.cmd" run dev
pause

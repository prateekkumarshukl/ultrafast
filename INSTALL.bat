@echo off
setlocal
cd /d "%~dp0"
echo ================================================
echo   UltraFast 8K Downloader - One-time Installer
echo ================================================
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\install-windows.ps1"
if errorlevel 1 (
  echo.
  echo Installation failed. Read the error above.
  pause
  exit /b 1
)
echo.
echo Setup finished. You can now run START.bat.
pause

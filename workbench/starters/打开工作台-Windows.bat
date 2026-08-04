@echo off
chcp 65001 >nul
rem 双击这个文件就能打开工作台。用完直接关掉这个黑窗口。
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   这个工作台需要先装 Node.js（免费，装一次就行）
  echo.
  echo   1. 打开 https://nodejs.org
  echo   2. 下载左边那个 LTS 版本，一路下一步装完
  echo   3. 回来再双击一次这个文件
  echo.
  pause
  exit /b 1
)

node "系统文件\server.js"
echo.
echo   工作台已关闭。
pause

@echo off
title INFINITE DREAMS - build installer
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Download the LTS version from https://nodejs.org and run this file again.
  pause
  exit /b 1
)
if not exist node_modules\electron-builder (
  echo Installing dependencies - only the first time, needs internet...
  call npm install
  if errorlevel 1 (
    echo npm install failed. Check your internet connection and try again.
    pause
    exit /b 1
  )
)
echo Building the Windows installer. The first time this downloads build tools (internet needed)...
call npm run dist
if errorlevel 1 (
  echo Installer build failed. Copy the text above and send it to Claude.
  pause
  exit /b 1
)
echo.
echo Done! Your files are in the "release" folder:
echo   INFINITE-DREAMS-Setup-1.0.0.exe    - installer (Start menu + desktop shortcut)
echo   INFINITE-DREAMS-Portable-1.0.0.exe - runs without installing
start "" "%~dp0release"
pause

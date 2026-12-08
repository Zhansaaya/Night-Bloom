@echo off
title INFINITE DREAMS - desktop app
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Download the LTS version from https://nodejs.org and run this file again.
  pause
  exit /b 1
)
if not exist node_modules\electron (
  echo Installing dependencies - only the first time, needs internet...
  call npm install
  if errorlevel 1 (
    echo npm install failed. Check your internet connection and try again.
    pause
    exit /b 1
  )
)
echo Building INFINITE DREAMS...
call npx vite build
if errorlevel 1 (
  echo Build failed. Copy the text above and send it to Claude.
  pause
  exit /b 1
)
echo Starting the app. This window closes when you close INFINITE DREAMS.
call npx electron .

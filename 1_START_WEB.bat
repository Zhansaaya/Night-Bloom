@echo off
title INFINITE DREAMS - web
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Download the LTS version from https://nodejs.org and run this file again.
  pause
  exit /b 1
)
if not exist node_modules\vite (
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
echo.
echo INFINITE DREAMS is running at http://localhost:4173
echo Keep this window open. Close it to stop.
call npx vite preview --open
pause

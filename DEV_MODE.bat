@echo off
title INFINITE DREAMS - developer mode
cd /d "%~dp0"
if not exist node_modules\vite call npm install
echo Developer mode: the page reloads automatically when you edit the code.
call npm run dev
pause

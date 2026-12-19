@echo off
title NextED Application Desk
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org
  start "" https://nodejs.org/en/download
  pause
  exit /b
)
if not exist "node_modules\pg" call npm install --no-audit --no-fund
call npm run dev
pause

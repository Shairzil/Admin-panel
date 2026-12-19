@echo off
title Reset database for NextED Application Desk
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install it from https://nodejs.org first.
  pause
  exit /b
)
if not exist "node_modules\pg" (
  echo Installing database driver ^(first time only^)...
  call npm install --no-audit --no-fund
)
node reset-database.js
pause

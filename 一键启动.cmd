@echo off
setlocal
cd /d "%~dp0" || exit /b 1
where npm.cmd >nul 2>&1
if errorlevel 1 (
  echo Install Node.js 24 or newer for Windows x64, then reopen this file.
  echo https://nodejs.org/
  pause
  exit /b 1
)
call npm.cmd start
if errorlevel 1 (
  echo Build or startup failed. See README.md for troubleshooting.
  pause
  exit /b 1
)
endlocal

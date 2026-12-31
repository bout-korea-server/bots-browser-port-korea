@echo off
setlocal
cd /d "%~dp0"
set "NEED_NPM_CI=0"
if not exist "node_modules\three\package.json" set "NEED_NPM_CI=1"
if not exist "node_modules\mysql2\package.json" set "NEED_NPM_CI=1"
if not exist "node_modules\node-datachannel\package.json" set "NEED_NPM_CI=1"
if "%NEED_NPM_CI%"=="1" (
  call npm ci --ignore-scripts
  if errorlevel 1 exit /b 1
)
call npm start

@echo off
setlocal
cd /d "%~dp0"
set "NEED_NPM_CI=0"
if not exist "web\node_modules\three\package.json" set "NEED_NPM_CI=1"
if not exist "web\node_modules\mysql2\package.json" set "NEED_NPM_CI=1"
if not exist "web\node_modules\node-datachannel\package.json" set "NEED_NPM_CI=1"
if "%NEED_NPM_CI%"=="1" (
  call npm --prefix web ci --ignore-scripts
  if errorlevel 1 goto :failed
)
python runtime\server-stack.py --with-web --public
if errorlevel 1 goto :failed
exit /b 0

:failed
set "START_EXIT=%errorlevel%"
echo.
echo BOTS Public Mode could not start. See the error above.
pause
exit /b %START_EXIT%

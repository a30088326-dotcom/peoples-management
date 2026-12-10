@echo off
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
 echo Install Node.js and reopen this file.
 pause
 exit /b 1
)
node "%~dp0backend\local-tools\start-restored-local.cjs"
if errorlevel 1 (
 pause
 exit /b 1
)
start "" "http://127.0.0.1:5175"
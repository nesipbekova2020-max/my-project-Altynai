@echo off
chcp 65001 >nul
cd /d "%~dp0"
start "" /min cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:3000"
set "NODE=runtime\node.exe"
if not exist "%NODE%" set "NODE=node"
"%NODE%" server\server.js
pause

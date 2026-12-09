@echo off
setlocal
set "PYTHONUTF8=1"
call "%~dp0launch.cmd" --mcp-setup %*
if errorlevel 1 exit /b %errorlevel%
pause

@echo off
setlocal EnableExtensions
chcp 65001 >nul
cd /d "%~dp0"
title FamilyTree — запуск

echo.
echo ========================================
echo   FamilyTree — установка и запуск
echo ========================================
echo При первом запуске установка может занять несколько минут.
if /i not "%~1"=="--mcp-setup" echo Окно нужно оставить открытым, пока работает приложение.
echo.

call :find_python
if defined PYTHON_MODE goto :run_app

where winget >nul 2>nul
if errorlevel 1 goto :python_missing

echo Python 3.12+ не найден. Устанавливаю его через Windows Package Manager...
winget install --id Python.Python.3.12 --exact --scope user --accept-source-agreements --accept-package-agreements
if errorlevel 1 goto :python_install_failed

if exist "%LOCALAPPDATA%\Programs\Python\Python312\python.exe" (
    set "PYTHON_MODE=local"
    set "PYTHON_EXE=%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
)
if not defined PYTHON_MODE call :find_python
if not defined PYTHON_MODE goto :python_install_failed

:run_app
if /i "%~1"=="--mcp-setup" (
    echo Подготавливаю подключение FamilyTree MCP...
) else (
    echo Запускаю установку зависимостей и приложение...
)
if /i "%PYTHON_MODE%"=="launcher" goto :run_launcher
if /i "%PYTHON_MODE%"=="python" goto :run_python
if /i "%PYTHON_MODE%"=="local" goto :run_local
goto :failed

:run_launcher
py -3.12 scripts\launch.py %*
set "exitcode=%errorlevel%"
goto :app_finished

:run_python
python scripts\launch.py %*
set "exitcode=%errorlevel%"
goto :app_finished

:run_local
"%PYTHON_EXE%" scripts\launch.py %*
set "exitcode=%errorlevel%"

:app_finished
if not "%exitcode%"=="0" (
    echo.
    echo FamilyTree остановился с ошибкой ^(%exitcode%^). Причина указана выше.
    echo Скопируйте текст ошибки, если понадобится помощь.
    pause
)
exit /b %exitcode%

:find_python
set "PYTHON_MODE="
py -3.12 -c "import sys; raise SystemExit(sys.version_info < (3, 12))" >nul 2>nul
if not errorlevel 1 set "PYTHON_MODE=launcher"
if defined PYTHON_MODE exit /b 0

python -c "import sys; raise SystemExit(sys.version_info < (3, 12))" >nul 2>nul
if not errorlevel 1 set "PYTHON_MODE=python"
exit /b 0

:python_missing
echo.
echo Не найден Python 3.12+, и winget недоступен.
echo Установите Python с https://www.python.org/downloads/ и снова откройте launch.cmd.
goto :failed

:python_install_failed
echo.
echo Не удалось установить или найти Python 3.12.
echo Проверьте вывод winget выше. При необходимости установите Python с https://www.python.org/downloads/.
goto :failed

:failed
pause
exit /b 1

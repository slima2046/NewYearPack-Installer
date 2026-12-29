@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js LTS from https://nodejs.org & pause & exit /b 1)
call npm install
call node make-manifest.js
if errorlevel 1 (pause & exit /b 1)
if errorlevel 1 goto fail
call npm run dist
if not errorlevel 1 goto ok
echo Retrying through mirror...
set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
set ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
call npm run dist
if errorlevel 1 goto fail
:ok
echo.
echo DONE: dist\NewYearPack-Installer.exe
explorer "%~dp0dist"
pause
exit /b 0
:fail
echo.
echo BUILD FAILED. Copy the text above and send it.
pause
exit /b 1

@echo off
cd /d "%~dp0"
call npm install
call node make-manifest.js
if errorlevel 1 (pause & exit /b 1)
if exist node_modules\electron\dist\electron.exe goto run
set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
call node node_modules\electron\install.js
if exist node_modules\electron\dist\electron.exe goto run
if not exist node_modules\electron\dist mkdir node_modules\electron\dist
for /r "%LOCALAPPDATA%\electron\Cache" %%f in (electron-v33*-win32-x64.zip) do tar -xf "%%f" -C node_modules\electron\dist
<nul set /p "=electron.exe">node_modules\electron\path.txt
:run
call npm start
pause

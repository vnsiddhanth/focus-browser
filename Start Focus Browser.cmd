@echo off
rem Builds (if needed) and launches Focus Browser in development mode.
rem Works on PCs with Smart App Control on, because it runs the signed Electron binary.
cd /d "%~dp0"
if not exist node_modules (
  echo Installing dependencies...
  call npm install --no-audit --no-fund || exit /b 1
  call node node_modules\electron\install.js || exit /b 1
)
call node scripts\build-main.mjs || exit /b 1
call npx vite build || exit /b 1
rem A Start-menu shortcut with our app ID makes Windows show the Focus Browser
rem icon on the taskbar instead of the Electron logo (see scripts\make-shortcut.cjs).
if not exist "%APPDATA%\Microsoft\Windows\Start Menu\Programs\Focus Browser.lnk" call "%~dp0node_modules\electron\dist\electron.exe" scripts\make-shortcut.cjs
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."

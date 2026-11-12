@echo off
rem Fetch the pinned upstream Chromium revision for Focus Browser.
rem The pinned tag lives in CHROMIUM_VERSION at the repo root.
rem Usage (from cmd.exe):  scripts\win\sync_chromium.cmd [--with-hooks]

setlocal EnableExtensions
call "%~dp0env.cmd"

set /p CHROMIUM_TAG=<"%FOCUS_REPO%\CHROMIUM_VERSION"
if "%CHROMIUM_TAG%"=="" (
  echo ERROR: CHROMIUM_VERSION is empty.
  exit /b 1
)

if not exist "%FOCUS_CHROMIUM_ROOT%" mkdir "%FOCUS_CHROMIUM_ROOT%"
cd /d "%FOCUS_CHROMIUM_ROOT%" || exit /b 1

rem Bootstrap depot_tools (downloads its bundled Python/Git on first run).
call gclient --version || exit /b 1

rem Write .gclient pinned to the release tag. Unmanaged so local branches survive.
> .gclient (
  echo solutions = [
  echo   {
  echo     "name": "src",
  echo     "url": "https://chromium.googlesource.com/chromium/src.git@refs/tags/%CHROMIUM_TAG%",
  echo     "managed": False,
  echo     "custom_deps": {},
  echo     "custom_vars": {"checkout_pgo_profiles": False},
  echo   },
  echo ]
  echo target_os = ["win"]
)

set "HOOKS=--nohooks"
if /i "%~1"=="--with-hooks" set "HOOKS="

echo Syncing Chromium %CHROMIUM_TAG% into %FOCUS_CHROMIUM_ROOT% ...
call gclient sync %HOOKS% --no-history -D --with_tags -j 8
if errorlevel 1 (
  echo ERROR: gclient sync failed. Re-run this script; gclient resumes where it stopped.
  exit /b 1
)

rem Link the Focus overlay into the Chromium tree as //focus.
if not exist "%FOCUS_CHROMIUM_ROOT%\src\focus" (
  mklink /J "%FOCUS_CHROMIUM_ROOT%\src\focus" "%FOCUS_REPO%"
)

rem Apply the documented upstream patches (idempotent).
call python3 "%FOCUS_REPO%\scripts\apply_patches.py" "%FOCUS_CHROMIUM_ROOT%\src" || exit /b 1

echo Done. Next: install Visual Studio 2026 + Windows SDK, then run
echo   scripts\win\sync_chromium.cmd --with-hooks
endlocal

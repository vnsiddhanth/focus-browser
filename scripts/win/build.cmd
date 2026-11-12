@echo off
rem Build Chromium + //focus.
rem Usage (from cmd.exe):  scripts\win\build.cmd [Debug^|Release] [target ...]
rem Default config: Debug. Default target: chrome.

setlocal EnableExtensions
call "%~dp0env.cmd"

set "CONFIG=%~1"
if "%CONFIG%"=="" set "CONFIG=Debug"
if /i not "%CONFIG%"=="Debug" if /i not "%CONFIG%"=="Release" (
  echo ERROR: config must be Debug or Release, got "%CONFIG%".
  exit /b 1
)
shift

set "TARGETS="
:collect
if "%~1"=="" goto collected
set "TARGETS=%TARGETS% %~1"
shift
goto collect
:collected
if "%TARGETS%"=="" set "TARGETS=chrome"

set "SRC=%FOCUS_CHROMIUM_ROOT%\src"
if not exist "%SRC%\focus" (
  echo ERROR: %SRC%\focus is missing. Run scripts\win\sync_chromium.cmd first.
  exit /b 1
)
cd /d "%SRC%" || exit /b 1

set "OUT=out\%CONFIG%"
if /i "%CONFIG%"=="Debug" (set "ARGS_FILE=debug.gn") else (set "ARGS_FILE=release.gn")

rem args.gn only imports the checked-in file, so build settings stay under review.
if not exist "%OUT%" mkdir "%OUT%"
> "%OUT%\args.gn" echo import("//focus/build/args/%ARGS_FILE%")

call gn gen "%OUT%" || exit /b 1
call autoninja -C "%OUT%" %TARGETS%
exit /b %ERRORLEVEL%

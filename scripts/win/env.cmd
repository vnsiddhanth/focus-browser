@echo off
rem Focus Browser - developer environment for Chromium builds on Windows.
rem Usage (from cmd.exe):  call C:\src\focus-browser\scripts\win\env.cmd
rem Paths can be overridden before calling this script.

if not defined FOCUS_DEPOT_TOOLS set "FOCUS_DEPOT_TOOLS=D:\src\depot_tools"
if not defined FOCUS_CHROMIUM_ROOT set "FOCUS_CHROMIUM_ROOT=D:\src\chromium"
if not defined FOCUS_REPO set "FOCUS_REPO=%~dp0..\.."

rem depot_tools must be first on PATH (ahead of any system Python / Git).
set "PATH=%FOCUS_DEPOT_TOOLS%;%PATH%"

rem Use the locally installed Visual Studio, not Google's internal toolchain.
set DEPOT_TOOLS_WIN_TOOLCHAIN=0

rem Keep depot_tools from auto-updating mid-build; scripts update it explicitly.
set DEPOT_TOOLS_UPDATE=1

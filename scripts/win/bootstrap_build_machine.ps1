<#
.SYNOPSIS
  One-time setup of a Windows build machine for Focus Browser, after Visual
  Studio 2026 and the Windows SDK have been installed (installing them needs
  admin rights and is done by hand; see docs/CHROMIUM_INTEGRATION.md).

  Steps:
    1. Run the preflight check (stops on failure unless -SkipPreflight).
    2. Set Chromium's required global git configuration.
    3. Clone depot_tools, if it isn't already present.
    4. Run sync_chromium.cmd --with-hooks, which fetches the pinned Chromium,
       runs its hooks and links this repo as //focus.

.PARAMETER SrcRoot
  Parent directory for depot_tools and the chromium checkout.
#>
param(
  [string]$SrcRoot = 'D:\src',
  [switch]$SkipPreflight
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$depotTools = Join-Path $SrcRoot 'depot_tools'
$chromiumRoot = Join-Path $SrcRoot 'chromium'

git config --global core.autocrlf false
git config --global core.filemode false
git config --global core.longpaths true
git config --global branch.autosetuprebase always

if (-not $SkipPreflight) {
  & (Join-Path $PSScriptRoot 'check_build_machine.ps1') -ChromiumRoot $chromiumRoot
  if ($LASTEXITCODE -ne 0) { throw 'Preflight failed. Fix the FAIL items above and re-run.' }
}

if (-not (Test-Path (Join-Path $depotTools 'gclient.bat'))) {
  New-Item -ItemType Directory -Force $SrcRoot | Out-Null
  git clone https://chromium.googlesource.com/chromium/tools/depot_tools.git $depotTools
  if ($LASTEXITCODE -ne 0) { throw 'depot_tools clone failed' }
}

# gclient must run from cmd.exe, not PowerShell.
$env:FOCUS_DEPOT_TOOLS = $depotTools
$env:FOCUS_CHROMIUM_ROOT = $chromiumRoot
$env:FOCUS_REPO = $repo
& cmd.exe /d /c "`"$(Join-Path $PSScriptRoot 'sync_chromium.cmd')`" --with-hooks"
if ($LASTEXITCODE -ne 0) { throw "sync_chromium.cmd failed with exit code $LASTEXITCODE" }

Write-Output "Bootstrap complete. Chromium is at $chromiumRoot\src, linked to //focus."
Write-Output "Next, from cmd.exe: $repo\scripts\win\build.cmd Debug"

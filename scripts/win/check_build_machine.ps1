<#
.SYNOPSIS
  Read-only preflight check that a Windows machine can build Focus Browser
  (Chromium M157). It changes nothing. Exits 0 when every required check
  passes and 1 otherwise.

.PARAMETER ChromiumRoot
  Directory that will hold the Chromium checkout (its drive needs >= 100 GB free).
#>
param(
  [string]$ChromiumRoot = 'D:\src\chromium'
)

$ErrorActionPreference = 'Stop'
$results = New-Object System.Collections.Generic.List[object]

function Add-Result([string]$Check, [string]$Level, [string]$Detail) {
  # Level: PASS | WARN | FAIL
  $results.Add([pscustomobject]@{ Check = $Check; Result = $Level; Detail = $Detail })
}

# --- Hardware --------------------------------------------------------------
$ramGb = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB, 1)
if ($ramGb -ge 32)     { Add-Result 'RAM' 'PASS' "$ramGb GB" }
elseif ($ramGb -ge 16) { Add-Result 'RAM' 'WARN' "$ramGb GB (works; 32-64 GB recommended for practical build times)" }
else                   { Add-Result 'RAM' 'FAIL' "$ramGb GB (upstream minimum 8 GB, 16 GB+ highly recommended; linking will thrash)" }

$threads = (Get-CimInstance Win32_Processor | Measure-Object NumberOfLogicalProcessors -Sum).Sum
if ($threads -ge 16) { Add-Result 'CPU threads' 'PASS' "$threads" }
else                 { Add-Result 'CPU threads' 'WARN' "$threads (full builds will take many hours)" }

if (-not [Environment]::Is64BitOperatingSystem) { Add-Result 'OS' 'FAIL' 'x64 Windows required' }
else { Add-Result 'OS' 'PASS' ((Get-CimInstance Win32_OperatingSystem).Caption) }

# --- Disk ------------------------------------------------------------------
$qualifier = Split-Path -Qualifier $ChromiumRoot
$vol = Get-Volume -DriveLetter $qualifier.TrimEnd(':') -ErrorAction SilentlyContinue
if (-not $vol) {
  Add-Result 'Disk' 'FAIL' "Drive $qualifier not found"
} else {
  $freeGb = [math]::Round($vol.SizeRemaining / 1GB)
  if ($vol.FileSystemType -ne 'NTFS') { Add-Result 'Disk filesystem' 'FAIL' "$qualifier is $($vol.FileSystemType); NTFS required" }
  else { Add-Result 'Disk filesystem' 'PASS' 'NTFS' }
  if ($freeGb -ge 250)     { Add-Result 'Disk free' 'PASS' "$freeGb GB on $qualifier" }
  elseif ($freeGb -ge 100) { Add-Result 'Disk free' 'WARN' "$freeGb GB on $qualifier (100 GB minimum; Debug + Release outputs need ~250 GB)" }
  else                     { Add-Result 'Disk free' 'FAIL' "$freeGb GB on $qualifier (need >= 100 GB)" }
}

# --- Code integrity policy -------------------------------------------------
# Smart App Control blocks unsigned tools (cipd, clang, siso) and unsigned dev builds.
$sac = (Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy' -ErrorAction SilentlyContinue).VerifiedAndReputablePolicyState
switch ($sac) {
  1       { Add-Result 'Smart App Control' 'FAIL' 'Enforcing: blocks depot_tools cipd and unsigned build outputs' }
  2       { Add-Result 'Smart App Control' 'WARN' 'Evaluation mode: may switch to enforcing' }
  default { Add-Result 'Smart App Control' 'PASS' 'Off' }
}

# --- Visual Studio 2026 ----------------------------------------------------
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
if (-not (Test-Path $vswhere)) {
  Add-Result 'Visual Studio 2026' 'FAIL' 'Not installed (vswhere.exe missing)'
} else {
  $vs = & $vswhere -products * -version '[18.0,19.0)' -requires Microsoft.VisualStudio.Workload.NativeDesktop -format json | ConvertFrom-Json
  if (-not $vs) {
    Add-Result 'Visual Studio 2026' 'FAIL' 'No VS 18.x with the Desktop development with C++ workload'
  } else {
    $inst = $vs | Select-Object -First 1
    Add-Result 'Visual Studio 2026' 'PASS' "$($inst.displayName) $($inst.installationVersion)"
    $atl = & $vswhere -products * -version '[18.0,19.0)' -requires Microsoft.VisualStudio.Component.VC.ATLMFC -format json | ConvertFrom-Json
    if ($atl) { Add-Result 'MFC/ATL component' 'PASS' 'Present' }
    else      { Add-Result 'MFC/ATL component' 'FAIL' 'Add Microsoft.VisualStudio.Component.VC.ATLMFC' }
  }
}

# --- Windows SDK + debuggers -----------------------------------------------
$kits = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits\10'
$requiredSdk = '10.0.28000.0'
if (Test-Path (Join-Path $kits "Include\$requiredSdk")) { Add-Result 'Windows SDK' 'PASS' $requiredSdk }
else { Add-Result 'Windows SDK' 'FAIL' "Include\$requiredSdk not found (need SDK 10.0.28000.2270)" }

$cdb = Join-Path $kits 'Debuggers\x64\cdb.exe'
if (Test-Path $cdb) { Add-Result 'SDK Debugging Tools' 'PASS' (Get-Item $cdb).VersionInfo.ProductVersion }
else { Add-Result 'SDK Debugging Tools' 'FAIL' 'Debuggers\x64 missing (enable "Debugging Tools for Windows" in the SDK installer)' }

# --- Git -------------------------------------------------------------------
$git = Get-Command git -ErrorAction SilentlyContinue
if (-not $git) {
  Add-Result 'Git' 'FAIL' 'Git for Windows not on PATH'
} else {
  Add-Result 'Git' 'PASS' ((& git --version) -join '')
  $expected = @{ 'core.autocrlf' = 'false'; 'core.filemode' = 'false'; 'core.longpaths' = 'true'; 'branch.autosetuprebase' = 'always' }
  foreach ($k in $expected.Keys) {
    $v = (& git config --global --get $k) 2>$null
    if ($v -eq $expected[$k]) { Add-Result "git $k" 'PASS' $v }
    else { Add-Result "git $k" 'FAIL' "is '$v', expected '$($expected[$k])'" }
  }
}

# --- Python App Execution Aliases ------------------------------------------
$aliases = Get-ChildItem (Join-Path $env:LOCALAPPDATA 'Microsoft\WindowsApps') -Filter 'python*.exe' -ErrorAction SilentlyContinue
if ($aliases) { Add-Result 'Python app aliases' 'FAIL' 'Disable python.exe/python3.exe in Settings > Apps > App execution aliases' }
else { Add-Result 'Python app aliases' 'PASS' 'None' }

# --- depot_tools -------------------------------------------------------------
$dt = if ($env:FOCUS_DEPOT_TOOLS) { $env:FOCUS_DEPOT_TOOLS } else { 'D:\src\depot_tools' }
if (Test-Path (Join-Path $dt 'gclient.bat')) { Add-Result 'depot_tools' 'PASS' $dt }
else { Add-Result 'depot_tools' 'WARN' "Not found at $dt (bootstrap_build_machine.ps1 installs it)" }

$results | Format-Table -AutoSize -Wrap | Out-String -Width 200 | Write-Output
$failed = @($results | Where-Object Result -eq 'FAIL').Count
if ($failed -gt 0) { Write-Output "$failed required check(s) failed."; exit 1 }
Write-Output 'All required checks passed.'
exit 0

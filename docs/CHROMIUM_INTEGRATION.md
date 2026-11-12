# Chromium Integration

This document is the single source of truth for:

1. How to obtain and build the pinned Chromium.
2. How the `//focus` overlay attaches to it.
3. **Every modification to upstream Chromium.** A patch that isn't listed here must not exist.

## Upstream pin

- `CHROMIUM_VERSION` holds the release tag (currently `157.0.8103.79`, M157 Stable).
- Rebase policy:
  - Move to every new Stable milestone (4-week cadence).
  - Apply upstream security point releases within 72 hours.
  - A rebase is complete only when the baseline build and all Focus tests pass on the new tag.

## Building

### Requirements (from upstream `docs/windows_build_instructions.md`, checked 2026-11-12)

- Windows 10/11 x64, ≥ 8 GB RAM (**16 GB+ strongly recommended**), ≥ 100 GB free on an NTFS SSD.
- Visual Studio 2026 (≥ 18.0.0) with the *Desktop development with C++* workload and *MFC/ATL support*:
  ```
  --add Microsoft.VisualStudio.Workload.NativeDesktop --add Microsoft.VisualStudio.Component.VC.ATLMFC --includeRecommended
  ```
- Windows 11 SDK 10.0.28000.2270, plus *Debugging Tools for Windows* ≥ 10.0.26100.3323. Install them from "Apps → Windows Software Development Kit → Modify".
- Git for Windows with these settings: `core.autocrlf false`, `core.filemode false`, `core.longpaths true`, `branch.autosetuprebase always`.
- Disable the Windows *App Execution Aliases* for `python.exe` / `python3.exe`.
- Recommended: exclude `D:\src\chromium` from Defender real-time scanning and from search indexing. The user must make this change; tooling never changes security settings.

### Build machine

Development builds run on a dedicated Windows build machine, not on developer laptops. This decision was made on 2026-11-12, after the original laptop failed preflight: 7.7 GB RAM, and Smart App Control enforcing.

| | Minimum | Recommended |
|---|---|---|
| CPU | 16 threads | 32+ vCPU |
| RAM | 16 GB | 64 GB |
| Disk | 250 GB NTFS SSD | 1 TB NVMe |
| OS | Windows 10/11 or Windows Server 2022/2025 x64 | — |
| Smart App Control | **Off** (machines that never had it on, or Windows Server, which doesn't have it) | — |

Cloud VMs fit this profile, for example a general-purpose 32-vCPU Windows VM with a 1 TB premium SSD.

### Steps

1. **Install Visual Studio 2026 and the Windows SDK by hand.** This needs admin rights. The components are listed above.
2. **Run the read-only preflight from PowerShell:**
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\win\check_build_machine.ps1 -ChromiumRoot D:\src\chromium
   ```
3. **Run the one-time bootstrap.** It sets git config, clones depot_tools, syncs the pinned Chromium with hooks, and links `//focus`:
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\win\bootstrap_build_machine.ps1 -SrcRoot D:\src
   ```
4. **Build from `cmd.exe`:**
   ```bat
   scripts\win\build.cmd Debug            & rem builds the chrome target
   scripts\win\build.cmd Debug unit_tests & rem any other targets
   ```
   `build.cmd` writes `out\<Config>\args.gn`. That file only imports `//focus/build/args/<config>.gn`, so every build setting stays version-controlled.

Steps 2–4 can be re-run safely.

`sync_chromium.cmd` does four things:

- Writes an unmanaged `.gclient` pinned to `refs/tags/<CHROMIUM_VERSION>`.
- Runs `gclient sync --no-history`.
- Disables PGO profile download.
- Creates the junction `src\focus` → this repository.

### Build configurations

| Config | Args file | Purpose |
|---|---|---|
| `out\Debug` | `build/args/debug.gn` | Component build, debug, reduced symbols |
| `out\Release` | `build/args/release.gn` | Optimised local build. The official packaging config is defined in M10 (see RELEASE_GUIDE.md) |

`autoninja` selects the build backend (Siso or Ninja) that upstream uses at the pinned revision. GN always generates the `.ninja` files.

## Overlay attachment

Product code lives only under `//focus`. It connects to `//chrome` through the patches listed below.

- Each patch is a file `patches/NNNN-short-description.patch`, generated with `git diff` against the pinned tag.
- `scripts/apply_patches.py` applies them in order. It runs from `sync_chromium.cmd`, is idempotent (already-applied patches are skipped), and stops at the first conflict.
- Every added upstream line is marked `// Focus Browser` (or `# Focus Browser` in GN), so `git grep "Focus Browser"` in `chromium/src` lists every touch point.

### Layout inside the tree

| Target | Role |
|---|---|
| `//focus/browser` | Public headers. Depended on by `//chrome/browser:core` |
| `//focus/browser:impl` | Implementation. Linked through the `//chrome/browser:browser` aggregator, mirroring upstream's header/impl split (e.g. `//chrome/browser/supervised_user:impl`) |
| `//focus:focus_unittests` | Standalone unit-test binary (`//content/test:run_all_unittests`). Listed in the root `gn_all` group |

## Upstream patch register

| # | File(s) | Purpose | Added |
|---|---|---|---|
| 0001 | `BUILD.gn`, `chrome/browser/BUILD.gn`, `chrome/browser/chrome_content_browser_client_navigation_throttles.cc` | Registers `focus::FocusNavigationThrottle` in `CreateAndAddChromeThrottlesForNavigation()`, right after `supervised_user::ClassifyUrlNavigationThrottle`. Adds the `//focus/browser` deps and `//focus:focus_unittests` to `gn_all`. 7 added lines | M1, against 157.0.8103.79 |

**Known gaps:**

- Upstream `checkdeps` (DEPS `include_rules`) would flag the `focus/` include from `chrome/browser`. It is a presubmit tool, not part of the build. Add a `+focus/browser` rule to `chrome/browser/DEPS` only if we start running upstream presubmits.
- `focus/` shows as untracked in the Chromium git checkout.

## Rebasing

1. Change `CHROMIUM_VERSION` and re-run `sync_chromium.cmd`.
2. If a patch fails, apply it with `git apply --3way` inside `chromium/src`, resolve the conflict, and regenerate the patch file with `git diff`.
3. Update the "Added" column above.

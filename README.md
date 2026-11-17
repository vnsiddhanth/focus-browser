# Focus Browser

A privacy-first desktop browser for Windows that helps you control **which** sites you use, **when**, and **for how long**. It includes screen-time analytics, day-by-day website schedules, focus sessions and local content safety. Everything stays on your device.

> Browse with intention. Stay focused. Protect your digital wellbeing. Own your data.

Built on **Electron 45** (Chromium 156), React and TypeScript, with local SQLite storage. See [docs/DECISIONS.md](docs/DECISIONS.md) for why it is Electron and not a Chromium-source build.

## Install

Download the latest **Focus Browser Setup x.y.z.exe** from the repository's **Releases** page and run it. It isn't code-signed yet: on SmartScreen's warning click **More info → Run anyway**. PCs with Smart App Control on block unsigned apps entirely (see [docs/RELEASE_NOTES.md](docs/RELEASE_NOTES.md)).

On first launch the new tab shows a short guide to the toolbar and a one-step setup. **F1** opens the how-to at any time.

## Run it from source

Requirements: Windows 10/11 and Node.js 24+.

```bat
npm install
npm start
```

Or double-click **`Start Focus Browser.cmd`**.

Development mode runs the Electron binary from `node_modules`, which isn't Authenticode-signed. Smart App Control may allow it based on Microsoft's reputation check, or block it (it started blocking it on the original dev PC on 2026-11-16). If it's blocked, use a PC without Smart App Control, or rely on CI.

**Testing under WSL (Smart App Control stays on):** install WSL once (`wsl --install` in an admin terminal, then restart), open Ubuntu and run `bash /mnt/c/src/focus-browser/scripts/wsl-run.sh`. It sets up Node.js and Electron's libraries, copies the project into Linux, and starts the app in a normal window. Add `--e2e` to run the end-to-end test instead. The Windows installer, taskbar icon and Windows notifications can't be tested this way.

### Website category database (optional but recommended)

Without it, the app uses its 758 curated domains. To add about 4.8 million categorised domains from the UT1 lists (CC BY-SA 4.0):

1. Download `https://dsi.ut-capitole.fr/blacklists/download/blacklists.tar.gz` (about 27 MB).
2. Extract it to a folder outside the repo, for example `tar -xzf blacklists.tar.gz -C D:\src\ut1`. Errors about symlinks such as `porn` or `drugs` are harmless.
3. Run `npm run data:ut1 -- D:\src\ut1\blacklists`. This writes `data/generated/domains.db` (about 158 MB, not committed).

See [docs/DECISIONS.md](docs/DECISIONS.md) ADR-005 for the category mapping and licence obligations.

## Test it

```bat
npm test          :: 101 unit tests (engines, database, focus, URLs, domain list, schedule wording)
npm run e2e       :: 21 end-to-end checks inside the real app, with screenshots in out/e2e/
```

## Build the installer

```bat
npm run dist      :: release/Focus Browser Setup <version>.exe (unsigned)
```

On a PC with Smart App Control on, this step fails: electron-builder must run the unsigned installer it just created. CI builds it instead: every push to `main` uploads the installer as a workflow artifact (after testing both the dev and the packaged app), and pushing a `v*` tag publishes a GitHub Release. See [docs/RELEASE_GUIDE.md](docs/RELEASE_GUIDE.md).

## What's in it

| Area | Status |
|---|---|
| Tabs, tab groups (name, colour, collapse), windows, private windows, address bar and search, back/forward/reload/home, find, zoom, print, full screen, context menus, keyboard shortcuts, pin/duplicate/reorder/search tabs, reopen closed tab, session restore | ✅ |
| First-run guide and one-step setup on the new tab; How-to page (F1); toolbar shortcuts (Today, Block, Start focus) and time-on-site chip | ✅ |
| History (search, delete), bookmarks (folders), downloads (progress, pause, cancel), site permissions (camera, mic, location, notifications), pop-up blocking | ✅ |
| Screen time per site and category; today, yesterday, this or last week, last 7 or 30 days, this or last month, custom range; visits, average session, first and last visit, peak hours | ✅ |
| Weekly schedules per website and per category: each day independent, multiple allow and block windows, copy days, templates | ✅ |
| Daily and weekly limits (site, category, total) with 80%/100% notifications | ✅ |
| Temporary access (5/10/15/30/custom minutes, expires automatically) | ✅ |
| Focus sessions (25/45/60/90/custom, pause, breaks), profiles (allowlist or blocklist), recurring schedules, history | ✅ |
| Page-level classification on mixed sites (YouTube, Reddit, unknown sites): each page is categorised from its content (title, channel, platform category, search terms); click the toolbar chip to correct a channel or site | ✅ |
| Content safety: 4.8 M-domain local category list (UT1, CC BY-SA 4.0) + 758 curated, adult self-label detection, SafeSearch enforcement, allowlist, corrections | ✅ |
| On-device image NSFW detection | ❌ Not yet (ADR-004) |
| Extensions, Safe Browsing, DRM video, code signing, auto-update | ❌ Not yet |

## Layout

```
src/main/        Electron main process: windows, tabs, enforcement, tracking, IPC, SQLite
src/main/engine/ Pure, unit-tested engines: hosts, classifier, schedule, policy, tracker, reports
src/preload/     The bridge exposed only to internal focus:// pages
src/renderer/    Toolbar/tab strip (chrome/) and internal pages (app/)
data/            Local domain classification list
chromium-native/ Earlier Chromium-source design (M157 overlay, patch, build scripts), kept for later
docs/            Design docs, decisions, test results
```

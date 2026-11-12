# Focus Browser

A privacy-first desktop browser for Windows that helps you control **which** sites you use, **when**, and **for how long**. It includes screen-time analytics, day-by-day website schedules, focus sessions and local content safety. Everything stays on your device.

> Browse with intention. Stay focused. Protect your digital wellbeing. Own your data.

Built on **Electron 45** (Chromium 156), React and TypeScript, with local SQLite storage. See [docs/DECISIONS.md](docs/DECISIONS.md) for why it is Electron and not a Chromium-source build.

## Run it

Requirements: Windows 10/11 and Node.js 24+.

```bat
npm install
npm start
```

Or double-click **`Start Focus Browser.cmd`**.

On PCs with Windows Smart App Control enabled, only this development mode runs. Unsigned packaged builds are blocked until the app is code-signed.

### Website category database (optional but recommended)

Without it, the app uses its 758 curated domains. To add about 4.8 million categorised domains from the UT1 lists (CC BY-SA 4.0):

1. Download `https://dsi.ut-capitole.fr/blacklists/download/blacklists.tar.gz` (about 27 MB).
2. Extract it to a folder outside the repo, for example `tar -xzf blacklists.tar.gz -C D:\src\ut1`. Errors about symlinks such as `porn` or `drugs` are harmless.
3. Run `npm run data:ut1 -- D:\src\ut1\blacklists`. This writes `data/generated/domains.db` (about 158 MB, not committed).

See [docs/DECISIONS.md](docs/DECISIONS.md) ADR-005 for the category mapping and licence obligations.

## Test it

```bat
npm test          :: 88 unit tests (engines, database, focus, URLs, domain list)
npm run e2e       :: 19 end-to-end checks inside the real app, with screenshots in out/e2e/
```

## Build the installer

```bat
npm run dist      :: release/Focus Browser Setup <version>.exe (unsigned)
```

On a PC with Smart App Control on, this step fails: electron-builder must run the unsigned installer it just created. The GitHub Actions workflow in `.github/workflows/build.yml` builds the installer on a clean Windows runner instead. Without a code-signing certificate, Windows SmartScreen shows an "unknown publisher" warning when the installer runs.

## What's in it

| Area | Status |
|---|---|
| Tabs, windows, private windows, address bar and search, back/forward/reload/home, find, zoom, print, full screen, context menus, keyboard shortcuts, pin/duplicate/reorder/search tabs, reopen closed tab, session restore | ✅ |
| History (search, delete), bookmarks (folders), downloads (progress, pause, cancel), site permissions (camera, mic, location, notifications), pop-up blocking | ✅ |
| Screen time per site and category; today, yesterday, this or last week, last 7 or 30 days, this or last month, custom range; visits, average session, first and last visit, peak hours | ✅ |
| Weekly schedules per website and per category: each day independent, multiple allow and block windows, copy days, templates | ✅ |
| Daily and weekly limits (site, category, total) with 80%/100% notifications | ✅ |
| Temporary access (5/10/15/30/custom minutes, expires automatically) | ✅ |
| Focus sessions (25/45/60/90/custom, pause, breaks), profiles (allowlist or blocklist), recurring schedules, history | ✅ |
| Content safety: 4.8 M-domain local category list (UT1, CC BY-SA 4.0) + 758 curated, adult self-label detection, SafeSearch enforcement, allowlist, corrections | ✅ |
| On-device image NSFW detection | ❌ Not yet (ADR-004) |
| Tab groups, extensions, Safe Browsing, DRM video | ❌ Not yet |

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

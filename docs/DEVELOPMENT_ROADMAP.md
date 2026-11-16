# Development Roadmap

Status values: `done (verified)` · `done` · `in progress` · `not started` · `blocked`. "Verified" means the test or build actually ran; see TESTING.md.

The product is now Electron-based (ADR-001). The Chromium-native plan lives in `chromium-native/` and TECHNICAL_ASSESSMENT.md.

## 3-day delivery (started 2026-11-12)

### Day 1

| Item | Status | Notes |
|---|---|---|
| Electron app scaffold (TypeScript, React, Vite, esbuild) | done (verified) | Builds clean, strict typecheck |
| Browser shell: tabs, windows, private windows, navigation, find, zoom, print, full screen, shortcuts, context menus, session restore | done (verified in e2e) | Tab groups not yet |
| History, bookmarks, downloads, permissions, pop-up blocking | done | Downloads and permission prompts not in automated tests |
| SQLite database, migrations, crash recovery | done (verified) | |
| Classification engine + curated domain list | done (verified) | 758 hand-curated domains plus heuristics; target is 10,000+ from licensed sources |
| Weekly schedule engine (per-day, multiple windows, templates, copy-day) | done (verified) | |
| Blocking: direct, redirect, subdomain, sub-frame, open tabs, restore | done (verified in e2e) | |
| Limits, temporary access, notifications | done (verified for limits/allowances) | Notification display checked manually only |
| Screen-time tracker (focus, idle, media, lock, sleep, midnight, crash) | done (verified) | |
| Focus sessions, profiles, recurring schedules | done (verified) | |
| Content safety: domains, RTA label, titles, SafeSearch | done (verified in e2e) | Image detection deferred (ADR-004) |
| Dashboard, screen-time reports, blocking/schedule UI, focus UI, safety UI, settings, privacy, onboarding | done | Light/dark themes |
| Windows installer | **blocked locally** | Smart App Control blocks unsigned output; CI workflow added, not yet run |

### Day 2

| Item | Status | Notes |
|---|---|---|
| Daylight-saving / time-zone test matrix | done (verified) | `npm run test:tz`; found and fixed a fall-back-hour bug in `nextScheduleChange` |
| Startup instrumentation and benchmark | done (verified) | `npm run perf`; about 0.5 s to a usable new tab. See PERFORMANCE.md |
| Startup optimization (code splitting, deferred cleanup) | done; **no material gain** | Recorded honestly in PERFORMANCE.md |
| App icon (window, taskbar, installer) | done | `build/icon.svg` → `npm run icon` |
| Large-scale categories from the UT1 lists (CC BY-SA 4.0) | done (verified) | 4,796,038 domains in a read-only SQLite file built locally and in CI; attribution in the app. See ADR-005 |

### Day 3–5 (2026-11-13 to 2026-11-16)

| Item | Status | Notes |
|---|---|---|
| UX redesign: plain-language schedules, two-step block form, grouped navigation, Today page, browser frame (shortcuts, time chip, search row) | done (verified in e2e screenshots) | |
| First-run guide + one-step setup on the new tab; How-to page (F1); simplified Content safety | done | Welcome tabs no longer pile up |
| Tab groups (name, colour, collapse, session restore) | done | e2e check added |
| Security audit (M9) and Electron fuses | done | SECURITY.md |
| CI: private GitHub repo, installer artifact, e2e on dev **and** packaged app, Release on `v*` tags | done | RELEASE_GUIDE.md |
| Real-site load check (YouTube, Wikipedia, GitHub) | done (automated, CI) | Google sign-in and Docs still need a person |

### Remaining

- Clean-machine install test of the CI installer (checklist in RELEASE_GUIDE.md).
- Code signing (Azure Trusted Signing or a certificate), then auto-update.
- Database encryption at rest.

## Long-term (from the original specification)

- Chromium-native build (`chromium-native/`): needs a build machine.
- On-device image classification: needs a licensed model and a legally sourced evaluation set.
- Code signing, auto-update, Safe Browsing (commercial Web Risk API), DRM licensing.

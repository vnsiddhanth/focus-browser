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

### Days 2–3 (proposed)

- Run the GitHub Actions workflow to produce the installer, then test it on a PC without Smart App Control.
- Grow the domain list toward 10,000+ from openly licensed sources, with attribution.
- Measure cold start before and after optimisation (lazy page loading, batched writes), and record real numbers.
- Daylight-saving test matrix (`TZ` in CI).
- App icon and branding; tab groups.
- Manual QA pass on real sites (Google login, YouTube, Docs).

## Long-term (from the original specification)

- Chromium-native build (`chromium-native/`): needs a build machine.
- On-device image classification: needs a licensed model and a legally sourced evaluation set.
- Code signing, auto-update, Safe Browsing (commercial Web Risk API), DRM licensing.

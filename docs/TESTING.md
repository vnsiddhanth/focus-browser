# Testing

**Rule:** a test counts as passing only if it was executed. The log below records actual runs and their results.

## Suites

| Suite | Command | What it covers |
|---|---|---|
| Unit (Vitest) | `npm test` | Host normalization, subdomain and eTLD+1 matching, classifier (including false-positive regressions), weekly schedule semantics (the spec's Instagram example, multiple windows, midnight, next-change search), policy precedence (allowances, safety, strict mode, focus allow/blocklists, limits, site vs category rules), activity tracker (focus, idle trimming, media, lock/suspend, midnight split, visits, heartbeats, private), SQLite (migrations, crash recovery from heartbeats, FK cascades, LIKE escaping, deletion), focus service (pause excluded, breaks, restart recovery, recurring schedules), reports and date ranges, address-bar input and SafeSearch rewriting |
| End-to-end, in the real app | `npm run e2e` | Launches the built app with an isolated profile. `*.test` hosts are mapped to a local HTTP server (no internet needed, except the SafeSearch check). Runs 18 checks and writes `report.txt` plus screenshots to `out/e2e/<timestamp>/` |
| Typecheck | `npm run typecheck` | `tsc --noEmit`, strict |

## End-to-end checks

1. The toolbar UI and the new tab page load.
2. An ordinary site loads.
3. Navigating directly to a site blocked by a schedule shows the blocked page (reason `site_schedule`).
4. A subdomain of a blocked site is blocked.
5. A redirect from an allowed site into a blocked site is blocked.
6. Blocked attempts are recorded.
7. An already-open tab is blocked when a rule is switched on.
8. Temporary access lets a blocked site load, and the block returns when access ends.
9. A category schedule blocks a site in that category.
10. Content safety blocks a known adult domain.
11. A page self-labelled as adult (RTA meta tag) is blocked after it loads.
12. A focus session blocks distracting categories.
13. SafeSearch: the Google search request is only ever sent with `safe=active`. This check needs internet access.
14. Screen time is recorded for the focused active tab.
15. History records visits in normal windows.
16. Private windows write no history.
17. Internal pages (dashboard, blocking, focus, new tab) render with real data.
18. Web pages can't access the privileged `focusApi` bridge.

## Known gaps (not yet automated)

- **Idle detection in the e2e test.** The test machine is genuinely idle (Windows reported 1110 s with no input), so check 14 raises the idle threshold. Idle exclusion itself is covered by the tracker unit tests.
- **Daylight-saving transitions** are covered by `src/main/engine/dst.test.ts`, run under four zones with `npm run test:tz`. That covers spring-forward gaps, repeated fall-back hours, a 30-minute DST shift, midnight splits across DST and week ranges. The end-to-end app isn't run under a forced zone.
- **Not exercised:** downloads, the permission prompt and print.
- **Visual QA:** limited to the e2e screenshots.

## Execution log

| Date | Build | Suite | Result |
|---|---|---|---|
| 2026-11-12 | n/a (script) | `chromium-native/scripts/win/check_build_machine.ps1` on the dev laptop | Ran; correctly reported 5 FAILs |
| 2026-11-12 | n/a (script) | `chromium-native/scripts/apply_patches.py` against the M157 reference tree, run twice | Applied 0001, then skipped it as already applied |
| 2026-11-12 | Electron 45.3.1 / Chromium 156.0.8078.96, dev laptop (Win 11 Home) | `npm run typecheck` | Pass (0 errors) |
| 2026-11-12 | same | `npm test` | **82/82 passed**, 9 files |
| 2026-11-12 | same | `npm run e2e`, run 1 | 15/18: screenshot timing, a SafeSearch test bug, idle machine |
| 2026-11-12 | same | `npm run e2e`, run 2 (test fixes) | 17/18: idle machine (diagnosed: window focused, system idle 1110 s) |
| 2026-11-12 | same | `npm run e2e`, run 3 | **18/18 passed** |
| 2026-11-12 | same | `electron-builder --win nsis` | App packaged; the installer step was blocked by Smart App Control (unsigned). Moved to CI |
| 2026-11-12 | same | `npm run test:tz` (New York, London, Lord Howe, Kolkata), first run | **Found a real bug**: on fall-back day `nextScheduleChange` skipped the repeated hour, reporting a block 1 h late |
| 2026-11-12 | same | `npm run test:tz` after the fix (step real minutes, not wall minutes) | **All 4 zones pass** (88 tests in New York, 83 elsewhere; zone-specific tests skip in other zones) |
| 2026-11-12 | same | `npm run e2e` after code splitting, icon and title-bar changes | **18/18 passed** |
| 2026-11-12 | same | `npm run perf` baseline and optimized, 9+9 runs each | See PERFORMANCE.md |
| 2026-11-12 | same | `npm test` with the domain-list tests | **88/88 passed** (plus 9 zone-specific tests skipped outside their zone) |
| 2026-11-12 | same | `npm run e2e` with the UT1 database | 17/18, then 19/19: the run during active PC use couldn't take foreground focus. That check now reports SKIP with the reason instead of failing. Final run **19/19 passed**, including "UT1 list loaded and blocks a list-only adult domain" |
| 2026-11-12 | same | `npm run perf` with the UT1 database | newtab-ready 654 / 484 ms (first / repeat); no measurable change |
| 2026-11-30 | Electron 45.3.1, dev laptop (0.86 GB RAM free; heavy memory pressure) | `npm test` | **120/120 passed** (plus 9 zone-specific tests skipped outside their zone) |
| 2026-11-30 | same | `npm run e2e`, before changes | 22/22 passed (one earlier run timed out at startup under memory pressure) |
| 2026-11-30 | same | `npm run e2e` with the 2G speed test, first version | Timings invalid: Chromium's network emulation doesn't throttle loopback. Replaced with server-side throttling |
| 2026-11-30 | same | `npm run e2e`, final | **22 passed, 1 skipped** (screen-time focus check: user switched apps), 0 failed. 2G test: 19.5 s / 569 KB → 0.73 s / 6 KB on a synthetic ad-heavy page |
| — | — | `chromium-native` focus_unittests | Not run (never compiled) |

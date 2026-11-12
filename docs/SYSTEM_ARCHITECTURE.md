# System Architecture (Electron build)

**Status:** implemented (see DECISIONS.md ADR-001). The Chromium-native architecture is in TECHNICAL_ASSESSMENT.md and `chromium-native/`.

## Processes

```
Main process (Node 24, src/main)
  FocusApp ── FocusDb (node:sqlite) ── Settings ── Classifier ── UsageStore
     │         ActivityTracker ── FocusService ── Notifier
     │         session.webRequest enforcement (normal + private session)
     │         focus:// protocol (serves dist/renderer, strict CSP)
     ├── FocusWindow (BaseWindow)
     │     ├── toolbar WebContentsView  (focus://app/chrome.html, default session)
     │     └── tab WebContentsViews     (sandboxed; normal or in-memory private session)
     └── IPC (src/main/ipc.ts): every handler checks sender origin and validates arguments
Renderers (sandboxed, contextIsolation, no Node)
  focus://app/chrome.html   toolbar + tab strip (React)
  focus://app/app.html#/... dashboard, screen time, blocking, focus, safety, history,
                            bookmarks, downloads, settings, privacy, onboarding, new tab,
                            blocked page, error page (React + Recharts)
  web pages                 the same preload, but it exposes nothing outside focus://app
```

## Core engines (pure TypeScript, unit-tested, no Electron)

| Module | Responsibility |
|---|---|
| `engine/hosts.ts` | URL to canonical host; eTLD+1 (tldts, private registries); subdomain candidates |
| `engine/classifier.ts` | User overrides, then curated list, then page signals, then academic TLDs, then keywords, then "other" |
| `engine/schedule.ts` | Weekly civil-time schedules: per-day modes, multiple windows, block-wins overlap, next-change search |
| `engine/policy.ts` | Single decision function with documented precedence |
| `engine/tracker.ts` | Active-time state machine: focused window + active tab + not idle/locked/suspended; idle trimming; midnight split; visits; heartbeats |
| `engine/reports.ts` | Aggregation (site, category, day, hour) and date ranges |

## Enforcement flow

1. `onBeforeRequest` runs for every main-frame and sub-frame request and every redirect hop.
2. The URL is mapped to a host, the host is classified, and the policy is evaluated against an in-memory snapshot.
3. If blocked: the request is cancelled before it is sent, a `blocked_attempt` is recorded, and the tab loads `focus://app/app.html#/blocked?...`.
4. Open tabs are re-evaluated:
   - every minute (schedules are minute-granular),
   - on any rule, limit or safety change,
   - when an allowance expires (exact timer),
   - when a focus session changes state,
   - on system resume.

## Data

There is one SQLite file per user profile: `%APPDATA%/focus-browser/focus.db`. Schema and retention are described in DATABASE_SCHEMA.md; this build implements the v1 tables in `src/main/db.ts`. Private windows never write segments or history.

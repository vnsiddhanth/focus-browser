# Decision Record

## ADR-001: Electron for the product build; Chromium-native is the long-term plan (2026-11-12)

**Context.** The original specification required building directly from Chromium source and prohibited Electron. Three things made that impossible to deliver now:

- The only available machine has 7.7 GB RAM, below Chromium's 8 GB minimum.
- Windows Smart App Control blocks Chromium's build tools on that machine (see `chromium-native/`).
- There is no budget for a build machine.

The owner asked for a working browser within 3 days.

**Decision.** Build the product on **Electron 45.3.1**, which embeds Chromium 156. The browser shell, blocking engine, screen-time tracker, focus engine, classification and analytics are implemented in TypeScript.

The Chromium-native work is kept, unchanged, in `chromium-native/`. That covers the M157 overlay, the navigation throttle, upstream patch 0001 and the build scripts. It is the path if the project gets build hardware.

**Consequences.**

- *Positive:*
  - It builds and runs on the existing laptop.
  - It is verified by 82 unit tests and an 18-check in-app end-to-end test.
  - The engines are pure TypeScript, unit-tested without Electron, and portable.
- *Negative (stated honestly in the product):*
  - Electron lags Chrome's security patch cadence. The pinned Electron must be updated with each Electron security release.
  - No Google Safe Browsing (malware/phishing) protection.
  - No browser extensions.
  - No Widevine DRM unless a licensed CDM is added. Netflix and similar services won't play.
  - Proprietary codec support depends on Electron's bundled ffmpeg.
- **Describe it as:** an "Electron (Chromium-based) desktop browser". Do not describe it as "built from Chromium source".

## ADR-002: Enforcement via `session.webRequest.onBeforeRequest` (2026-11-12)

Main-frame and sub-frame requests, including every redirect hop, pass through one handler per session (normal and private).

- **Blocked main frames:** the request is cancelled before it is sent, and the tab loads the internal blocked page.
- **Blocked sub-frames:** the request is cancelled.
- **Tabs already open on a site that becomes blocked:** handled by re-evaluating every open tab. This runs on each minute boundary and after any policy change, allowance expiry, focus change or system resume.

This is the Electron equivalent of the `NavigationThrottle` design in `chromium-native/`.

## ADR-003: Local SQLite via Node's built-in `node:sqlite` (2026-11-12)

Electron 45 ships Node 24.22, which includes `node:sqlite` (SQLite 3.53.4). There is no native module to compile, which matters on a machine that can't run unsigned build tools. WAL journal, foreign keys on, versioned migrations via `PRAGMA user_version`.

## ADR-004: Image-based NSFW detection deferred (2026-11-12)

Not in the first release. The UI says so explicitly. Content safety uses three layers:

1. The local domain list.
2. Page self-labels (RTA meta tag).
3. Explicit page titles.

Adding image classification needs:

- A model whose license allows commercial use.
- An evaluation set that is legally sourced. This is a legal gate; see TECHNICAL_ASSESSMENT §7.4.
- Measured accuracy and latency.

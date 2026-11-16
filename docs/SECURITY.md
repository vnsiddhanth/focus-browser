# Security

## Audit of the Electron build (2026-11-16, Milestone 9)

| Area | Finding | Status |
|---|---|---|
| Renderer isolation | Every tab and the toolbar run with `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true`. No `<webview>`. | OK |
| Privileged API | The preload exposes `focusApi` only on `focus://app`. Every IPC handler re-checks that the sender is the main frame of an internal page, and the toolbar-only channels that it comes from a window's toolbar. Arguments are type- and range-checked. | OK |
| Navigation | Web pages can't navigate to, or frame, `focus://` pages. New windows go through `setWindowOpenHandler` (scripted pop-ups blocked by default; only http(s)/focus URLs open). | OK |
| Internal pages | Served with a strict CSP (`script-src 'self'`, `frame-ancestors 'none'`, `form-action 'none'`) and `nosniff`; path traversal outside `dist/renderer` is rejected. | OK |
| Permissions | Request handler denies by default and asks the user; decisions are stored per origin and listed in Settings. `focus://` pages get no device permissions. | OK |
| Packaged app hardening | Electron fuses now set in the installer build: `runAsNode` off, `NODE_OPTIONS` off, `--inspect` flags off, embedded asar integrity on, load app only from asar, cookie encryption (DPAPI) on. | Fixed in this audit |
| Shipped dependencies | `npm audit --omit=dev`: 0 vulnerabilities. CI now fails on high/critical. | OK |
| Build-time dependencies | 6 moderate advisories in electron-builder's dependency tree (`minimatch` ReDoS). Not shipped; only runs on our own inputs at build time. | Accepted |
| Data at rest | The SQLite database is not encrypted (`node:sqlite` has no SQLCipher). It lives in the Windows user profile, protected by account ACLs; cookies are DPAPI-encrypted. BitLocker is recommended for laptops. | Known gap |
| Code signing | Builds are unsigned: SmartScreen warns and Smart App Control blocks them. | Open (see RELEASE_GUIDE.md) |
| Safe Browsing | No malware/phishing list. | Open |
| Patch cadence | Electron must be updated with each Electron security release. | Process |

The end-to-end self-test checks that a web page sees no `focusApi`, and it now also runs against the packaged app in CI.

---

## Original Chromium-native security design

> **Electron build status (2026-11-12, superseded by the audit above):** All tabs run with `sandbox: true`, `contextIsolation: true` and `nodeIntegration: false`. The preload exposes the API only to `focus://app` pages. Every IPC handler checks the sender is the main frame of an internal page and validates its arguments. Internal pages are served with a strict CSP and `frame-ancestors 'none'`. Web pages can't navigate or frame `focus://` URLs. The e2e test verifies that web pages see no `focusApi`. **Known gaps:** no Safe Browsing. Electron must be updated with each Electron security release. Builds are unsigned until a code-signing certificate is obtained.


**Status:** principles approved; audit happens in M9.

## Non-negotiables

1. Chromium's sandbox, site isolation and process model are never weakened. No `--no-sandbox` or `--disable-web-security` path exists in any shipped configuration.
2. **Rule of 2:** untrusted input is never parsed in the browser process by unsafe code. Image pixels go to a sandboxed utility process.
3. Renderers are treated as compromised:
   - Every Mojo method validates its arguments in the browser and calls `mojo::ReportBadMessage` on invalid input.
   - Privileged interfaces are bound only for the expected origins (`chrome://focus*`, the blocked page).
4. The signed classification DB and model files are verified (Ed25519) before use. Their parsers are bounds-checked and fuzzed.
5. Upstream security releases are merged within 72 hours (see CHROMIUM_INTEGRATION.md).

## Data at rest

- The profile directory is protected by Windows user ACLs.
- Columns that encode browsing history may be encrypted with Chromium `OSCrypt` (DPAPI). The decision is due in M9, after measuring query cost.

## Network

Focus features make no network requests except fetching signed DB and model updates. Those fetches carry no browsing data. A CI test asserts this.

## Reporting vulnerabilities

The security contact and disclosure policy will be added before the first public build.

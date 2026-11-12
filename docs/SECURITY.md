# Security

> **Electron build status (2026-11-12):** All tabs run with `sandbox: true`, `contextIsolation: true` and `nodeIntegration: false`. The preload exposes the API only to `focus://app` pages. Every IPC handler checks the sender is the main frame of an internal page and validates its arguments. Internal pages are served with a strict CSP and `frame-ancestors 'none'`. Web pages can't navigate or frame `focus://` URLs. The e2e test verifies that web pages see no `focusApi`. **Known gaps:** no Safe Browsing. Electron must be updated with each Electron security release. Builds are unsigned until a code-signing certificate is obtained.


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

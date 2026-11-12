# Privacy

> **Electron build status (2026-11-12):** Implemented and verified: no account, no sync. History, segments and safety events are stored only in the local `focus.db`. Private windows write no history or per-site time, and their session is cleared when the last private window closes. Export, per-category deletion and delete-all are available on the Privacy & data page. Focus features make **no network requests** (the classification list ships with the app). Remaining review item: audit every network request Electron itself makes (for example spell-check resources), and disclose or disable each one.


**Status:** commitments approved; enforced and audited in M9.

## Commitments

- No account required, and no mandatory sync.
- Browsing history, URLs, page content and images are **never** uploaded.
- No advertising or third-party trackers, and data is never sold.
- Personal browsing data is never used for model training.
- Domain classification happens entirely on the device.
- Private windows never write per-site history.

## Data stored locally

| Data | Where | User controls |
|---|---|---|
| Usage segments, visits, rollups | `focus.db` | View, export, delete by range or all |
| Rules, schedules, limits, focus profiles | `focus.db` | Edit, export, delete |
| Blocked attempts, safety events (domain, time, type only) | `focus.db` | View, delete |
| Settings | Profile prefs | Reset |
| Chromium history, cookies, permissions | Standard Chromium stores | Standard Chromium controls |

## Network use by Focus features

| Purpose | Data sent |
|---|---|
| Signed classification DB and model updates | Product version only |
| Opt-in false-positive report | Domain and claimed category, previewed first |

Google-integrated Chromium services are reviewed in M2. Each one is disabled, replaced, or disclosed here with its data flow.

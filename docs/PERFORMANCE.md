# Performance

## Startup

### Method

Run with `npm run perf` (`scripts/perf.mjs`).

- The script launches the built app 9 times on a brand-new profile ("first launch") and 9 times on a reused profile ("repeat launch").
- It reports the median of each set.
- Timings are milliseconds since the main process started (`performance.now()`).
- Each run exits automatically once the new tab has rendered its data.
- Benchmarks use their own profile under `out/perf/`, never the user's.

Limits of the method:

- OS file caches are warm after the first run, so this is **not** a post-reboot cold start.
- Results are from one machine: an i5-1235U laptop with 7.7 GB RAM, running Windows 11 Home.

Marks:

| Mark | Meaning |
|---|---|
| `app-ready` | Electron is ready to create windows |
| `services-ready` | Database open, migrations run, classifier loaded, IPC registered |
| `window-shown` | Toolbar UI loaded; window made visible |
| `first-page-loaded` | First tab's document loaded |
| `newtab-ready` | New tab has rendered real data (or switched to onboarding on first run). **This is what the user sees.** |

### Results (2026-11-12, Electron 45.3.1)

Medians, in ms:

| Build | Launch | services-ready | window-shown | first-page-loaded | **newtab-ready** |
|---|---|---|---|---|---|
| Baseline (single 478 KB page bundle) | first | 170 | 366 | 431 | **659** |
| Baseline | repeat | 171 | 337 | 403 | **528** |
| Code-split pages + deferred retention cleanup | first | 171 | 357 | 410 | **672** |
| Code-split pages + deferred retention cleanup | repeat | 166 | 353 | 402 | **507** |

| + UT1 category database (4.8 M domains, 158 MB SQLite, opened read-only) | first | 201 | 368 | 418 | **654** |
| + UT1 category database | repeat | 181 | 312 | 376 | **484** |

The UT1 database adds about 10–30 ms to `services-ready` (opening the file). It has no measurable effect on `newtab-ready`. Lookups are indexed primary-key reads, cached per host.

### Conclusion

- Startup to a usable new tab is about **0.5 s** on repeat launches and about **0.65–0.7 s** on a brand-new profile.
- The optimization made **no meaningful difference to startup**:
  - Repeat launch: −21 ms (about 4%, within run-to-run noise of ±50 ms).
  - First launch: +13 ms.
- It did shrink the page bundle the new tab loads from 478 KB to 19 KB. Charts (392 KB) now load only on the Dashboard and Screen time pages.
- **Do not cite a startup speed-up from this work.** Quote the absolute numbers above if needed.

Raw samples are in `out/perf/baseline.json` and `out/perf/optimized.json` (not committed). Re-run `npm run perf` to reproduce.

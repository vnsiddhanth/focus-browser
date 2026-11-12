# Focus Browser — Technical Assessment (Milestone 0)

Status: **Draft for approval** · Date: 2026-11-12 · Scope: architecture and feasibility only, no implementation yet.

Conventions used in this document:

- **[Verified]**: checked against the Chromium source tree (`main`) or official docs on 2026-11-12.
- **[Known]**: established Chromium architecture that is stable across releases. The exact signature still has to be confirmed at the pinned revision before coding.
- **[To verify]**: a plausible integration point that must be confirmed in the pinned checkout before we design against it.
- **[Estimate]**: a number that hasn't been measured yet. Every estimate gets replaced by a measurement in a later milestone.

---

## 1. Executive summary

1. **Feasible, but only with the right base layer.** Build the product as a **downstream fork of Chromium's `//chrome` browser layer**, keeping product code in a separate `//focus` source tree with as few upstream patches as possible. Brave, Edge, Vivaldi and Opera all use this model. Building on `content_shell` / Content API alone would mean re-implementing tabs, the omnibox, bookmarks, history, downloads, permissions, session restore, printing, PDF, autofill and settings. That is several engineer-years of work and a worse security posture. Section 3 explains why.
2. **The core productivity features fit Chromium's existing extension points cleanly:**
   - Blocking uses `content::NavigationThrottle`, the same mechanism as Chrome's enterprise URL blocklist and Family Link filtering.
   - Tracking combines `TabStripModelObserver`, `BrowserListObserver`, `WebContentsObserver`, `ui::CalculateIdleTime()` and `base::PowerMonitor`.
   - Persistence uses `//sql` (SQLite) behind a `KeyedService`.
   - UI uses WebUI (`chrome://` pages), plus Views for the toolbar and blocked-page chrome.
3. **NSFW image detection is feasible locally.** The pipeline extracts pixels in the renderer, runs inference in a sandboxed utility process with TFLite (already in-tree at `third_party/tflite`), and blurs content in the renderer. It **cannot be perfect**. Target accuracy has to be measured on a legally sourced evaluation set. The single biggest non-engineering risk in the project is the legal and ethical handling of that dataset.
4. **Video safety is only partially feasible.** Sampling frames from unencrypted `<video>` works. Content behind EME/DRM (Netflix, Prime, Disney+ and others) **cannot be inspected**, and we will say so in the product.
5. **This machine cannot build Chromium in its current state** (section 5). It has 7.7 GB RAM (the documented minimum is 8 GB and 16 GB+ is recommended), no Visual Studio 2026, no Windows SDK 10.0.28000 and no depot_tools. Milestone 1 is blocked until the build environment is fixed: a RAM upgrade or a dedicated build machine.
6. **The commercial blockers are licensing, not code.** Before a public release we need answers on:
   - Proprietary codecs (H.264/AAC patent licensing).
   - Widevine DRM, which needs a license agreement with Google and VMP signing.
   - Google API keys and services (Safe Browsing's free API is non-commercial only, and Chrome Sync is unavailable to third-party Chromium builds).
   - The licenses of the classification lists and the ML model.
   - An EV code-signing certificate.
   - An auto-update infrastructure.

## 2. Specification analysis

### 2.1 What the specification really requires

| Area | Real engineering content | Chromium leverage |
|---|---|---|
| Everyday browser (section 5) | Already in `//chrome`: tabs, groups, bookmarks, history, downloads, permissions, incognito, printing, zoom, session restore, multiple windows | ~95% reuse; we rebrand and adjust |
| Screen-time tracking (section 6) | New: event-driven active-time engine, durable segments, aggregation | Observers exist; the engine is ours |
| Day-wise scheduling (section 7) | New: civil-time weekly rule engine with DST and time-zone handling, overrides, enforcement | Enforcement hooks exist; the engine is ours |
| Content safety (section 8) | New: domain DB, URL/title heuristics, image ML pipeline, video sampling | TFLite, sandboxed utility processes, data_decoder and SafeSearch helpers exist |
| Focus mode (section 9) | New: session state machine, profiles, recurring schedules | Reuses the scheduling and blocking engines |
| Classification (section 10) | New: versioned local domain DB, user overrides | eTLD+1 logic exists in `//net` |
| Analytics UI (section 11) | New: WebUI dashboards and charts | WebUI framework, Mojo |
| Notifications (section 12) | New: rule evaluation | `NotificationDisplayService` (native Windows toasts) |
| Privacy and security (sections 13–14) | Data export and deletion, encryption at rest, IPC validation | `OSCrypt` (DPAPI), Mojo validation, the sandbox |
| Release (section 19, M10) | Installer, signing, updates | `mini_installer`, `chrome/updater` (Omaha 4) |

### 2.2 Contradictions and ambiguities I resolved

1. **"Not a simple Chromium wrapper" versus "avoid unnecessary modifications to upstream."** These two goals are compatible. The product value lives in roughly 50–100k lines of new code under `//focus`, connected to `//chrome` through a small set of documented patches.
2. **"Ninja" as a hard requirement.** Chromium's official Windows guide now names **Siso** as the main build tool. GN still generates `.ninja` files, and `autoninja` remains the documented entry point [Verified]. We will use whatever `autoninja` selects at the pinned revision. Forcing classic Ninja would mean fighting upstream.
3. **"React only if justified."** It isn't justified. Chromium WebUI ships a first-class TypeScript and Lit toolchain (`build_webui` GN rules, grit resources, typed Mojo bindings for TypeScript). Adding React would mean an extra bundler outside GN, a separate dependency audit, and a different CSP and Trusted Types story. **Recommendation: TypeScript + Lit through Chromium's WebUI toolchain.** It also gives us a native-feeling UI that matches the browser chrome.
4. **Private browsing versus tracking.** The spec requires both "private browsing" and "accurate tracking." **Proposed policy:**
   - Blocking, schedules, focus restrictions and content safety **apply** in private windows.
   - Time spent in private windows counts toward **limits** in memory and as non-attributed per-rule counters.
   - Private windows **never write domain-level history** to the analytics DB.
   - The user can change this in settings.
5. **Threat model for self-control.** A user with admin rights can always bypass a browser-only product: they can install another browser, change the system clock, or edit the profile. The spec doesn't say whether the user is an adversary. **Proposed stance:**
   - The MVP is a **commitment device**, not parental control.
   - It adds *friction*: optional lock mode, cooldown delays before rules are relaxed, and detection of clock tampering.
   - It does **not** claim tamper-proofing.
   - OS-level enforcement (Windows Filtering Platform, DNS) is a post-MVP option.

## 3. Base-layer decision: `//chrome` fork versus `//content` embedder

| Criterion | A. Fork `//chrome` with an overlay (recommended) | B. Own browser on the Content API (content_shell-style) |
|---|---|---|
| Browser essentials (section 5) | Present and battle-tested | Must all be built from scratch (person-years) |
| Security (Safe Browsing UI, permission prompts, site isolation policy, download protection) | Inherited | Re-implemented, which is a high security risk |
| Upstream rebase cost | Medium. Mitigated by the overlay pattern and a small patch set | Lower patch conflict, but huge feature debt |
| Spec compliance ("built directly on Chromium", "not a wrapper") | Yes | Yes |
| Time to Milestone 2 | Weeks | 12+ months |

**Decision: Option A.** The code layout follows the proven downstream pattern:

```
chromium/src/                 (upstream, pinned)
chromium/src/focus/           (our repository, checked out as a gclient solution)
  browser/                    tracking, scheduling, blocking, focus, safety, classification (C++)
  browser/ui/webui/           chrome://focus-* WebUI controllers and Mojo page handlers
  browser/ui/views/           toolbar focus button, side panel, blocked-page frame
  common/                     shared types, Mojo interfaces (.mojom)
  renderer/                   image extraction and blur (RenderFrameObserver)
  services/safety/            sandboxed inference utility service
  resources/                  WebUI TypeScript/Lit, classification DB, model
  patches/                    numbered, documented patches against upstream
  test/                       unit and browser tests
  build/                      GN args, branding, packaging scripts
```

Upstream hook-in should be limited to a small number of patches. Each one is listed in `CHROMIUM_INTEGRATION.md`. Examples:

- `ChromeContentBrowserClient` throttle registration.
- `ChromeContentRendererClient` observer creation.
- `ChromeBrowserMainExtraParts` registration.
- WebUI config registration.
- Branding and resources.
- Removal or disabling of Google-specific services we aren't licensed to use.

## 4. Chromium source revision

- **Current Stable on Windows (verified 2026-11-12 via chromiumdash):** `157.0.8103.79`, milestone M157, main branch position 1717349, chromium commit `6dc9bc3bdaea5c35ed6d41fceab2f7a3a2227c4f`.
- **Policy:**
  - Pin to the **Stable release tag** (`refs/tags/157.0.8103.x`), not to `main`.
  - Rebase onto each new Stable milestone (every 4 weeks), and apply security patch releases within 72 hours of upstream.
  - A Chromium browser that falls behind Stable inherits publicly known CVEs. This is a permanent operating cost (section 13).
- **Fetch:**
  - `fetch --no-history chromium`, then `git fetch origin refs/tags/157.0.8103.79` and `gclient sync -D --with_branch_heads --with_tags`.
  - We need tag history for releases, so the release machine uses a full fetch or `--git-cache`.

## 5. Windows build environment evaluation

### 5.1 Official requirements [Verified, docs/windows_build_instructions.md]

- x86-64, **≥ 8 GB RAM (16 GB+ highly recommended)**, ≥ 100 GB free NTFS, Windows 10+.
- **Visual Studio 2026 (≥ 18.0.0)** with "Desktop development with C++" and MFC/ATL.
- **Windows 11 SDK 10.0.28000.2270**, and SDK Debugging Tools ≥ 10.0.26100.3323.
- depot_tools first on PATH, `DEPOT_TOOLS_WIN_TOOLCHAIN=0`, run `gclient` from `cmd.exe`, and disable the python App Execution Aliases.
- Git config `core.autocrlf false` and `core.longpaths true`.
- Remote execution is not available to non-Googlers on Windows. `sccache` via `cc_wrapper` is an option.

### 5.2 This machine (measured)

| Item | Found | Requirement | Verdict |
|---|---|---|---|
| CPU | i5-1235U (10C/12T, 15 W mobile) | Any x64; 20+ cores suggested for speed | Works, but slow (thermally limited) |
| RAM | **7.7 GB** | ≥ 8 GB, 16+ recommended | **Below minimum.** Linking `chrome.dll` will thrash or fail |
| Disk | C: 15.9 GB free · D: 138.7 GB free · E: 149.7 GB free (NTFS, same physical SSD) | ≥ 100 GB NTFS | Use **D:** or E:. Tight once several `out/` directories exist |
| Visual Studio | Not installed | VS 2026 + MFC/ATL | Missing |
| Windows SDK | Not installed | 10.0.28000.2270 | Missing |
| depot_tools | Not installed | Required | Missing |
| Git / Python | Installed (Git for Windows, Python 3.11) | depot_tools supplies its own Python | OK. Disable the App Execution Aliases |

**[Estimate]** On this laptop, even with 16 GB RAM, a first full `chrome` build would take roughly **8–14 hours**. Incremental component builds would take minutes to tens of minutes.

**Recommendation, in priority order:**

1. **Development build machine:** ≥ 16 cores, 64 GB RAM, 1 TB NVMe. This is a cloud VM (for example a 32-vCPU Windows VM) or a workstation. It brings a full build down to roughly 1–2 hours [Estimate].
2. **This laptop:** usable for WebUI/TypeScript work and as a test target only after a RAM upgrade. Check whether the RAM is soldered. With 7.7 GB, building is not realistic.
3. **CI:** a self-hosted Windows runner on the build machine, using `sccache`.

**Debug configuration (`out/Debug`):** `is_debug=true is_component_build=true symbol_level=1 blink_symbol_level=0 v8_symbol_level=0 enable_nacl=false`

**Release configuration (`out/Release`):** `is_official_build=true is_debug=false chrome_pgo_phase=0 symbol_level=1 proprietary_codecs=?` (proprietary codecs are a licensing decision, section 13.2)

## 6. Integration points (real Chromium APIs)

### 6.1 Navigation interception — blocking, schedules, focus, adult domains

- **`content::NavigationThrottle`** (`content/public/browser/navigation_throttle.h`) [Verified]:
  - Hooks: `WillStartRequest()`, `WillRedirectRequest()`, `WillProcessResponse()`, `WillFailRequest()`.
  - Actions: `PROCEED`, `DEFER`, `CANCEL`, `CANCEL_AND_IGNORE`, `BLOCK_REQUEST`, `BLOCK_REQUEST_AND_COLLAPSE`, `BLOCK_RESPONSE`.
  - `ThrottleCheckResult(action, net_error, std::optional<std::string> error_page_content)` lets us commit a custom blocked page as an error page.
  - Throttles are now constructed with a **`NavigationThrottleRegistry&`** [Verified]. We register ours from `ChromeContentBrowserClient`'s throttle creation path [Known; exact method confirmed at the pinned revision].
- **Precedents to study and mirror:**
  - `chrome/browser/supervised_user/classify_url_navigation_throttle.{h,cc}` (Family Link URL classification) [Verified].
  - The enterprise `PolicyBlocklistNavigationThrottle` in `components/policy/content/` [Known].
- **Redirects:** `WillRedirectRequest` re-evaluates every hop, so a redirect to a blocked host is caught before its request.
- **Subdomains:** normalise with `net::registry_controlled_domains::GetDomainAndRegistry()` (eTLD+1) [Known]. Rules match on host suffix with an explicit "include subdomains" flag.
- **Subframes:** main-frame navigations get the blocked page. Subframe navigations to blocked hosts get `BLOCK_REQUEST_AND_COLLAPSE`. This makes embedded YouTube on a news site configurable.
- **Already-open tabs when a schedule flips to "blocked":** a throttle only acts on new navigations. A `RuleScheduler` computes the next transition instant and arms a `base::WallClockTimer` [To verify]. On firing, it walks every `WebContents` in every profile (via `BrowserList` / `TabStripModel`) and reloads matching tabs so the throttle intercepts them. Session restore and reloads also pass through the throttle, so they are covered automatically.
- **Service workers, prefetch and prerender:**
  - Service-worker-served main-frame navigations still go through `NavigationThrottle`.
  - Prerender and prefetch to blocked hosts must be cancelled. Prerender is a navigation (throttled). Prefetch needs verification at the pinned revision [To verify].
- **Blocked page:**
  - A committed error page carrying our HTML, without the original URL's content.
  - It explains which rule fired, when access reopens, and the temporary-access options.
  - Its buttons call a `chrome://focus-blocked` Mojo handler. The renderer never decides whether access is granted. The browser process validates and records every grant.

### 6.2 Usage tracking

- **Window focus:** `BrowserListObserver::OnBrowserSetLastActive` / `OnBrowserNoLongerActive` (`chrome/browser/ui/browser_list_observer.h`) [Known]. These are combined with the OS foreground state from the widget's activation changes.
- **Active tab:** `TabStripModelObserver::OnTabStripModelChanged` (active-tab change selection) [Known].
- **Page identity:** `content::WebContentsObserver::PrimaryPageChanged` / `DidFinishNavigation` for the committed URL (the post-redirect final origin) [Known]. `TitleWasSet` is a classification signal.
- **Visibility and media:**
  - `WebContentsObserver::OnVisibilityChanged`.
  - `WebContents::IsCurrentlyAudible()` and media-playing signals keep video watching "active" while there is no input [Known; exact media observer to confirm].
- **Idle:** `ui::CalculateIdleTime()`, `ui::CalculateIdleState(int)`, `ui::CheckIdleStateIsLocked()`, `ui::AddScreenLockCallback()` (`ui/base/idle/idle.h`) [Verified].
- **Sleep and wake:** `base::PowerMonitor` with `base::PowerSuspendObserver::OnSuspend` / `OnResume` [Known].
- **Time-zone changes:** `device::TimeZoneMonitor` (`services/device/time_zone_monitor/`, Windows implementation listens for system time-zone changes) [Known; client binding to confirm].
- **Prior art:** `chrome/browser/metrics/desktop_session_duration/` tracks desktop "session active" state for UMA [Known]. We read it for its edge cases, and we will **not** reuse UMA itself.

### 6.3 Profiles, services and persistence

- **Per-profile services:** `ProfileKeyedServiceFactory` / `KeyedService` [Known]. Incognito uses a deliberate redirect-to-original or own-instance policy per service.
- **SQLite:** `//sql` [Verified]:
  - `sql::Database` with `sql::DatabaseOptions`.
  - `sql::MetaTable` for schema versioning and migrations.
  - `sql::Transaction`, `GetCachedStatement`, and `set_error_callback` with `RazeAndPoison` for corruption.
  - **Note:** `wal_mode` is marked "should not be used in shipping Chrome features yet" [Verified]. We use the default rollback journal with batched transactions (section 8).
- **Threading:** all DB I/O runs on a `base::SequencedTaskRunner` with `base::MayBlock()`, never on the UI thread.
- **Preferences:** settings go in `PrefService` (profile prefs) for simple values. Structured rules go in SQLite.
- **Encryption at rest:** `OSCrypt` (DPAPI on Windows), or the async `os_crypt_async` API at the pinned revision [Known; API choice to confirm]. Sensitive columns are encrypted (section 10.3).

### 6.4 UI

- **WebUI pages:** `chrome://focus` (dashboard), `chrome://focus-schedules`, `chrome://focus-safety`, `chrome://focus-focus`, `chrome://focus-privacy`, and the onboarding page.
- **WebUI wiring:** `WebUIConfig` + `MojoWebUIController`, with a typed `.mojom` page handler.
  - The browser side validates every argument: range checks on times, URL parsing via `GURL`, and enum validation.
  - Chromium's default WebUI CSP and Trusted Types apply.
- **New Tab Page:** a WebUI NTP override showing today's focus summary and the next schedule transition. It shows no remote content.
- **Native Views:**
  - A toolbar focus-timer button.
  - A side panel for "today at a glance" (`chrome/browser/ui/views/side_panel/`) [Known; registry API changes often, so confirm].
  - Blocked-page affordances.
- **Notifications:** `NotificationDisplayService`, which maps to native Windows toasts [Known]. They are generated locally and contain no remote calls.

### 6.5 Content safety integration

- **SafeSearch:** `components/safe_search_api/safe_search_util.h` [Verified]:
  - `ForceGoogleSafeSearch(const GURL&, GURL*)`.
  - `ForceYouTubeRestrict(const GURL&, net::HttpRequestHeaders*, YouTubeRestrictMode)`.
  - Bing (`adlt=strict`) and DuckDuckGo (`kp=1`) rewrites are ours. They are implemented at the same layer Chrome uses for its policy-forced SafeSearch [Known; layer to confirm].
- **Pixel access in the renderer:** `blink::WebElement::ImageContents()` returns `SkBitmap`, alongside `GetImageSize()` [Verified, `third_party/blink/public/web/web_element.h`].
- **Model runtime:** TFLite is in-tree at `third_party/tflite` (with `BUILD.gn`, `tflite_target.gni`) [Verified].
- **Sandboxed service precedent:** `services/screen_ai/` runs ML in a separate service and has its own `sandbox/` directory [Verified].
- **Renderer-side ML precedent:** Safe Browsing client-side detection in `components/safe_browsing/content/renderer/phishing_classifier/` includes `phishing_visual_feature_extractor` and `content_phishing_image_embedder` [Verified]. We study these for pixel extraction and their performance budget.
- **Image decoding** (if we ever classify from network bytes): `data_decoder::DecodeImage()` / `DecodeImageIsolated()` (`services/data_decoder/public/cpp/decode_image.h`) [Known]. Untrusted images are never decoded in the browser process (the Rule of 2).

## 7. Engine designs

### 7.1 Weekly scheduling engine

**Model**

- A **Rule** targets a domain set, a category, or "all."
- Each rule has a **WeeklySchedule**: 7 × `DayPolicy`.
- A `DayPolicy` is `ALLOW_ALL`, `BLOCK_ALL`, or a list of windows. Each window is `{start_min, end_min, effect: ALLOW|BLOCK}` in **civil (wall-clock) minutes 0–1440**.
- Overnight windows (22:00–02:00) are stored as two windows, one on each day. The UI abstracts this.

**Semantics**

1. The rule set is evaluated at a `base::Time` converted to **local civil time** with ICU (`icu::TimeZone::createDefault()`), using the zone current at that moment.
2. Precedence, highest first:
   - Temporary allowance (unexpired).
   - Explicit user allowlist.
   - Always-on safety block (adult categories).
   - Focus session restriction.
   - Daily or weekly limit exhausted.
   - Site schedule.
   - Category schedule.
   - Default allow.
   
   The first decisive verdict wins, and the verdict records *which* rule fired for the blocked page and the blocked-attempts log.
3. Within a day, explicit BLOCK windows override ALLOW windows when they overlap. This is documented and shown in the UI as a conflict warning.

**DST and time zones**

- Rules are civil-time. On spring-forward day, a 02:00–03:00 window doesn't exist, so it is empty. On fall-back day, 01:00–02:00 occurs twice, so it applies to both occurrences.
- Time-zone changes trigger an immediate re-evaluation and re-arm the transition timer.

**Transitions**

- `NextTransition(now)` computes the earliest instant at which any verdict could change: window edges, midnight, override expiry, or a focus-session end.
- A single wall-clock timer is armed for that instant.
- Timers are re-armed on resume, on time-zone change, and when the system clock jumps (detected by comparing `base::Time` with `base::TimeTicks` deltas).

**Clock tampering**

- We record monotonic and wall-clock pairs.
- If the wall clock moves backwards by more than 5 minutes while the monotonic clock advances, we log it. If lock mode is on, we keep enforcing on the stricter of the two times.

**Temporary allowances**

- Stored as `expires_at` (UTC). Allowance durations follow *wall* time, so sleeping through an allowance consumes it.
- Expiry is enforced both by a timer, which re-evaluates open tabs, and lazily at every throttle check.

**Persistence**

- Rules live in SQLite and are loaded into an immutable in-memory `RuleSnapshot`. Edits are copy-on-write.
- The throttle path only reads the snapshot: O(1) hash lookup by eTLD+1 plus a suffix walk. There is no DB access on the navigation path.

**Testing**

- Pure functions over `(RuleSet, civil time, tz)`.
- Exhaustive table tests across DST dates in multiple zones: America/New_York, Europe/London, Australia/Lord_Howe (30-minute DST), and Asia/Kolkata (no DST).
- Uses `base::SimpleTestClock` / `TaskEnvironment` mock time.

### 7.2 Accurate usage-tracking engine

**Active-time policy (the contract shown in SCREEN_TIME_TRACKING.md)**

Time accrues to exactly one `(profile, eTLD+1)` at a time, and only while **all** of these hold:

1. A browser window of ours is the **OS foreground window**.
2. The tab is the **active tab** in that window, and its primary page has committed.
3. The user is **not idle**:
   - Idle means `CalculateIdleTime()` < threshold (default 120 s, configurable 30 s – 30 min).
   - Exception: if the active tab is playing video or audio (media-playing or fullscreen), idle suppression is extended up to a configurable cap (default 30 min).
4. The screen is **not locked** and the system is **not suspended**.
5. The page is not an internal page (`chrome://`, the blocked page), unless the user opts in.

Background tabs, other windows and minimised windows accrue nothing. Picture-in-picture is an explicit setting (default: count it).

**Mechanics**

- **Event-driven state machine** inputs: focus, tab, commit, idle, lock, suspend, media and time-zone events.
- **Idle polling:** a 5 s low-cost repeating timer that only runs while a segment is open. This is needed because there is no push-based idle-start event on Windows in `ui/base/idle`.
- **Open segment** = `{start_wall, start_ticks, domain, tab/window ids}`. Closing computes the duration from `base::TimeTicks` (monotonic), not wall-clock subtraction.
- **Idle trimming:** when idle is detected, the segment is closed retroactively at `now - idle_time`, so idle minutes are never counted.
- **Midnight splitting:** segments are split at local midnight, so each day bucket is exact even across DST.

**Durability and crash recovery**

1. Segments are written to an append-only `usage_segment` table.
2. While a segment is open, a heartbeat row `{segment_id, last_alive_wall, last_alive_ticks_delta}` is updated **every 30 s** [Estimate; tunable] in a batched transaction.
3. On startup after a crash, any segment without an end is closed at its last heartbeat. Worst-case loss is ≤ 30 s, and **nothing is ever over-counted**.
4. Sleep closes the segment at `OnSuspend`. If no suspend event arrived, a resume after a gap larger than the heartbeat interval closes it at the last heartbeat.

**Aggregation**

- A `daily_domain_usage` rollup table holds `(day, domain, active_ms, visits, first_seen, last_seen)`. It is updated incrementally on segment close.
- Weekly and monthly views are computed from daily rows. The query bound is about 31 × N domains, which is cheap.
- Rollups can be rebuilt from raw segments (a "verify and rebuild" maintenance task).

**Visit definition:** a new visit begins when the active domain changes, or when the same domain regains activity after more than 30 minutes of inactivity. The constant is documented.

**Limits**

- The tracker publishes `OnUsageDelta(domain, category, delta)` to the `LimitsService`.
- The `LimitsService` fires 80% and 100% notifications and, at 100%, a rule re-evaluation that blocks the open tab.

### 7.3 Website classification

**Database**

- A versioned, signed, read-only file shipped with the browser and updated through our own component updater channel.
- **Format:** a sorted array of 64-bit hashes of eTLD+1 (or host for multi-tenant domains) mapped to a category bitfield, binary-searched over a memory-mapped file.
  - [Estimate] 5M domains ≈ 40–60 MB uncompressed, or 15–25 MB compressed.
  - Alternatively a DAFSA as used for the Public Suffix List (`net/tools/dafsa/`) for the smaller productivity list.
- **Layers, highest priority first:**
  1. User overrides (SQLite).
  2. Curated productivity map (top ~20k domains, hand-reviewed, our IP).
  3. Safety lists (adult, gambling, drugs, violence) from licensed sources.
  4. Heuristics (URL tokens, title and meta).

**Candidate sources and licensing (must be cleared by counsel)**

| Source | Coverage | License (to verify) |
|---|---|---|
| Université Toulouse 1 (UT1) blacklists | Millions of domains, ~80 categories, including adult, gambling and dating | CC BY-SA 4.0. Share-alike applies to the redistributed list |
| StevenBlack/hosts extensions (porn, gambling) | Large; DNS-oriented | MIT (aggregates upstream lists with their own licenses) |
| Tranco top-sites list | Popularity ranking for curating the top-N | Research-oriented terms; verify for commercial use |
| Commercial URL-categorisation feeds | Highest quality | Paid. They must allow **offline, on-device** delivery |

**Heuristic signals** are local only:

- URL tokens from a curated term list.
- `<title>` from `TitleWasSet`.
- `<meta name="description">` and `rating`/`RTA` labels, extracted by a small renderer-side observer. RTA (`RTA-5042-1996-1400-1577-RTA`) is a widely used self-labelling standard for adult sites and a cheap, high-precision signal.

**Privacy:** classification never leaves the device. False-positive reports are **opt-in** and send only the eTLD+1 plus the category claim, after a preview and explicit consent.

### 7.4 Local NSFW image classification

**Pipeline** (data flows renderer → browser → sandboxed utility → back):

1. **Renderer, `focus::SafetyFrameObserver` (`RenderFrameObserver`)**
   - Observes image elements once their natural and rendered size is ≥ 128×128 [Estimate threshold]. Icons, sprites and tracking pixels are skipped.
   - Deduplicates by a cheap hash of the URL plus dimensions, then by perceptual hash.
   - Extracts pixels via `WebElement::ImageContents()` and downsamples to 224×224 in-renderer.
   - Sends the bitmap through a **Mojo** interface. Payload ≤ 150 KB per image.
2. **Browser process**
   - Validates sizes and rates (per-frame budget, e.g. ≤ 20 images/s).
   - Consults a per-session verdict cache.
   - Forwards to the utility process and never decodes or inspects pixels itself.
3. **Utility process `focus.mojom.SafetyService`**
   - Runs with the **strictest utility sandbox** (no network, no file access; the model file handle is passed in at launch).
   - Runs TFLite with an INT8 or FP16 MobileNet-class model.
   - Batches up to 8 images and returns `{class probabilities}`.
4. **Renderer enforcement**
   - Applies a blur or replacement via an injected style.
   - In **Strict mode**, eligible images are *pre-blurred until classified*, so nothing explicit appears even for 50 ms.
   - In **Standard mode**, images are blurred after the verdict, which typically lands within a frame or two after decode.
5. **Page-level escalation**
   - If more than N images on a page are unsafe, or a single image has very high confidence, the browser navigates the tab to the restricted-content page.
   - It records a `content_safety_event` with domain, time, signal type and score. **No pixels, no image URL** (the URL itself can be explicit), and no thumbnail.

**What it covers and doesn't cover**

- Covers: `<img>`, `<picture>`, and `<video>` posters.
- CSS background images and canvas need extra hooks. They are phase 2 [To verify].
- Cross-origin pixels are accessible because the extraction runs in renderer code, not in page JS, so no CORS taint applies. This needs security review: we hold pixel data the page itself couldn't read. We never return it to page script, and it is discarded after inference.

**Model candidates (licenses to verify before any use)**

| Model | Architecture | License | Notes |
|---|---|---|---|
| GantMan/nsfw_model | MobileNetV2 / InceptionV3; 5 classes (drawings, hentai, neutral, porn, sexy) | MIT | Small, quick baseline; reported ~90%+ on its own test set, not independently validated |
| Yahoo open_nsfw | ResNet-50 (Caffe), binary | BSD-2-Clause | Dated (2016); needs conversion; heavier |
| Falconsai/nsfw_image_detection | ViT-base | Apache-2.0 | More accurate but ~86M parameters, too heavy for always-on use |
| NudeNet | Detector (body-part boxes) | Verify; recent versions are reported as AGPL-family, which would be incompatible with a closed product | Useful for "region blur" if the license allows |
| Own fine-tuned MobileNetV3/EfficientNet-Lite | — | Ours | Best long-term option; depends on dataset legality |

**[Estimate]** MobileNetV2 INT8 at 224×224 on a laptop x64 CPU with XNNPACK takes about 5–15 ms per image on one thread, with about 15–30 MB resident for the utility process. We must measure this on the reference machine.

**Evaluation harness (Milestone 7)**

- Metrics: precision, recall, FPR, FNR per class, latency p50/p95, CPU% and RSS, on an evaluation set with documented provenance.
- **Dataset risk:** scraped NSFW datasets can contain illegal material, including CSAM. Any dataset must be:
  - Obtained from a vetted, documented source.
  - Hash-screened (for example with industry hash-matching programs available to qualifying companies).
  - Handled under legal counsel's written guidance.
  - Not redistributed.
  
  This is a hard gate on Milestone 7.

**Performance controls**

- Off / Standard / Strict modes.
- Viewport-only (lazy) inference.
- An LRU verdict cache keyed by perceptual hash.
- Batching.
- A utility process that is launched on demand and shut down after 60 s idle.
- An inference budget per page.

### 7.5 Video-frame safety: feasibility

| Case | Feasible? | How |
|---|---|---|
| Unencrypted `<video>` (most UGC sites, embedded MP4/HLS without DRM) | **Yes, with a cost** | Sample one frame every 2–5 s **only while playing and visible**, at 224 px, through the same service. The frame hook is in the renderer media pipeline (`WebMediaPlayer` paint/frame path) [To verify the exact API] |
| MSE streams (YouTube etc., unencrypted) | Mostly yes | Same path. Frames are decoded in the renderer or GPU. GPU-backed frames need readback, which costs ~1–3 ms per sample [Estimate] |
| EME/DRM (Widevine, PlayReady) | **No** | Frames are protected by design. We say "not inspectable" in the UI. Domain and category rules still apply |
| Canvas/WebGL-rendered video, WebRTC | Partial / phase 2 | — |

**Recommendation:** ship video sampling as **opt-in, default off**, with sensitivity and sample-rate controls. Document its limits in NSFW_DETECTION.md. Domain blocking stays the primary defence.

### 7.6 Focus engine

- **Session states:** `Idle → Running ⇄ Paused → Break → Running … → Completed | Abandoned`.
- Times are monotonic. Each state change is persisted, so sessions survive restarts: a Running session resumes with the elapsed time preserved, and the gap during a crash is counted as paused.
- **Focus profile** = allowlist mode ("only these sites") or blocklist mode ("everything except these"), category selections, and an interruption policy.
- Interruptions (attempts to open blocked sites, pauses) are logged.
- **Recurring focus schedules** reuse the `WeeklySchedule` type from 7.1 and auto-start a session with a 10-minute pre-notification.

## 8. Database design (summary; full DDL goes into DATABASE_SCHEMA.md)

Storage is one SQLite file per profile, `<profile>/Focus/focus.db`, plus prefs.

| # | Table | Key columns | Notes |
|---|---|---|---|
| 1 | `meta` | (`sql::MetaTable`) | Schema version, compat version |
| 2 | `browsing_session` | id, start_wall, end_wall, clean_shutdown | One row per browser run; crash detection |
| 3 | `domain` | id, etld1 UNIQUE, display_name, category_id FK, source | Normalised domain dictionary |
| 4 | `category` | id, key UNIQUE, name, is_builtin, productive_score | Built-ins plus user categories |
| 5 | `domain_category_override` | domain_id FK, category_id FK, created_at | User manual classification |
| 6 | `usage_segment` | id, session_id FK, domain_id FK, start_wall, end_wall NULL, duration_ms, day_local, tz_offset_min, window_id, tab_id, end_reason | Append-only raw truth. Index on (day_local, domain_id) |
| 7 | `segment_heartbeat` | segment_id PK FK, last_alive_wall | Crash recovery; row removed on close |
| 8 | `visit` | id, domain_id FK, start_wall, end_wall, active_ms | Visit semantics from section 7.2 |
| 9 | `daily_domain_usage` | (day_local, domain_id) PK, active_ms, visits, first_seen, last_seen | Rollup |
| 10 | `daily_category_usage` | (day_local, category_id) PK, active_ms | Rollup |
| 11 | `block_rule` | id, target_type(domain/category/all), target_id, include_subdomains, enabled, created_at, lock_until | — |
| 12 | `weekly_schedule` | id, rule_id FK UNIQUE, template_id NULL FK | — |
| 13 | `day_policy` | schedule_id FK, weekday 0–6, mode(ALLOW_ALL/BLOCK_ALL/WINDOWS) | PK (schedule_id, weekday) |
| 14 | `time_window` | id, schedule_id FK, weekday, start_min, end_min, effect | CHECK 0≤start<end≤1440 |
| 15 | `schedule_template` | id, name, payload | Reusable templates |
| 16 | `usage_limit` | id, target_type, target_id, period(DAY/WEEK), limit_ms, enabled | — |
| 17 | `temporary_allowance` | id, target, granted_at, expires_at, reason | — |
| 18 | `focus_profile` / `focus_profile_entry` | id, name, mode / profile_id FK, target_type, target_id, effect | — |
| 19 | `focus_schedule` | id, profile_id FK, weekly_schedule_id FK, duration_min, break_min | — |
| 20 | `focus_session` | id, profile_id FK, planned_ms, actual_ms, state, started_at, ended_at, interruptions | — |
| 21 | `blocked_attempt` | id, at_wall, domain_id FK, reason(rule/limit/focus/safety), rule_id | No full URL |
| 22 | `content_safety_event` | id, at_wall, domain_id FK, signal(domain/url/title/image/video), score, action, mode | **No pixels, no URL path, no image URL** |
| 23 | `notification_log` | id, at_wall, kind, dedupe_key | Prevents repeated alerts |
| 24 | `preference` | key PK, value | Structured settings not in PrefService; privacy and notification settings |

Rules for the database:

- `PRAGMA foreign_keys=ON`; every FK has an index.
- All writes go in `sql::Transaction`s, batched every 30 s or on segment close.
- Migrations use `MetaTable` versions with one tested migration function per version step.
- Retention defaults (user-configurable): raw segments 90 days, rollups 2 years.
- A corruption callback triggers `RazeAndPoison` with a user notice. The weekly export backup is the recovery path.
- Export goes to JSON (and CSV for usage).
- "Clear all" deletes the DB file and the prefs keys.

## 9. Security architecture

1. **Process model unchanged.** Site isolation, the renderer sandbox and the GPU sandbox are untouched. We add no `--no-sandbox` paths. CI fails if any build flag weakens the sandbox.
2. **Rule of 2.** Untrusted input is never parsed in the browser process with unsafe code. Image pixels go only to a sandboxed utility process. The classification DB is parsed in the browser but is **signed** (Ed25519 signature verified before mmap) and has a fixed binary format with bounds checks and a fuzzer.
3. **Mojo IPC.**
   - Every interface from renderer or WebUI to the browser validates its inputs and treats the renderer as compromised. Rejected messages call `mojo::ReportBadMessage`.
   - Interfaces are bound per-frame with origin checks, so only `chrome://focus*` origins get the settings interfaces and only our blocked page gets the grant interface.
   - The renderer can **never** grant itself access.
4. **Data at rest.** The SQLite file lives in the user profile, protected by Windows user ACLs. Columns holding domains-visited history can be encrypted with OSCrypt (DPAPI). This is under evaluation: cost to queries versus benefit, and the alternative of whole-file encryption via an encrypted VFS is not in-tree.
5. **No network by default.**
   - Our features make **zero** network requests. The only network use is the signed classification DB and model updates, which download fixed files and send no history.
   - Google-integrated features are disabled or replaced (section 13.2).
   - A CI test asserts the network log of a scripted browsing run contains no first-party Focus endpoints except the update channel.
6. **Fuzzing and tests.** libFuzzer targets cover the schedule parser, the DB file loader and the Mojo handlers.
7. **Security patch cadence.** We track upstream Stable within 72 hours for security releases. This is the most important long-term security control for any Chromium fork.

## 10. Performance requirements (targets, all to be measured)

| Metric | Target | Method |
|---|---|---|
| Startup overhead added by Focus services | ≤ 30 ms cold, ≤ 10 ms warm | Lazy service creation; DB open off the UI thread |
| Navigation throttle cost | p95 ≤ 0.2 ms; no DB I/O | In-memory snapshot lookups |
| Tracking overhead | < 0.1% CPU at steady state | Event-driven, 5 s idle poll only while active |
| DB write volume | ≤ 1 transaction / 30 s while browsing | Batched |
| Dashboard load (90 days) | ≤ 150 ms query | Rollup tables |
| Image inference | p95 ≤ 30 ms per image on i5-1235U; utility RSS ≤ 60 MB | Benchmark harness |
| Video sampling (opt-in) | ≤ 3% CPU while playing | 1 frame / 3 s default |
| Memory overhead (no safety) | ≤ 15 MB browser process | Measured with `chrome://memory-internals`-style tooling and ETW |

## 11. Technical risks

| # | Risk | Severity | Mitigation |
|---|---|---|---|
| R1 | The build machine is under spec (7.7 GB RAM) | **Blocker** | Upgrade or use a dedicated build VM before Milestone 1 |
| R2 | Upstream churn: we rebase every 4 weeks, and APIs like the throttle registry and side panel change | High | Overlay layout, minimal patches, a patch-count budget, CI on each Stable |
| R3 | Security lag behind Stable | High | Release engineering process; automated rebase CI |
| R4 | NSFW dataset legality and ethics | **High / legal** | Counsel-reviewed sourcing, hash screening, no redistribution |
| R5 | NSFW accuracy (false positives on swimwear, medical and art content; false negatives on drawings) | High | Honest UI, user allowlists, sensitivity slider, region blur rather than page block for single images |
| R6 | DRM video is uninspectable | Medium (accepted) | Documented limitation |
| R7 | Codec patents (H.264/AAC) and Widevine licensing | **High / commercial** | Decide early: (a) ship without proprietary codecs (breaks some sites), (b) obtain licenses, (c) rely on OS Media Foundation codecs [To verify feasibility]. Widevine needs a Google agreement and VMP signing; without it Netflix and similar services won't play |
| R8 | Google services: Safe Browsing API terms, Sync unavailable to third-party builds, Google API keys | High | Disable Sync, use the Web Risk API (commercial) or a proxied SB, and remove keyed Google features |
| R9 | Bypass by another browser or clock change | Medium (product) | Positioned as a commitment device; clock-tamper detection; optional OS-level enforcement post-MVP |
| R10 | Classification list licensing (CC BY-SA share-alike) | Medium | Counsel review; keep the curated list as our own IP |
| R11 | Code signing and SmartScreen reputation | Medium | EV certificate early; signed installers from the first beta |
| R12 | Auto-update infrastructure | Medium | Use `chrome/updater` (Omaha 4) with our own server, or a simpler signed-delta updater [decide in M10] |
| R13 | Team size: a Chromium fork is a multi-engineer, multi-year commitment | High | Phased scope (section 12); MVP cut line |

## 12. Phased development plan and complexity

Effort is in engineer-weeks for an experienced Chromium engineer [Estimate, ±50%]. It assumes the build machine is resolved.

| Milestone | Deliverables | Effort | Depends on |
|---|---|---|---|
| **M1 Feasibility** | Toolchain; pinned M157 checkout; unmodified `chrome` built and launched; `//focus` gclient solution skeleton; a hello-world `chrome://focus` page and a no-op throttle compiled in; build docs | 2–3 | Build machine |
| **M2 Browser foundation** | Rebrand (name, icons, user-data dir, NTP); remove or disable Google-keyed services; settings entry points; verify the inherited essentials (tabs, bookmarks, history, downloads, permissions, incognito) with existing browser tests | 3–4 | M1 |
| **M3 Local architecture** | `FocusDatabase` + migrations; `ClassificationService` + DB loader + fuzzer; `RuleEngine` (pure); `FocusNavigationThrottle`; blocked page | 6–8 | M2 |
| **M4 Screen time** | Activity tracker state machine; segments, heartbeat, recovery; rollups; daily/weekly/monthly queries + unit and browser tests | 5–7 | M3 |
| **M5 Scheduling** | Weekly schedules, templates, copy-day, categories, temporary allowances, transition timer, open-tab re-evaluation; DST and time-zone test matrix | 4–6 | M3 |
| **M6 Focus** | Session engine, profiles, recurring schedules, toolbar button, reports | 3–4 | M5 |
| **M7 NSFW** | Renderer observer, Mojo, sandboxed TFLite service, Strict/Standard modes, events, false-positive flow; evaluation harness; video sampling spike | 8–12 | M3, legal gate R4 |
| **M8 Analytics & UI** | All WebUI screens (Lit/TS), charts, onboarding, notifications | 6–9 | M4–M7 |
| **M9 Privacy & security** | Export and deletion, encryption review, IPC audit, network-silence test, sandbox review | 3–4 | M8 |
| **M10 Release** | Perf profiling, installer (`mini_installer`), signing, updater, clean-VM install tests, release report | 4–6 | M9, R7/R8/R11 decisions |
| **Total** | | **≈ 44–63 engineer-weeks** | |

**MVP cut line (recommended for a first public beta):** M1–M6, plus M7's domain and heuristic layers and image detection in **Standard mode on `<img>` only**, plus M8 core screens, M9 and M10. Video sampling ships later as opt-in.

**Testing strategy:**

- `unit_tests`-style GTest targets for the pure engines.
- `browser_tests` (`InProcessBrowserTest`) for throttles, tracking and restore.
- `interactive_ui_tests` for focus and window activation.
- WebUI tests via Chromium's mocha harness.
- A separate model evaluation harness.

No test is reported as passing unless it was actually run.

## 13. Decisions I need from you

1. **Approve the base-layer decision** (section 3): a `//chrome` fork with a `//focus` overlay.
2. **Approve TypeScript + Lit over React** for WebUI (section 2.2.3).
3. **Build hardware:** a cloud VM (recommended: 32 vCPU / 64–128 GB / 1 TB, Windows) or a local workstation. Milestone 1 can't start on this laptop as configured.
4. **Commercial and licensing owners for R7 and R8** (codecs, Widevine, Google services). These decide what "modern media playback" means at launch.
5. **The private-browsing tracking policy** (section 2.2.4) and the **self-control threat model** (section 2.2.5).
6. **Product name**, used for branding, the user-data directory and the installer identity.

On approval I will create the documentation set from section 21 of the spec, seeded from this assessment, and begin Milestone 1.

## References

- Get the code (Windows): https://chromium.googlesource.com/chromium/src/+/main/docs/windows_build_instructions.md
- Release data: https://chromiumdash.appspot.com/fetch_releases?channel=Stable&platform=Windows
- `content/public/browser/navigation_throttle.h`
- `chrome/browser/supervised_user/classify_url_navigation_throttle.{h,cc}`
- `components/safe_search_api/safe_search_util.h`
- `ui/base/idle/idle.h`
- `sql/database.h`, `sql/meta_table.h`, `sql/transaction.h`
- `third_party/blink/public/web/web_element.h` (`ImageContents()`)
- `third_party/tflite/`
- `services/screen_ai/` (sandboxed ML service precedent)
- `components/safe_browsing/content/renderer/phishing_classifier/` (renderer visual features precedent)
- Chromium design docs: Multi-process architecture, Site Isolation, Mojo, Rule of 2: https://chromium.googlesource.com/chromium/src/+/main/docs/security/rule-of-2.md

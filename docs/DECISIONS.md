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

## ADR-005: UT1 lists for large-scale website categories (2026-11-12)

**Source.** UT1 blacklists by Fabrice Prigent, Université Toulouse Capitole (https://dsi.ut-capitole.fr/blacklists/). The licence is **CC BY-SA 4.0**, confirmed by the `LICENSE.pdf` in the archive. The archive downloaded on 2026-11-12 was 26.6 MB, SHA-256 `2982C5C5AA9F2251AECD53EAF9F82C8187FC037EF62C348A4BFDE4212975312D`.

**What we import.** `scripts/build-domain-db.mjs` maps 23 UT1 categories to ours, giving **4,796,038 domains** (4.6 M of them adult). It validates every hostname (2,101 lines skipped) and writes `data/generated/domains.db`, a read-only SQLite file of 158 MB.

Deliberately excluded:

- `mixed_adult`: mainstream sites with some adult content.
- `lingerie`.
- `sexual_education`: must never be treated as adult.
- malware/phishing and similar: no matching category yet. A strong candidate for a future security layer.

**Precedence.** User overrides come first. Then, for each host from most to least specific, the curated list and then UT1. So `name.tumblr.com` (listed adult) is blocked while `tumblr.com` is not.

**Obligations (CC BY-SA 4.0).**

- Attribution is shown on the About and Content safety pages and in `data/generated/NOTICE.txt`.
- The adapted database must be distributed under CC BY-SA 4.0 with that notice.
- The application code is not affected.

**Not committed to git** (158 MB). It's built locally with `npm run data:ut1 <extracted folder>` and in CI. If it's absent, the app falls back to the 758-domain curated list.

**Known judgement calls.** UT1 lists a few mixed sites as adult (for example pixiv.net). Users can correct any site in Content safety.

## ADR-004: Image-based NSFW detection deferred (2026-11-12)

Not in the first release. The UI says so explicitly. Content safety uses three layers:

1. The local domain list.
2. Page self-labels (RTA meta tag).
3. Explicit page titles.

Adding image classification needs:

- A model whose license allows commercial use.
- An evaluation set that is legally sourced. This is a legal gate; see TECHNICAL_ASSESSMENT §7.4.
- Measured accuracy and latency.

## ADR-006: Page-level ("dynamic") classification for mixed-content sites (2026-11-17)

**Context.** Domain categories are right for most sites but wrong for platforms whose content varies: a JEE physics lecture on YouTube was counted (and blocked) as "Video streaming". Listing every channel or page by hand doesn't scale.

**Decision.** For sites whose domain category is video, social, entertainment or other (and only when the user hasn't fixed the site's category), each page is classified from what it shows (`src/main/engine/pageClassifier.ts`):

1. The user's rule for the creator/channel ("always count Physics Wallah as Education"), set from the toolbar chip.
2. The platform's own label (YouTube's category), trusted only when it belongs to the video in the address bar.
3. Weighted keyword scoring over the title, channel, headings, description, keywords and search query; it must be confident (minimum score and share), otherwise the domain category stands.

Signals are read in an isolated world and are plain text; nothing leaves the device. Safety categories are never produced or relaxed by this path.

**Enforcement.** A block that depends only on category (category schedule, focus profile, category limit) is deferred on these sites: the page loads muted, is classified, then is either allowed (audio restored) or replaced by the blocked page, typically within 1–2 s. Site rules and content safety still block before the request is sent. Time is tracked under the page's category; a category change on the same site starts a new segment without counting a new visit.

**Consequences.** A distracting page on a mixed site may be visible for a moment before it's blocked. Keyword lists are English-and-Indian-exam heavy and will need tuning; corrections from the chip fix individual channels immediately.

# Product Requirements

**Status:** baseline approved 2026-11-12. This summarises the founding specification. When this file and the specification differ, the specification wins.

## Vision

A Chromium-native desktop browser that helps people control **which** sites they use, **when**, and **for how long**. It runs local-first and has no account requirement.

## Target users

People aged 18–35: students, professionals, developers, freelancers, remote workers, and anyone trying to cut down on social-media or adult-content use. Individuals first; no enterprise features in the MVP.

## Capability areas

| Area | Key requirements | Design doc |
|---|---|---|
| Everyday browsing | Full Chromium browser: tabs, groups, windows, bookmarks, history, downloads, permissions, private browsing, printing, zoom, session restore | SYSTEM_ARCHITECTURE.md |
| Screen time | Per-site and per-category active time; daily, weekly, monthly and custom ranges; visits; idle excluded | SCREEN_TIME_TRACKING.md |
| Scheduling | Independent schedule for each weekday; multiple allow/block windows; templates; copy-day; category schedules; temporary access (5/10/15/30/custom minutes) | SCHEDULING_ENGINE.md |
| Blocking | Browser-level enforcement covering redirects, subdomains, all tabs and windows, restore, restarts, time-zone and DST changes | WEBSITE_BLOCKING_ENGINE.md |
| Limits | Daily and weekly limits for total, category and site; 80% and 100% alerts | SCREEN_TIME_TRACKING.md |
| Focus | 25/45/60/90/custom sessions; pause, resume and breaks; profiles; recurring schedules; history | SYSTEM_ARCHITECTURE.md |
| Content safety | Local domain DB, URL and title heuristics, on-device image classifier, optional video sampling, SafeSearch, allowlists, false-positive handling | NSFW_DETECTION.md |
| Analytics | Dashboards built only from real local data | SCREEN_TIME_TRACKING.md |
| Notifications | Local alerts with configurable thresholds, quiet hours and categories | SYSTEM_ARCHITECTURE.md |
| Privacy | Local-first; view, export and delete data; no URL or image upload | PRIVACY.md |

## Product decisions taken in the assessment

1. **Private windows:** blocking and safety apply. Usage counts toward limits but is never written as per-domain history.
2. **Threat model:** this is a commitment device for adults, not tamper-proof parental control. It adds friction (lock mode, cooldowns, clock-tamper detection) and doesn't claim a user with admin rights can't bypass it.
3. **UI stack:** Chromium WebUI with TypeScript and Lit. No React.

## Acceptance criteria

These are the 21 criteria in the specification, §20. They are tracked per milestone in DEVELOPMENT_ROADMAP.md.

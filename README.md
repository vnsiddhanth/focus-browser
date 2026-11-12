# Focus Browser

A privacy-first desktop browser built on the official Chromium source. It adds screen-time tracking, day-wise website scheduling, focus sessions and on-device content safety.

> Browse with intention. Stay focused. Protect your digital wellbeing. Own your data.

**Status:** Milestone 1 (Chromium feasibility) is in progress. No product feature is implemented yet. See [docs/DEVELOPMENT_ROADMAP.md](docs/DEVELOPMENT_ROADMAP.md) for exact status.

## What this repository is

This repository is the **Focus overlay**: product code that lives at `//focus` inside a pinned Chromium checkout. Upstream Chromium is never vendored here.

```
D:\src\chromium\src\            upstream Chromium, pinned to CHROMIUM_VERSION
D:\src\chromium\src\focus\  ->  junction to this repository
```

The design rationale is in [docs/TECHNICAL_ASSESSMENT.md](docs/TECHNICAL_ASSESSMENT.md) §3.

## Quick start (Windows 10/11 x64)

The full instructions are in [docs/CHROMIUM_INTEGRATION.md](docs/CHROMIUM_INTEGRATION.md#building). In short:

1. Install Visual Studio 2026 with *Desktop development with C++* and *MFC/ATL*, plus Windows 11 SDK 10.0.28000.2270 and its Debugging Tools.
2. Clone depot_tools to `D:\src\depot_tools`.
3. Run the read-only preflight: `powershell -ExecutionPolicy Bypass -File scripts\win\check_build_machine.ps1`
4. Bootstrap (git config, depot_tools, pinned sync, patches): `powershell -ExecutionPolicy Bypass -File scripts\win\bootstrap_build_machine.ps1`
5. From `cmd.exe`: `scripts\win\build.cmd Debug chrome focus_unittests`

Hardware: at least 16 GB RAM is strongly recommended. Builds are not practical below 8 GB.

## Documentation

| Document | Purpose |
|---|---|
| [TECHNICAL_ASSESSMENT](docs/TECHNICAL_ASSESSMENT.md) | Approved architecture and feasibility report |
| [PRODUCT_REQUIREMENTS](docs/PRODUCT_REQUIREMENTS.md) | Product scope and acceptance criteria |
| [SYSTEM_ARCHITECTURE](docs/SYSTEM_ARCHITECTURE.md) | Components, processes, data flow |
| [CHROMIUM_INTEGRATION](docs/CHROMIUM_INTEGRATION.md) | Build, upstream pin, every upstream patch |
| [DATABASE_SCHEMA](docs/DATABASE_SCHEMA.md) | Local SQLite schema and migrations |
| [WEBSITE_BLOCKING_ENGINE](docs/WEBSITE_BLOCKING_ENGINE.md) | Enforcement design |
| [SCHEDULING_ENGINE](docs/SCHEDULING_ENGINE.md) | Weekly schedule semantics, DST, overrides |
| [SCREEN_TIME_TRACKING](docs/SCREEN_TIME_TRACKING.md) | Active-time measurement policy |
| [NSFW_DETECTION](docs/NSFW_DETECTION.md) | Content-safety layers and limitations |
| [SECURITY](docs/SECURITY.md) | Security architecture and process |
| [PRIVACY](docs/PRIVACY.md) | Data handling commitments |
| [TESTING](docs/TESTING.md) | Test strategy and executed results |
| [DEVELOPMENT_ROADMAP](docs/DEVELOPMENT_ROADMAP.md) | Milestones and live status |
| [RELEASE_GUIDE](docs/RELEASE_GUIDE.md) | Packaging, signing, updates |

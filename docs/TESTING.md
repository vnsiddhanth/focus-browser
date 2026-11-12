# Testing

**Rule:** a test counts as passing only if it was executed on a real build. The log below records actual runs.

## Test layers

| Layer | Framework | Target |
|---|---|---|
| Pure engines (rules, tracking state machine, aggregation, DB migrations) | GTest (`//testing/gtest`), `base::test::TaskEnvironment` mock time | `focus_unittests` |
| Browser integration (throttle, restore, multi-window, incognito) | `InProcessBrowserTest` | `focus_browsertests` |
| Focus / activation | Interactive UI tests | `focus_interactive_ui_tests` |
| WebUI | Chromium WebUI mocha harness | WebUI test targets |
| Parsers | libFuzzer | `focus_*_fuzzer` |
| NSFW model | Offline evaluation harness | `tools/safety_eval` |

The required case lists are in the specification §18 and in each engine document.

## Execution log

| Date | Build | Suite | Result |
|---|---|---|---|
| 2026-11-12 | n/a (script) | `scripts/win/check_build_machine.ps1` on the dev laptop | Ran; correctly reported 5 FAILs (expected) |
| 2026-11-12 | n/a (script) | `scripts/apply_patches.py` against the M157 reference tree, run twice | Applied 0001, then correctly skipped it; tree reset |
| — | — | `focus_unittests` (16 tests) | **Not run: not compiled yet** |

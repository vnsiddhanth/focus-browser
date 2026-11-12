# System Architecture

**Status:** design approved; not implemented.

## Layering

```
+-------------------------------------------------------------+
|  WebUI (TS + Lit): chrome://focus, -schedules, -safety, ...  |  renderer (WebUI process)
+-------------------------- Mojo -----------------------------+
|  //focus/browser  (browser process, per-profile KeyedServices)|
|   FocusDatabase      ClassificationService   RuleEngine       |
|   ActivityTracker    LimitsService           FocusSessionSvc  |
|   SafetyCoordinator  FocusNotificationSvc    FocusNavThrottle |
+-------------------------------------------------------------+
|  //chrome  (unchanged except for registered hooks)           |
|  //content //net //sql //ui //components                     |
+-------------------------------------------------------------+
   ^ Mojo                                   ^ Mojo
 renderer: focus::SafetyFrameObserver      utility: focus SafetyService (TFLite, sandboxed)
```

## Components

| Component | Process / thread | Responsibility |
|---|---|---|
| `FocusDatabase` | Browser, own `SequencedTaskRunner` (MayBlock) | SQLite access, migrations, batching |
| `ClassificationService` | Browser UI thread (read-only mmap) | Maps domain to categories; applies user overrides |
| `RuleEngine` | Pure library | Evaluates (rules, civil time, usage, focus) to a verdict; computes the next transition |
| `FocusNavigationThrottle` | Browser UI thread | Enforces verdicts on navigations and redirects |
| `RuleScheduler` | Browser UI thread | Arms transition timers and re-evaluates open tabs |
| `ActivityTracker` | Browser UI thread | Active-time state machine; emits segments |
| `LimitsService` | Browser UI thread | Consumes usage deltas; triggers alerts and blocks |
| `FocusSessionService` | Browser UI thread | Session state machine and profiles |
| `SafetyCoordinator` | Browser | Brokers renderer image requests to the utility service; rate limits |
| `SafetyFrameObserver` | Renderer | Extracts and downsamples images; applies blur |
| `SafetyService` | Utility process, sandboxed | TFLite inference |
| `FocusNotificationService` | Browser | Builds local notifications via `NotificationDisplayService` |

## Key invariants

1. The navigation path never touches disk. Verdicts come from in-memory snapshots.
2. The renderer never decides policy. Every grant, unblock or settings change is validated in the browser process.
3. Untrusted pixels are processed only in sandboxed processes.
4. No Focus feature makes a network request except signed DB and model updates.

Integration details are in CHROMIUM_INTEGRATION.md. Engine semantics are in the per-engine documents.

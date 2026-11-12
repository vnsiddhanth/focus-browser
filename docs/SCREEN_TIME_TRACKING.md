# Screen-Time Tracking

**Status:** design approved; implemented in M4.

## Active-time policy (user-facing contract)

Time is credited to **exactly one site at a time**, and only while all of these hold:

1. A Focus Browser window is the foreground window of the operating system.
2. The site is in the **active tab** of that window.
3. You are not idle. Idle means no keyboard or mouse input for the idle threshold (default 2 minutes, adjustable from 30 seconds to 30 minutes).
   - Exception: while the active tab is playing video or audio, the idle cut-off is extended up to a cap (default 30 minutes).
4. The screen is not locked and the computer is not asleep.

These are **not** counted:

- Background tabs.
- Other windows.
- Minimised windows.
- Internal pages (`chrome://`, the blocked page).
- Time before an idle period is detected: the segment is closed retroactively at the moment input stopped.

Picture-in-picture video counts by default and can be turned off.

**Private windows:** time counts toward your limits, but no per-site history is saved.

## Mechanics

**Input signals**

| Signal | Source |
|---|---|
| Browser activation | `BrowserListObserver` |
| Active tab | `TabStripModelObserver` |
| Committed page | `WebContentsObserver::PrimaryPageChanged` |
| Visibility and media | `WebContentsObserver` |
| Idle and lock | `ui::CalculateIdleTime`, `ui::CheckIdleStateIsLocked`, `ui::AddScreenLockCallback` |
| Sleep and wake | `base::PowerMonitor` |
| Time zone | `device::TimeZoneMonitor` |

**Segment handling**

- Durations are measured with `base::TimeTicks` (monotonic). Wall time only anchors the segment and determines its day.
- Segments are split at local midnight.
- Idle is polled every 5 seconds, and only while a segment is open.

**Visits:** a new visit starts when the active site changes, or when the same site becomes active again after more than 30 minutes.

## Durability

- While a segment is open, a heartbeat is written every 30 seconds.
- After a crash, an open segment is closed at its last heartbeat. Worst case, up to 30 seconds are lost. Time is **never over-counted**.
- A suspend without a delivered `OnSuspend` is detected on resume as a monotonic gap and handled the same way.

## Reports

**Daily, weekly and monthly reports** come from the `daily_*` rollups. Custom ranges are day-granular.

| Metric | Definition |
|---|---|
| Total time | Sum of active time |
| Productive / distracting time | Based on category productivity: +1 productive, −1 distracting, user-editable |
| Average session duration | Total active time divided by visits |
| Change vs previous period | Same-length period immediately before |

Every number on a dashboard is a query over these tables. No chart may use synthetic data.

## Limits and alerts

`LimitsService` receives usage deltas and fires notifications at the configured thresholds (default 80% and 100%). At 100%, it triggers a rule re-evaluation, which blocks the site through the blocking engine.

# Scheduling Engine

**Status:** design approved; implemented in M5.

## Model

- A `WeeklySchedule` holds 7 `DayPolicy` values, Monday (0) to Sunday (6).
- `DayPolicy` is one of `ALLOW_ALL`, `BLOCK_ALL`, or `WINDOWS[]`. Each window is `{start_min, end_min, effect}`, with `0 ≤ start < end ≤ 1440` in civil minutes.
- **Allow-window days:** if a day has any ALLOW window, any time outside the allow windows is blocked.
- **Block-window days:** if a day has only BLOCK windows, any time outside them is allowed.
- **Overlap:** where an ALLOW and a BLOCK window overlap, **BLOCK wins**. The editor warns about overlaps.
- **Overnight windows** (e.g. 22:00–02:00) are stored as two windows on consecutive days. The editor shows them as one.
- Templates and "copy Monday to …" are editor operations over these structures.

## Evaluation

```
Verdict Evaluate(const RuleSnapshot&, const Usage&, const FocusState&, base::Time now)
base::Time NextTransition(const RuleSnapshot&, const Usage&, const FocusState&, base::Time now)
```

Both are pure functions with no globals. The civil time comes from ICU using the zone in effect at `now`.

### Precedence (highest first; the first decisive result wins)

1. Unexpired temporary allowance for the host or its category.
2. User allowlist entry.
3. Always-on content-safety block (for example the adult category in the default policy).
4. Active focus session restriction.
5. Exhausted daily or weekly limit.
6. Site schedule.
7. Category schedule.
8. Default: allow.

Every verdict carries the rule ID and the reason, for the blocked page and `blocked_attempt`.

## Time zone and DST

- Schedules are wall-clock. A window that falls inside a spring-forward gap is empty for that day. A window inside a fall-back repeat applies to both occurrences.
- On a time-zone change (via `device::TimeZoneMonitor`), the engine re-evaluates and re-arms the timer immediately.
- Clock jumps are detected by comparing `base::Time` with `base::TimeTicks` progress, then the engine re-evaluates.
- **Lock mode:** a backwards wall-clock jump of more than 5 minutes is logged, and enforcement uses the stricter result.

## Temporary allowances

- Durations: 5, 10, 15 or 30 minutes, or a custom value (1–240 minutes).
- Stored with `expires_at` in UTC. Elapsed wall time consumes the allowance, including sleep.
- Expiry is enforced by the transition timer and checked lazily on every evaluation.

## Test matrix (required before M5 is marked done)

| Area | Cases |
|---|---|
| Weekdays | Every weekday with each mode |
| Windows | Multiple windows per day; boundary minutes (start inclusive, end exclusive) |
| Time | Midnight crossing; overnight windows |
| Zones and DST | America/New_York, Europe/London, Australia/Lord_Howe (30-min DST), Asia/Kolkata |
| Overrides | Allowance expiry during an open tab |
| Persistence | Restart persistence |

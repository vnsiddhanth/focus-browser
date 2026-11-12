import type { DayPolicy, TimeWindow, Weekday, WeeklySchedule } from '../../shared/model';

/** Monday = 0 ... Sunday = 6 for a Date in the system's local time zone. */
export function localWeekday(d: Date): Weekday {
  return ((d.getDay() + 6) % 7) as Weekday;
}

/** Minutes since local midnight (civil wall-clock time). */
export function localMinute(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}

/**
 * Whether a day policy blocks at `minute`.
 *
 * Semantics (docs/SCHEDULING_ENGINE.md):
 *  - allow_all / block_all are what they say.
 *  - windows: if the day has any ALLOW window, time outside the allow windows
 *    is blocked; if it has only BLOCK windows, time outside them is allowed.
 *    A BLOCK window overlapping an ALLOW window wins.
 */
export function dayBlocksAt(policy: DayPolicy, minute: number): boolean {
  switch (policy.mode) {
    case 'allow_all':
      return false;
    case 'block_all':
      return true;
    case 'windows': {
      const inWindow = (w: TimeWindow) => minute >= w.start && minute < w.end;
      if (policy.windows.some((w) => w.effect === 'block' && inWindow(w))) return true;
      const allows = policy.windows.filter((w) => w.effect === 'allow');
      if (allows.length === 0) return false;
      return !allows.some(inWindow);
    }
  }
}

/** Whether the schedule blocks at the given local time. */
export function scheduleBlocksAt(schedule: WeeklySchedule, at: Date): boolean {
  const policy = schedule[localWeekday(at)];
  return policy ? dayBlocksAt(policy, localMinute(at)) : false;
}

/**
 * The next instant (epoch ms, at a minute boundary) when the schedule's
 * verdict changes, searching up to 8 days ahead. Null if it never changes.
 *
 * Steps through *real* minutes (epoch time), evaluating each in local wall
 * time. Stepping wall-clock minutes instead would skip the repeated hour when
 * clocks fall back (01:59 EDT + 1 wall minute = 02:00 EST), reporting changes
 * up to an hour late. All real-world UTC offsets are whole minutes.
 */
export function nextScheduleChange(schedule: WeeklySchedule, now: Date): number | null {
  const current = scheduleBlocksAt(schedule, now);
  let t = Math.floor(now.getTime() / 60_000) * 60_000;
  for (let i = 0; i < 8 * 24 * 60 + 120; i++) {
    t += 60_000;
    if (scheduleBlocksAt(schedule, new Date(t)) !== current) return t;
  }
  return null;
}

export function allowAllWeek(): WeeklySchedule {
  return Array.from({ length: 7 }, () => ({ mode: 'allow_all' }) as DayPolicy);
}

export function blockAllWeek(): WeeklySchedule {
  return Array.from({ length: 7 }, () => ({ mode: 'block_all' }) as DayPolicy);
}

/** Validates untrusted schedule input (from IPC or storage). Throws on invalid data. */
export function validateSchedule(input: unknown): WeeklySchedule {
  if (!Array.isArray(input) || input.length !== 7) throw new Error('schedule must have 7 days');
  return input.map((day, i): DayPolicy => {
    if (!day || typeof day !== 'object') throw new Error(`day ${i}: invalid`);
    const mode = (day as { mode?: unknown }).mode;
    if (mode === 'allow_all' || mode === 'block_all') return { mode };
    if (mode !== 'windows') throw new Error(`day ${i}: invalid mode`);
    const windows = (day as { windows?: unknown }).windows;
    if (!Array.isArray(windows) || windows.length > 24) throw new Error(`day ${i}: invalid windows`);
    return {
      mode,
      windows: windows.map((w, j): TimeWindow => {
        const { start, end, effect } = (w ?? {}) as Record<string, unknown>;
        if (
          !Number.isInteger(start) || !Number.isInteger(end) ||
          (start as number) < 0 || (end as number) > 1440 || (start as number) >= (end as number) ||
          (effect !== 'allow' && effect !== 'block')
        ) {
          throw new Error(`day ${i} window ${j}: invalid`);
        }
        return { start: start as number, end: end as number, effect };
      }),
    };
  });
}

export function formatMinute(m: number): string {
  const h = Math.floor(m / 60) % 24;
  const mm = m % 60;
  const suffix = h < 12 ? 'AM' : 'PM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mm.toString().padStart(2, '0')} ${suffix}`;
}

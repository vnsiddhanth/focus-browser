import { describe, expect, it } from 'vitest';
import type { DayPolicy, WeeklySchedule } from '../../shared/model';
import { localDay } from '../db';
import { daysBetween, rangeFor } from './reports';
import { nextScheduleChange, scheduleBlocksAt } from './schedule';
import { ActivityTracker, DEFAULT_TRACKER_CONFIG, type OpenSegment, type SegmentSink } from './tracker';

// These tests only make sense in specific zones. `npm run test:tz` runs the
// whole suite under each zone; under other zones they are skipped.
const TZ = process.env.TZ ?? '';
const utc = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(Date.UTC(y, mo - 1, d, h, mi));

/** Same policy on every day, so the weekday doesn't matter. */
const everyDay = (p: DayPolicy): WeeklySchedule => Array.from({ length: 7 }, () => structuredClone(p));
const blockWin = (start: number, end: number) => everyDay({ mode: 'windows', windows: [{ start, end, effect: 'block' }] });
const allowWin = (start: number, end: number) => everyDay({ mode: 'windows', windows: [{ start, end, effect: 'allow' }] });

describe.runIf(TZ === 'America/New_York')('DST: America/New_York', () => {
  // Spring forward 2026-03-08 02:00 EST -> 03:00 EDT (07:00 UTC).
  // Fall back   2026-11-01 02:00 EDT -> 01:00 EST (06:00 UTC).

  it('a block window inside the spring-forward gap never applies that day', () => {
    const s = blockWin(120, 180); // 02:00-03:00 does not exist on 2026-03-08
    const before = utc(2026, 3, 8, 6, 59); // 01:59 EST
    const after = utc(2026, 3, 8, 7, 0); // 03:00 EDT
    expect(scheduleBlocksAt(s, before)).toBe(false);
    expect(scheduleBlocksAt(s, after)).toBe(false);
    // Next change is the next day's 02:00 EDT, not a phantom one on the 8th.
    expect(nextScheduleChange(s, before)).toBe(utc(2026, 3, 9, 6, 0).getTime());
  });

  it('a window spanning the gap is shorter in real time but ends at its wall time', () => {
    const s = blockWin(90, 240); // 01:30-04:00 wall
    expect(scheduleBlocksAt(s, utc(2026, 3, 8, 6, 45))).toBe(true); // 01:45 EST
    expect(scheduleBlocksAt(s, utc(2026, 3, 8, 7, 30))).toBe(true); // 03:30 EDT
    expect(nextScheduleChange(s, utc(2026, 3, 8, 6, 45))).toBe(utc(2026, 3, 8, 8, 0).getTime()); // 04:00 EDT
  });

  it('a block window in the repeated fall-back hour applies to both occurrences', () => {
    const s = blockWin(60, 120); // 01:00-02:00 wall
    expect(scheduleBlocksAt(s, utc(2026, 11, 1, 5, 30))).toBe(true); // 01:30 EDT
    expect(scheduleBlocksAt(s, utc(2026, 11, 1, 6, 30))).toBe(true); // 01:30 EST
    // Blocked continuously through both hours; first allowed instant is 02:00 EST.
    expect(nextScheduleChange(s, utc(2026, 11, 1, 5, 30))).toBe(utc(2026, 11, 1, 7, 0).getTime());
  });

  it('finds a change inside the repeated hour (wall clock goes backwards)', () => {
    const s = allowWin(90, 120); // allowed 01:30-02:00 wall, blocked otherwise
    // 01:45 EDT is allowed; at 06:00 UTC the wall clock jumps back to 01:00 EST, which is blocked.
    expect(scheduleBlocksAt(s, utc(2026, 11, 1, 5, 45))).toBe(false);
    expect(nextScheduleChange(s, utc(2026, 11, 1, 5, 45))).toBe(utc(2026, 11, 1, 6, 0).getTime());
  });

  it('local days and week ranges are unaffected by DST', () => {
    expect(localDay(utc(2026, 11, 1, 4, 30).getTime())).toBe('2026-11-01'); // 00:30 EDT
    expect(localDay(utc(2026, 11, 2, 4, 30).getTime())).toBe('2026-11-01'); // 23:30 EST
    expect(daysBetween('2026-10-31', '2026-11-02')).toHaveLength(3);
    expect(rangeFor('thisWeek', new Date(2026, 10, 4))).toEqual({ from: '2026-11-02', to: '2026-11-04' });
  });

  it('tracker splits at local midnight and keeps exact real duration across fall-back', () => {
    const segs: (OpenSegment & { end?: number })[] = [];
    const sink: SegmentSink = {
      open: (s) => segs.push({ ...s }),
      heartbeat: () => {},
      close: (id, end) => { segs[id - 1]!.end = end; },
    };
    let clock = utc(2026, 11, 1, 3, 0).getTime(); // Oct 31 23:00 EDT
    const tr = new ActivityTracker(sink, DEFAULT_TRACKER_CONFIG, () => clock);
    tr.update({ host: 'a.com', category: 'other', isPrivate: false, windowFocused: true, idleSeconds: 0, mediaPlaying: false, locked: false, suspended: false });
    clock = utc(2026, 11, 1, 7, 0).getTime(); // Nov 1 02:00 EST (4 real hours later)
    tr.tick();
    tr.flush();
    expect(segs.map((s) => localDay(s.startedAt))).toEqual(['2026-10-31', '2026-11-01']);
    expect(segs[0]!.end! - segs[0]!.startedAt).toBe(60 * 60_000); // 23:00 -> 00:00
    expect(segs[1]!.end! - segs[1]!.startedAt).toBe(3 * 60 * 60_000); // 00:00 EDT -> 02:00 EST = 3 real hours
  });
});

describe.runIf(TZ === 'Europe/London')('DST: Europe/London', () => {
  // Spring forward 2026-03-29 01:00 GMT -> 02:00 BST. Fall back 2026-10-25 02:00 BST -> 01:00 GMT.
  it('handles the spring gap and the repeated autumn hour', () => {
    const gap = blockWin(60, 120); // 01:00-02:00 doesn't exist on 29 March
    expect(scheduleBlocksAt(gap, utc(2026, 3, 29, 0, 59))).toBe(false);
    expect(scheduleBlocksAt(gap, utc(2026, 3, 29, 1, 0))).toBe(false); // 02:00 BST
    const repeat = blockWin(60, 120);
    expect(scheduleBlocksAt(repeat, utc(2026, 10, 25, 0, 30))).toBe(true); // 01:30 BST
    expect(scheduleBlocksAt(repeat, utc(2026, 10, 25, 1, 30))).toBe(true); // 01:30 GMT
    expect(nextScheduleChange(repeat, utc(2026, 10, 25, 0, 30))).toBe(utc(2026, 10, 25, 2, 0).getTime());
  });
});

describe.runIf(TZ === 'Australia/Lord_Howe')('DST: Australia/Lord_Howe (30-minute shift)', () => {
  // Fall back 2026-04-05 02:00 (+11) -> 01:30 (+10:30): 01:30-02:00 repeats.
  it('a window in the repeated half hour applies to both occurrences', () => {
    const s = blockWin(90, 120); // 01:30-02:00 wall
    expect(scheduleBlocksAt(s, utc(2026, 4, 4, 14, 45))).toBe(true); // 01:45 (+11)
    expect(scheduleBlocksAt(s, utc(2026, 4, 4, 15, 15))).toBe(true); // 01:45 (+10:30)
    expect(scheduleBlocksAt(s, utc(2026, 4, 4, 15, 31))).toBe(false); // 02:01 (+10:30)
  });
});

describe.runIf(TZ === 'Asia/Kolkata')('No-DST zone: Asia/Kolkata', () => {
  it('days are always 24 hours', () => {
    const s = blockWin(0, 60);
    expect(nextScheduleChange(s, utc(2026, 3, 7, 19, 0))).toBe(utc(2026, 3, 7, 19, 30).getTime()); // 00:30 -> 01:00 IST
  });
});

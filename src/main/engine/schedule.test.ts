import { describe, expect, it } from 'vitest';
import type { WeeklySchedule } from '../../shared/model';
import { dayBlocksAt, localWeekday, nextScheduleChange, scheduleBlocksAt, validateSchedule } from './schedule';

// Local-time constructor: 2026-11-16 is a Monday.
const at = (day: number, h: number, m = 0) => new Date(2026, 10, 16 + day, h, m);

/** The example from the product spec, §7.1 (Instagram). */
const instagram: WeeklySchedule = [
  { mode: 'block_all' }, // Mon
  { mode: 'windows', windows: [{ start: 18 * 60, end: 20 * 60, effect: 'allow' }] }, // Tue
  { mode: 'block_all' }, // Wed
  { mode: 'windows', windows: [{ start: 18 * 60, end: 20 * 60, effect: 'allow' }] }, // Thu
  { mode: 'windows', windows: [{ start: 18 * 60, end: 22 * 60, effect: 'allow' }] }, // Fri
  {
    mode: 'windows',
    windows: [
      { start: 10 * 60, end: 12 * 60, effect: 'allow' },
      { start: 18 * 60, end: 22 * 60, effect: 'allow' },
    ],
  }, // Sat
  { mode: 'windows', windows: [{ start: 10 * 60, end: 12 * 60, effect: 'allow' }] }, // Sun
];

describe('localWeekday', () => {
  it('uses Monday = 0', () => {
    expect(localWeekday(at(0, 9))).toBe(0);
    expect(localWeekday(at(6, 9))).toBe(6);
  });
});

describe('spec example schedule', () => {
  it('blocks all of Monday and Wednesday', () => {
    expect(scheduleBlocksAt(instagram, at(0, 0))).toBe(true);
    expect(scheduleBlocksAt(instagram, at(0, 19))).toBe(true);
    expect(scheduleBlocksAt(instagram, at(2, 19))).toBe(true);
  });
  it('allows Tuesday 6-8 PM only, with end exclusive', () => {
    expect(scheduleBlocksAt(instagram, at(1, 17, 59))).toBe(true);
    expect(scheduleBlocksAt(instagram, at(1, 18, 0))).toBe(false);
    expect(scheduleBlocksAt(instagram, at(1, 19, 59))).toBe(false);
    expect(scheduleBlocksAt(instagram, at(1, 20, 0))).toBe(true);
  });
  it('supports multiple allow windows on Saturday', () => {
    expect(scheduleBlocksAt(instagram, at(5, 11))).toBe(false);
    expect(scheduleBlocksAt(instagram, at(5, 15))).toBe(true);
    expect(scheduleBlocksAt(instagram, at(5, 21))).toBe(false);
    expect(scheduleBlocksAt(instagram, at(5, 23))).toBe(true);
  });
  it('finds the next change across midnight and days', () => {
    // Monday 10:00 (blocked all day) -> Tuesday 18:00.
    expect(nextScheduleChange(instagram, at(0, 10))).toBe(at(1, 18).getTime());
    // Tuesday 19:30 (allowed) -> Tuesday 20:00.
    expect(nextScheduleChange(instagram, at(1, 19, 30))).toBe(at(1, 20).getTime());
  });
});

describe('block windows', () => {
  it('only-block windows allow the rest of the day', () => {
    const p = { mode: 'windows' as const, windows: [{ start: 540, end: 1080, effect: 'block' as const }] };
    expect(dayBlocksAt(p, 539)).toBe(false);
    expect(dayBlocksAt(p, 540)).toBe(true);
    expect(dayBlocksAt(p, 1080)).toBe(false);
  });
  it('block overrides an overlapping allow', () => {
    const p = {
      mode: 'windows' as const,
      windows: [
        { start: 600, end: 720, effect: 'allow' as const },
        { start: 660, end: 690, effect: 'block' as const },
      ],
    };
    expect(dayBlocksAt(p, 630)).toBe(false);
    expect(dayBlocksAt(p, 670)).toBe(true);
    expect(dayBlocksAt(p, 700)).toBe(false);
  });
  it('end of day window reaches midnight', () => {
    const p = { mode: 'windows' as const, windows: [{ start: 1380, end: 1440, effect: 'block' as const }] };
    expect(dayBlocksAt(p, 1439)).toBe(true);
  });
});

describe('never-changing schedules', () => {
  it('returns null', () => {
    const all = Array.from({ length: 7 }, () => ({ mode: 'block_all' as const }));
    expect(nextScheduleChange(all, at(0, 1))).toBeNull();
  });
});

describe('validateSchedule', () => {
  it('accepts valid input', () => {
    expect(validateSchedule(instagram)).toEqual(instagram);
  });
  it('rejects wrong lengths, modes and windows', () => {
    expect(() => validateSchedule([])).toThrow();
    expect(() => validateSchedule(Array(7).fill({ mode: 'nope' }))).toThrow();
    expect(() =>
      validateSchedule(Array(7).fill({ mode: 'windows', windows: [{ start: 600, end: 500, effect: 'allow' }] })),
    ).toThrow();
    expect(() =>
      validateSchedule(Array(7).fill({ mode: 'windows', windows: [{ start: 0, end: 1441, effect: 'allow' }] })),
    ).toThrow();
  });
});

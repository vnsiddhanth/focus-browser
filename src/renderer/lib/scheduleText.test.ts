import { describe, expect, it } from 'vitest';
import type { DayPolicy, WeeklySchedule } from '../../shared/model';
import { describeDay, describeWeek, describeWeekSentence, shortTime, statusText, whenText } from './scheduleText';

const block = (start: number, end: number): DayPolicy => ({ mode: 'windows', windows: [{ start, end, effect: 'block' }] });
const allow = (start: number, end: number): DayPolicy => ({ mode: 'windows', windows: [{ start, end, effect: 'allow' }] });
const ALL: DayPolicy = { mode: 'allow_all' };
const NONE: DayPolicy = { mode: 'block_all' };

describe('shortTime', () => {
  it('formats compact 12-hour times', () => {
    expect(shortTime(0)).toBe('midnight');
    expect(shortTime(720)).toBe('noon');
    expect(shortTime(540)).toBe('9 AM');
    expect(shortTime(1110)).toBe('6:30 PM');
    expect(shortTime(1440)).toBe('midnight');
  });
});

describe('describeDay', () => {
  it('handles whole days', () => {
    expect(describeDay(ALL)).toBe('allowed all day');
    expect(describeDay(NONE)).toBe('blocked all day');
  });
  it('describes a blocked window', () => {
    expect(describeDay(block(540, 1080))).toBe('blocked 9 AM–6 PM');
  });
  it('describes an allowed window as "allowed only"', () => {
    expect(describeDay(allow(1080, 1200))).toBe('allowed only 6 PM–8 PM');
  });
  it('lists several allowed windows', () => {
    const p: DayPolicy = { mode: 'windows', windows: [{ start: 600, end: 720, effect: 'allow' }, { start: 1080, end: 1320, effect: 'allow' }] };
    expect(describeDay(p)).toBe('allowed only 10 AM–noon, 6 PM–10 PM');
  });
  it('treats an empty windows list as allowed', () => {
    expect(describeDay({ mode: 'windows', windows: [] })).toBe('allowed all day');
  });
});

describe('describeWeek', () => {
  it('summarises uniform weeks', () => {
    expect(describeWeek(Array(7).fill(NONE))).toEqual(['Blocked all the time']);
    expect(describeWeek(Array(7).fill(ALL))).toEqual(['Never blocked']);
    expect(describeWeek(Array(7).fill(allow(1080, 1200)))).toEqual(['Every day: allowed only 6 PM–8 PM']);
  });
  it('groups weekdays and weekends', () => {
    const work: WeeklySchedule = [...Array(5).fill(block(540, 1080)), ALL, ALL];
    expect(describeWeek(work)).toEqual(['Weekdays: blocked 9 AM–6 PM', 'Weekends: allowed all day']);
  });
  it('handles the example from the spec', () => {
    const s: WeeklySchedule = [NONE, allow(1080, 1200), NONE, allow(1080, 1200), allow(1080, 1320),
      { mode: 'windows', windows: [{ start: 600, end: 720, effect: 'allow' }, { start: 1080, end: 1320, effect: 'allow' }] }, allow(600, 720)];
    expect(describeWeek(s)).toEqual([
      'Mon: blocked all day', 'Tue: allowed only 6 PM–8 PM', 'Wed: blocked all day', 'Thu: allowed only 6 PM–8 PM',
      'Fri: allowed only 6 PM–10 PM', 'Sat: allowed only 10 AM–noon, 6 PM–10 PM', 'Sun: allowed only 10 AM–noon',
    ]);
  });
  it('names short runs', () => {
    expect(describeWeek([NONE, NONE, NONE, ALL, ALL, ALL, ALL])).toEqual(['Mon–Wed: blocked all day', 'Thu–Sun: allowed all day']);
    expect(describeWeek([ALL, ALL, ALL, ALL, ALL, NONE, ALL])).toEqual(['Weekdays: allowed all day', 'Sat: blocked all day', 'Sun: allowed all day']);
  });
});

describe('describeWeekSentence', () => {
  it('reads naturally', () => {
    expect(describeWeekSentence('reddit.com', Array(7).fill(NONE))).toBe('reddit.com will always be blocked.');
    expect(describeWeekSentence('Social media', [...Array(5).fill(block(540, 1080)), ALL, ALL]))
      .toBe('Social media — weekdays: blocked 9 AM–6 PM; weekends: allowed all day.');
  });
});

describe('status', () => {
  const now = new Date(2026, 10, 13, 10, 0); // Friday 10:00 local
  it('describes the next change relative to now', () => {
    expect(whenText(new Date(2026, 10, 13, 18, 0).getTime(), now)).toBe('6 PM');
    expect(whenText(new Date(2026, 10, 14, 9, 0).getTime(), now)).toBe('tomorrow 9 AM');
    expect(whenText(new Date(2026, 10, 16, 9, 0).getTime(), now)).toBe('Monday 9 AM');
  });
  it('words blocked and allowed states', () => {
    expect(statusText({ blocked: true, until: new Date(2026, 10, 13, 18, 0).getTime() }, now)).toBe('Blocked until 6 PM');
    expect(statusText({ blocked: false, until: new Date(2026, 10, 13, 18, 0).getTime() }, now)).toBe('Allowed · blocks at 6 PM');
    expect(statusText({ blocked: false, until: new Date(2026, 10, 14, 9, 0).getTime() }, now)).toBe('Allowed · blocks tomorrow 9 AM');
    expect(statusText({ blocked: true, until: null }, now)).toBe('Blocked now');
  });
});

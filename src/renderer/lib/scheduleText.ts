// Turns a weekly schedule into plain language ("Blocked Mon–Fri, 9 AM–6 PM")
// and works out what it means right now ("Blocked until 6 PM").
import type { DayPolicy, WeeklySchedule } from '../../shared/model';
import { dayBlocksAt, nextScheduleChange, scheduleBlocksAt } from '../../main/engine/schedule';

const SHORT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** "9 AM", "6:30 PM", "midnight", "noon". */
export function shortTime(minute: number): string {
  const m = ((minute % 1440) + 1440) % 1440;
  if (m === 0) return 'midnight';
  if (m === 720) return 'noon';
  const h = Math.floor(m / 60);
  const mm = m % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${mm ? `:${String(mm).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Blocked or allowed minute ranges of one day, [start, end). */
function ranges(policy: DayPolicy, blocked: boolean): [number, number][] {
  const out: [number, number][] = [];
  let start = -1;
  for (let m = 0; m <= 1440; m++) {
    const hit = m < 1440 && dayBlocksAt(policy, m) === blocked;
    if (hit && start < 0) start = m;
    if (!hit && start >= 0) { out.push([start, m]); start = -1; }
  }
  return out;
}

function rangeText([a, b]: [number, number]): string {
  return `${shortTime(a)}–${shortTime(b)}`;
}

/** One day in words, e.g. "blocked all day", "allowed only 6 PM–8 PM", "blocked 9 AM–6 PM". */
export function describeDay(policy: DayPolicy): string {
  const blocked = ranges(policy, true);
  if (!blocked.length) return 'allowed all day';
  const allowed = ranges(policy, false);
  if (!allowed.length) return 'blocked all day';
  // Say whichever is shorter: usually "allowed only 6–8 PM" or "blocked 9 AM–6 PM".
  return allowed.length < blocked.length || (allowed.length === blocked.length && total(allowed) < total(blocked))
    ? `allowed only ${allowed.map(rangeText).join(', ')}`
    : `blocked ${blocked.map(rangeText).join(', ')}`;
}

function total(rs: [number, number][]): number {
  return rs.reduce((n, [a, b]) => n + b - a, 0);
}

function dayRange(a: number, b: number): string {
  if (a === 0 && b === 6) return 'Every day';
  if (a === 0 && b === 4) return 'Weekdays';
  if (a === 5 && b === 6) return 'Weekends';
  if (a === b) return SHORT_DAYS[a]!;
  if (b === a + 1) return `${SHORT_DAYS[a]} & ${SHORT_DAYS[b]}`;
  return `${SHORT_DAYS[a]}–${SHORT_DAYS[b]}`;
}

/**
 * The whole week as short lines, grouping consecutive days that behave the
 * same: ["Weekdays: blocked 9 AM–6 PM", "Weekends: allowed all day"].
 */
export function describeWeek(schedule: WeeklySchedule): string[] {
  const days = schedule.map(describeDay);
  if (days.every((d) => d === 'blocked all day')) return ['Blocked all the time'];
  if (days.every((d) => d === 'allowed all day')) return ['Never blocked'];
  const lines: string[] = [];
  for (let i = 0; i < 7;) {
    let j = i;
    while (j + 1 < 7 && days[j + 1] === days[i]) j++;
    lines.push(`${dayRange(i, j)}: ${days[i]}`);
    i = j + 1;
  }
  return lines;
}

/** One sentence for a target, e.g. "instagram.com is blocked weekdays 9 AM–6 PM." */
export function describeWeekSentence(subject: string, schedule: WeeklySchedule): string {
  const lines = describeWeek(schedule);
  if (lines[0] === 'Blocked all the time') return `${subject} will always be blocked.`;
  if (lines[0] === 'Never blocked') return `${subject} won't be blocked.`;
  return `${subject} — ${lines.map((l) => l.replace(/^(.)/, (c) => c.toLowerCase())).join('; ')}.`;
}

export interface ScheduleStatus {
  blocked: boolean;
  /** When the current state ends (epoch ms), or null if it never changes. */
  until: number | null;
}

export function scheduleStatus(schedule: WeeklySchedule, now = new Date()): ScheduleStatus {
  return { blocked: scheduleBlocksAt(schedule, now), until: nextScheduleChange(schedule, now) };
}

/** "6 PM", "tomorrow 9 AM", "Monday 9 AM". */
export function whenText(t: number, now = new Date()): string {
  const d = new Date(t);
  const time = shortTime(d.getHours() * 60 + d.getMinutes());
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOfDay(d) - startOfDay(now)) / 86_400_000);
  if (days === 0) return time;
  if (days === 1) return `tomorrow ${time}`;
  return `${d.toLocaleDateString('en-US', { weekday: 'long' })} ${time}`;
}

/** "Blocked until 6 PM" / "Allowed · blocks at 9 AM" / "Blocked now" (no end). */
export function statusText(s: ScheduleStatus, now = new Date()): string {
  if (s.until === null) return s.blocked ? 'Blocked now' : 'Not blocked';
  return s.blocked ? `Blocked until ${whenText(s.until, now)}` : `Allowed · blocks ${whenText(s.until, now).startsWith('tomorrow') ? '' : 'at '}${whenText(s.until, now)}`;
}

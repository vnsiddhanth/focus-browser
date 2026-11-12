import type { CategoryKey, SiteUsage } from '../../shared/model';
import { CATEGORY_PRODUCTIVITY } from '../../shared/model';

export interface SegmentLike {
  host: string;
  category: CategoryKey;
  started_at: number;
  ended_at: number;
  day: string;
  new_visit: number;
}

export interface Aggregate {
  totalMs: number;
  productiveMs: number;
  distractingMs: number;
  visits: number;
  sites: SiteUsage[];
  categories: { category: CategoryKey; activeMs: number }[];
  daily: Map<string, { activeMs: number; productiveMs: number; distractingMs: number }>;
  hourly: number[];
}

/** Aggregates raw segments. Every number comes from recorded segments only. */
export function aggregate(segments: SegmentLike[]): Aggregate {
  const sites = new Map<string, SiteUsage>();
  const cats = new Map<CategoryKey, number>();
  const daily = new Map<string, { activeMs: number; productiveMs: number; distractingMs: number }>();
  const hourly = new Array<number>(24).fill(0);
  let totalMs = 0;
  let productiveMs = 0;
  let distractingMs = 0;
  let visits = 0;

  for (const s of segments) {
    const ms = Math.max(0, s.ended_at - s.started_at);
    totalMs += ms;
    const p = CATEGORY_PRODUCTIVITY[s.category] ?? 0;
    if (p > 0) productiveMs += ms;
    if (p < 0) distractingMs += ms;
    if (s.new_visit) visits++;

    const site = sites.get(s.host) ?? {
      host: s.host, category: s.category, activeMs: 0, visits: 0, firstSeen: s.started_at, lastSeen: s.ended_at,
    };
    site.activeMs += ms;
    site.visits += s.new_visit ? 1 : 0;
    site.category = s.category; // latest classification wins
    site.firstSeen = Math.min(site.firstSeen, s.started_at);
    site.lastSeen = Math.max(site.lastSeen, s.ended_at);
    sites.set(s.host, site);

    cats.set(s.category, (cats.get(s.category) ?? 0) + ms);

    const d = daily.get(s.day) ?? { activeMs: 0, productiveMs: 0, distractingMs: 0 };
    d.activeMs += ms;
    if (p > 0) d.productiveMs += ms;
    if (p < 0) d.distractingMs += ms;
    daily.set(s.day, d);

    // Spread across local clock hours.
    let t = s.started_at;
    while (t < s.ended_at) {
      const h = new Date(t);
      const next = new Date(h);
      next.setMinutes(0, 0, 0);
      next.setHours(next.getHours() + 1);
      const end = Math.min(next.getTime(), s.ended_at);
      hourly[h.getHours()]! += end - t;
      t = end;
    }
  }

  return {
    totalMs, productiveMs, distractingMs, visits,
    sites: [...sites.values()].sort((a, b) => b.activeMs - a.activeMs),
    categories: [...cats.entries()].map(([category, activeMs]) => ({ category, activeMs })).sort((a, b) => b.activeMs - a.activeMs),
    daily, hourly,
  };
}

// ---- Date ranges --------------------------------------------------------

export type RangePreset = 'today' | 'yesterday' | 'last7' | 'last30' | 'thisWeek' | 'lastWeek' | 'thisMonth' | 'lastMonth';

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function parseDay(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
}

function addDays(d: Date, n: number): Date {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

/** Inclusive [from, to] local days for a preset. Weeks start on Monday. */
export function rangeFor(preset: RangePreset, now: Date): { from: string; to: string } {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const mondayOffset = (today.getDay() + 6) % 7;
  switch (preset) {
    case 'today': return { from: ymd(today), to: ymd(today) };
    case 'yesterday': { const y = addDays(today, -1); return { from: ymd(y), to: ymd(y) }; }
    case 'last7': return { from: ymd(addDays(today, -6)), to: ymd(today) };
    case 'last30': return { from: ymd(addDays(today, -29)), to: ymd(today) };
    case 'thisWeek': return { from: ymd(addDays(today, -mondayOffset)), to: ymd(today) };
    case 'lastWeek': {
      const start = addDays(today, -mondayOffset - 7);
      return { from: ymd(start), to: ymd(addDays(start, 6)) };
    }
    case 'thisMonth': return { from: ymd(new Date(today.getFullYear(), today.getMonth(), 1)), to: ymd(today) };
    case 'lastMonth': {
      const start = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      const end = new Date(today.getFullYear(), today.getMonth(), 0);
      return { from: ymd(start), to: ymd(end) };
    }
  }
}

/** All days in [from, to], inclusive. */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = parseDay(from); ymd(d) <= to && out.length < 400; d = addDays(d, 1)) out.push(ymd(d));
  return out;
}

/** The equally long range immediately before [from, to]. */
export function previousRange(from: string, to: string): { from: string; to: string } {
  const len = daysBetween(from, to).length;
  const start = parseDay(from);
  return { from: ymd(addDays(start, -len)), to: ymd(addDays(start, -1)) };
}

export function isValidDay(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && ymd(parseDay(s)) === s;
}

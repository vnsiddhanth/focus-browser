import { describe, expect, it } from 'vitest';
import { aggregate, daysBetween, isValidDay, previousRange, rangeFor, type SegmentLike } from './reports';

const t = (h: number, m = 0) => new Date(2026, 10, 16, h, m).getTime();
const seg = (host: string, category: SegmentLike['category'], s: number, e: number, newVisit = 1): SegmentLike => ({
  host, category, started_at: s, ended_at: e, day: '2026-11-16', new_visit: newVisit,
});

describe('aggregate', () => {
  const a = aggregate([
    seg('github.com', 'development', t(9), t(10)),
    seg('youtube.com', 'video', t(10), t(10, 30)),
    seg('github.com', 'development', t(11), t(11, 15), 0),
    seg('gmail.com', 'communication', t(12), t(12, 10)),
  ]);

  it('sums total, productive and distracting time', () => {
    expect(a.totalMs).toBe((60 + 30 + 15 + 10) * 60_000);
    expect(a.productiveMs).toBe(75 * 60_000);
    expect(a.distractingMs).toBe(30 * 60_000);
  });

  it('ranks sites with visits and first/last seen', () => {
    expect(a.sites[0]).toMatchObject({ host: 'github.com', activeMs: 75 * 60_000, visits: 1, firstSeen: t(9), lastSeen: t(11, 15) });
    expect(a.sites.map((s) => s.host)).toEqual(['github.com', 'youtube.com', 'gmail.com']);
    expect(a.visits).toBe(3);
  });

  it('spreads time across clock hours', () => {
    const h = aggregate([seg('a.com', 'other', t(9, 45), t(10, 15))]).hourly;
    expect(h[9]).toBe(15 * 60_000);
    expect(h[10]).toBe(15 * 60_000);
  });

  it('is empty for no data (never fabricates)', () => {
    const e = aggregate([]);
    expect(e.totalMs).toBe(0);
    expect(e.sites).toEqual([]);
    expect(e.hourly.every((x) => x === 0)).toBe(true);
  });
});

describe('ranges', () => {
  const wed = new Date(2026, 10, 18, 15); // Wednesday
  it('computes presets with Monday week start', () => {
    expect(rangeFor('today', wed)).toEqual({ from: '2026-11-18', to: '2026-11-18' });
    expect(rangeFor('yesterday', wed)).toEqual({ from: '2026-11-17', to: '2026-11-17' });
    expect(rangeFor('thisWeek', wed)).toEqual({ from: '2026-11-16', to: '2026-11-18' });
    expect(rangeFor('lastWeek', wed)).toEqual({ from: '2026-11-09', to: '2026-11-15' });
    expect(rangeFor('last7', wed)).toEqual({ from: '2026-11-12', to: '2026-11-18' });
    expect(rangeFor('thisMonth', wed)).toEqual({ from: '2026-11-01', to: '2026-11-18' });
    expect(rangeFor('lastMonth', wed)).toEqual({ from: '2026-10-01', to: '2026-10-31' });
  });
  it('handles year boundaries', () => {
    expect(rangeFor('lastMonth', new Date(2027, 0, 5))).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });
  it('lists days and previous ranges', () => {
    expect(daysBetween('2026-10-30', '2026-11-02')).toEqual(['2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02']);
    expect(previousRange('2026-11-16', '2026-11-22')).toEqual({ from: '2026-11-09', to: '2026-11-15' });
  });
  it('validates days', () => {
    expect(isValidDay('2026-02-28')).toBe(true);
    expect(isValidDay('2026-02-30')).toBe(false);
    expect(isValidDay('x')).toBe(false);
  });
});

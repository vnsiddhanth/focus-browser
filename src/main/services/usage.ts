import type { CategoryKey } from '../../shared/model';
import { localDay, type FocusDb } from '../db';
import { emptyUsage, type UsageCounters } from '../engine/policy';
import { rangeFor } from '../engine/reports';
import type { OpenSegment, SegmentSink } from '../engine/tracker';

/**
 * Persists tracker segments and maintains day/week usage counters for limits.
 *
 * Normal-window segments go to SQLite. Private-window segments are never
 * written to disk: they only count toward limits, in memory, until restart.
 */
export class UsageStore implements SegmentSink {
  private base: UsageCounters = emptyUsage();
  private baseDay = '';
  private nextMemoryId = -1;
  private readonly openSegments = new Map<number, OpenSegment>();

  constructor(private readonly db: FocusDb, private readonly now: () => number = Date.now) {
    this.reload();
  }

  /** Recomputes counters from the database (startup, new day, data deletion). */
  reload(): void {
    const now = new Date(this.now());
    const week = rangeFor('thisWeek', now);
    const today = localDay(now.getTime());
    const fresh = emptyUsage();
    for (const s of this.db.segmentsBetween(week.from, week.to)) {
      add(fresh, s.host, s.category, s.ended_at - s.started_at, s.day === today);
    }
    // Private time survives a reload only within the same day/week.
    this.base = fresh;
    this.baseDay = today;
  }

  // SegmentSink ----------------------------------------------------------

  open(seg: OpenSegment): number {
    const id = seg.isPrivate ? this.nextMemoryId-- : this.db.openSegment(seg.host, seg.category, seg.startedAt, seg.newVisit);
    this.openSegments.set(id, seg);
    return id;
  }

  heartbeat(id: number, at: number): void {
    if (id > 0) this.db.heartbeatSegment(id, at);
  }

  close(id: number, endedAt: number): void {
    const seg = this.openSegments.get(id);
    this.openSegments.delete(id);
    if (id > 0) this.db.closeSegment(id, endedAt);
    if (!seg) return;
    this.rollDay();
    const today = localDay(this.now());
    add(this.base, seg.host, seg.category, Math.max(0, endedAt - seg.startedAt), localDay(seg.startedAt) === today);
  }

  /** Counters including the live, still-open segment. */
  counters(live: OpenSegment | null): UsageCounters {
    this.rollDay();
    if (!live) return this.base;
    const c: UsageCounters = {
      dayTotalMs: this.base.dayTotalMs,
      weekTotalMs: this.base.weekTotalMs,
      dayByHost: new Map(this.base.dayByHost),
      weekByHost: new Map(this.base.weekByHost),
      dayByCategory: new Map(this.base.dayByCategory),
      weekByCategory: new Map(this.base.weekByCategory),
    };
    add(c, live.host, live.category, Math.max(0, this.now() - live.startedAt), true);
    return c;
  }

  private rollDay(): void {
    if (localDay(this.now()) !== this.baseDay) this.reload();
  }
}

function add(c: UsageCounters, host: string, category: CategoryKey, ms: number, today: boolean): void {
  c.weekTotalMs += ms;
  c.weekByHost.set(host, (c.weekByHost.get(host) ?? 0) + ms);
  c.weekByCategory.set(category, (c.weekByCategory.get(category) ?? 0) + ms);
  if (today) {
    c.dayTotalMs += ms;
    c.dayByHost.set(host, (c.dayByHost.get(host) ?? 0) + ms);
    c.dayByCategory.set(category, (c.dayByCategory.get(category) ?? 0) + ms);
  }
}

import type { UsageReport } from '../../shared/model';
import { CATEGORY_PRODUCTIVITY } from '../../shared/model';
import type { FocusDb } from '../db';
import { aggregate, daysBetween, previousRange, type SegmentLike } from '../engine/reports';
import type { OpenSegment } from '../engine/tracker';
import { localDay } from '../db';

/**
 * Builds a usage report for [from, to] from recorded segments, plus the live
 * open segment so "today" is current to the second. No synthetic data.
 */
export function buildReport(db: FocusDb, from: string, to: string, live: OpenSegment | null, now = Date.now()): UsageReport {
  const rows: SegmentLike[] = db.segmentsBetween(from, to);
  // The open segment's DB row holds its last heartbeat; replace it with live time.
  if (live && !live.isPrivate) {
    const day = localDay(live.startedAt);
    if (day >= from && day <= to) {
      const idx = rows.findIndex((r) => r.started_at === live.startedAt && r.host === live.host);
      const liveRow: SegmentLike = {
        host: live.host, category: live.category, started_at: live.startedAt, ended_at: now, day, new_visit: live.newVisit ? 1 : 0,
      };
      if (idx >= 0) rows[idx] = liveRow;
      else rows.push(liveRow);
    }
  }
  const agg = aggregate(rows);
  const prev = previousRange(from, to);
  const prevAgg = aggregate(db.segmentsBetween(prev.from, prev.to));

  const blocked = db.blockedAttemptsBetween(from, to);
  const blockedByReason: Record<string, number> = {};
  for (const b of blocked) blockedByReason[b.reason] = (blockedByReason[b.reason] ?? 0) + b.n;

  const sessions = db.focusSessionsBetween(from, to);

  return {
    from, to,
    totalMs: agg.totalMs,
    productiveMs: agg.productiveMs,
    distractingMs: agg.distractingMs,
    visits: agg.visits,
    sites: agg.sites.slice(0, 200),
    categories: agg.categories,
    daily: daysBetween(from, to).map((day) => ({ day, ...(agg.daily.get(day) ?? { activeMs: 0, productiveMs: 0, distractingMs: 0 }) })),
    hourly: agg.hourly,
    blockedAttempts: blocked.reduce((n, b) => n + b.n, 0),
    blockedByReason,
    safetyBlocks: db.safetyEventCountBetween(from, to),
    focus: {
      sessions: sessions.length,
      completed: sessions.filter((s) => s.completed).length,
      focusedMs: sessions.reduce((n, s) => n + s.focused_ms, 0),
      interruptions: sessions.reduce((n, s) => n + s.interruptions, 0),
    },
    limitViolations: db.limitViolationCountBetween(from, to),
    previous: { totalMs: prevAgg.totalMs, productiveMs: prevAgg.productiveMs, distractingMs: prevAgg.distractingMs },
  };
}

export { CATEGORY_PRODUCTIVITY };

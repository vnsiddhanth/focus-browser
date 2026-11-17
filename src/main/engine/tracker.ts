import type { CategoryKey } from '../../shared/model';

/**
 * Event-driven active-time tracker (docs/SCREEN_TIME_TRACKING.md).
 *
 * Time is credited to exactly one site at a time, and only while:
 *   - a browser window is focused (OS foreground),
 *   - the site is the active tab of that window,
 *   - the user is not idle (no input for idleThreshold), except while media
 *     plays, where idle is tolerated up to mediaIdleCap,
 *   - the screen is not locked and the system is not suspended.
 *
 * The tracker is pure: time comes from an injected clock and results go to a
 * SegmentSink, so the rules are unit-testable without Electron.
 */

export interface TrackerInputs {
  /** Reporting host of the focused window's active tab; null for internal pages or none. */
  host: string | null;
  category: CategoryKey;
  /** True if the active tab belongs to a private window. */
  isPrivate: boolean;
  windowFocused: boolean;
  idleSeconds: number;
  mediaPlaying: boolean;
  locked: boolean;
  suspended: boolean;
}

export interface TrackerConfig {
  idleThresholdSeconds: number;
  mediaIdleCapSeconds: number;
  /** A gap longer than this on the same host starts a new visit. */
  visitGapMs: number;
  heartbeatMs: number;
}

export const DEFAULT_TRACKER_CONFIG: TrackerConfig = {
  idleThresholdSeconds: 120,
  mediaIdleCapSeconds: 30 * 60,
  visitGapMs: 30 * 60_000,
  heartbeatMs: 30_000,
};

export interface OpenSegment {
  host: string;
  category: CategoryKey;
  isPrivate: boolean;
  startedAt: number;
  newVisit: boolean;
}

export interface SegmentSink {
  /** Returns an id for the opened segment. */
  open(seg: OpenSegment): number;
  /** Periodic durability checkpoint: the segment is known to be alive at `at`. */
  heartbeat(id: number, at: number): void;
  close(id: number, endedAt: number): void;
}

/** Local midnight following `t`. */
export function nextLocalMidnight(t: number): number {
  const d = new Date(t);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

export class ActivityTracker {
  private current: (OpenSegment & { id: number; lastHeartbeat: number }) | null = null;
  private inputs: TrackerInputs | null = null;
  private readonly lastActiveEnd = new Map<string, number>();

  constructor(
    private readonly sink: SegmentSink,
    private config: TrackerConfig = DEFAULT_TRACKER_CONFIG,
    private readonly now: () => number = Date.now,
  ) {}

  setConfig(config: TrackerConfig): void {
    this.config = config;
  }

  /** The segment being credited right now, if any. */
  active(): Readonly<OpenSegment> | null {
    return this.current;
  }

  /** Feed the latest observed state. Safe to call often; only changes act. */
  update(inputs: TrackerInputs): void {
    this.inputs = inputs;
    this.reconcile();
  }

  /** Called periodically (e.g. every 5 s): midnight split and heartbeat. */
  tick(): void {
    this.reconcile();
    const seg = this.current;
    if (!seg) return;
    const t = this.now();
    if (t - seg.lastHeartbeat >= this.config.heartbeatMs) {
      this.sink.heartbeat(seg.id, t);
      seg.lastHeartbeat = t;
    }
  }

  /** Close any open segment (shutdown, suspend). */
  flush(endedAt = this.now()): void {
    this.closeCurrent(endedAt);
  }

  private isIdle(i: TrackerInputs): boolean {
    if (i.idleSeconds < this.config.idleThresholdSeconds) return false;
    if (i.mediaPlaying && i.idleSeconds < this.config.mediaIdleCapSeconds) return false;
    return true;
  }

  private reconcile(): void {
    const i = this.inputs;
    const t = this.now();
    this.splitAtMidnight(t);

    const shouldCount = !!i && !!i.host && i.windowFocused && !i.locked && !i.suspended && !this.isIdle(i);
    const seg = this.current;

    // A category change on the same site (a lecture, then a vlog, on YouTube)
    // closes the segment so each stretch is credited to the right category.
    if (seg && (!shouldCount || seg.host !== i!.host || seg.category !== i!.category || seg.isPrivate !== i!.isPrivate)) {
      // When idleness ended the stretch, credit time only up to the last input.
      let end = t;
      if (i && !i.locked && !i.suspended && this.isIdle(i)) {
        end = Math.max(seg.startedAt, t - i.idleSeconds * 1000);
      }
      this.closeCurrent(end);
    }

    if (shouldCount && !this.current) {
      const host = i!.host!;
      const lastEnd = this.lastActiveEnd.get(host);
      const newVisit = lastEnd === undefined || t - lastEnd > this.config.visitGapMs;
      this.openAt(host, i!.category, i!.isPrivate, t, newVisit);
    }
  }

  private openAt(host: string, category: CategoryKey, isPrivate: boolean, at: number, newVisit: boolean): void {
    const seg: OpenSegment = { host, category, isPrivate, startedAt: at, newVisit };
    const id = this.sink.open(seg);
    this.current = { ...seg, id, lastHeartbeat: at };
  }

  private closeCurrent(endedAt: number): void {
    const seg = this.current;
    if (!seg) return;
    this.current = null;
    const end = Math.max(seg.startedAt, endedAt);
    this.sink.close(seg.id, end);
    this.lastActiveEnd.set(seg.host, end);
  }

  /** Segments never span local midnight, so each day's totals are exact. */
  private splitAtMidnight(t: number): void {
    let seg = this.current;
    while (seg && nextLocalMidnight(seg.startedAt) <= t) {
      const midnight = nextLocalMidnight(seg.startedAt);
      this.closeCurrent(midnight);
      this.openAt(seg.host, seg.category, seg.isPrivate, midnight, false);
      seg = this.current;
    }
  }
}

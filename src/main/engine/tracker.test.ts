import { beforeEach, describe, expect, it } from 'vitest';
import { ActivityTracker, DEFAULT_TRACKER_CONFIG, type OpenSegment, type SegmentSink, type TrackerInputs } from './tracker';

interface Rec extends OpenSegment { id: number; endedAt?: number; heartbeats: number[] }

class MemorySink implements SegmentSink {
  segs: Rec[] = [];
  open(seg: OpenSegment) { this.segs.push({ ...seg, id: this.segs.length + 1, heartbeats: [] }); return this.segs.length; }
  heartbeat(id: number, at: number) { this.segs[id - 1]!.heartbeats.push(at); }
  close(id: number, endedAt: number) { this.segs[id - 1]!.endedAt = endedAt; }
  durations() { return this.segs.map((s) => [s.host, (s.endedAt ?? NaN) - s.startedAt]); }
}

const base: TrackerInputs = {
  host: 'github.com', category: 'development', isPrivate: false, windowFocused: true,
  idleSeconds: 0, mediaPlaying: false, locked: false, suspended: false,
};

let clock: number;
let sink: MemorySink;
let tracker: ActivityTracker;
const advance = (ms: number) => { clock += ms; };

beforeEach(() => {
  clock = new Date(2026, 10, 16, 10, 0).getTime();
  sink = new MemorySink();
  tracker = new ActivityTracker(sink, DEFAULT_TRACKER_CONFIG, () => clock);
});

describe('ActivityTracker', () => {
  it('credits the active site while focused', () => {
    tracker.update(base);
    advance(60_000);
    tracker.update({ ...base, host: 'youtube.com', category: 'video' });
    advance(30_000);
    tracker.flush();
    expect(sink.durations()).toEqual([['github.com', 60_000], ['youtube.com', 30_000]]);
  });

  it('splits a site into categories when its page content changes, without counting a new visit', () => {
    tracker.update({ ...base, host: 'youtube.com', category: 'education' }); // a lecture
    advance(40_000);
    tracker.update({ ...base, host: 'youtube.com', category: 'entertainment' }); // then a vlog
    advance(20_000);
    tracker.flush();
    expect(sink.segs.map((s) => [s.category, s.endedAt! - s.startedAt, s.newVisit])).toEqual([
      ['education', 40_000, true], ['entertainment', 20_000, false],
    ]);
  });

  it('stops counting when the window loses focus (background windows excluded)', () => {
    tracker.update(base);
    advance(10_000);
    tracker.update({ ...base, windowFocused: false });
    advance(60_000);
    tracker.update(base);
    advance(5_000);
    tracker.flush();
    expect(sink.durations()).toEqual([['github.com', 10_000], ['github.com', 5_000]]);
  });

  it('does not count internal pages', () => {
    tracker.update({ ...base, host: null });
    advance(60_000);
    tracker.flush();
    expect(sink.segs).toHaveLength(0);
  });

  it('trims idle time retroactively to the last input', () => {
    tracker.update(base);
    advance(300_000); // 5 min later the poll sees 180 s of idleness
    tracker.update({ ...base, idleSeconds: 180 });
    expect(sink.durations()).toEqual([['github.com', 120_000]]);
    expect(tracker.active()).toBeNull();
  });

  it('tolerates idleness while media plays, up to the cap', () => {
    tracker.update({ ...base, host: 'youtube.com', mediaPlaying: true });
    advance(600_000);
    tracker.update({ ...base, host: 'youtube.com', mediaPlaying: true, idleSeconds: 600 });
    expect(tracker.active()).not.toBeNull();
    advance(1_500_000);
    tracker.update({ ...base, host: 'youtube.com', mediaPlaying: true, idleSeconds: 2_100 });
    expect(tracker.active()).toBeNull();
    // Credited up to the last input, 35 min before now.
    expect(sink.durations()).toEqual([['youtube.com', 0]]);
  });

  it('stops on lock and suspend without idle trimming', () => {
    tracker.update(base);
    advance(20_000);
    tracker.update({ ...base, locked: true, idleSeconds: 500 });
    expect(sink.durations()).toEqual([['github.com', 20_000]]);
    tracker.update(base);
    advance(5_000);
    tracker.update({ ...base, suspended: true });
    expect(sink.durations()[1]).toEqual(['github.com', 5_000]);
  });

  it('splits segments at local midnight', () => {
    clock = new Date(2026, 10, 16, 23, 59, 0).getTime();
    tracker.update(base);
    advance(120_000);
    tracker.tick();
    tracker.flush();
    expect(sink.durations()).toEqual([['github.com', 60_000], ['github.com', 60_000]]);
    expect(new Date(sink.segs[1]!.startedAt).getDate()).toBe(17);
    expect(sink.segs[1]!.newVisit).toBe(false);
  });

  it('counts visits: new host or a long gap', () => {
    tracker.update(base);
    advance(1_000);
    tracker.update({ ...base, host: 'youtube.com' });
    advance(1_000);
    tracker.update(base); // back to github within 30 min -> same visit
    advance(1_000);
    tracker.update({ ...base, windowFocused: false });
    advance(31 * 60_000);
    tracker.update(base); // after > 30 min -> new visit
    advance(1_000);
    tracker.flush();
    expect(sink.segs.map((s) => s.newVisit)).toEqual([true, true, false, true]);
  });

  it('writes heartbeats while a segment is open', () => {
    tracker.update(base);
    advance(31_000);
    tracker.tick();
    advance(10_000);
    tracker.tick();
    advance(25_000);
    tracker.tick();
    expect(sink.segs[0]!.heartbeats).toHaveLength(2);
  });

  it('separates private from normal browsing of the same host', () => {
    tracker.update(base);
    advance(1_000);
    tracker.update({ ...base, isPrivate: true });
    advance(1_000);
    tracker.flush();
    expect(sink.segs.map((s) => s.isPrivate)).toEqual([false, true]);
  });
});

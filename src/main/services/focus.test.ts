import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FocusDb } from '../db';
import { FocusService } from './focus';

let dir: string;
let path: string;
let db: FocusDb;
let clock: number;
let focus: FocusService;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'focus-'));
  path = join(dir, 'f.db');
  db = new FocusDb(path);
  clock = new Date(2026, 10, 16, 9, 0).getTime(); // Monday
  focus = new FocusService(db, () => clock);
});
afterEach(() => {
  try { db.close(); } catch { /* closed */ }
  rmSync(dir, { recursive: true, force: true });
});

describe('FocusService', () => {
  it('runs, pauses (excluded from elapsed), resumes and completes', () => {
    focus.start(null, 25);
    clock += 10 * 60_000;
    focus.pause();
    clock += 30 * 60_000; // paused time does not count
    expect(focus.current().elapsedMs).toBe(10 * 60_000);
    focus.resume();
    clock += 15 * 60_000;
    let completed = false;
    focus.on('completed', () => { completed = true; });
    focus.tick();
    expect(completed).toBe(true);
    expect(focus.current().phase).toBe('idle');
    const [row] = db.focusSessionsBetween('2026-11-16', '2026-11-16');
    expect(row).toMatchObject({ completed: 1, focused_ms: 25 * 60_000 });
  });

  it('enters a break after completion when configured', () => {
    focus.start(null, 25, 5);
    clock += 25 * 60_000;
    focus.tick();
    expect(focus.current().phase).toBe('break');
    clock += 5 * 60_000;
    focus.tick();
    expect(focus.current().phase).toBe('idle');
  });

  it('records ended-early sessions as not completed, with interruptions', () => {
    focus.start(null, 45);
    clock += 5 * 60_000;
    focus.recordInterruption();
    focus.recordInterruption();
    focus.end(false);
    const [row] = db.focusSessionsBetween('2026-11-16', '2026-11-16');
    expect(row).toMatchObject({ completed: 0, interruptions: 2, focused_ms: 5 * 60_000 });
  });

  it('restores an unfinished session as paused after a restart', () => {
    focus.start(null, 60);
    clock += 20 * 60_000;
    focus.pause();
    db.close();
    db = new FocusDb(path);
    const again = new FocusService(db, () => clock);
    expect(again.current()).toMatchObject({ phase: 'paused', elapsedMs: 20 * 60_000, plannedMs: 60 * 60_000 });
  });

  it('auto-starts scheduled sessions and warns 10 minutes ahead', () => {
    const p = db.saveFocusProfile({ name: 'Study', mode: 'blocklist', domains: [], categories: ['social'] });
    db.saveFocusSchedule({ profileId: p, weekdayMask: 0b0011111, startMinute: 9 * 60 + 30, durationMinutes: 50, enabled: true });
    const upcoming: string[] = [];
    focus.on('upcoming', (name) => upcoming.push(name));
    clock = new Date(2026, 10, 16, 9, 20).getTime();
    focus.tick();
    expect(upcoming).toEqual(['Study']);
    clock = new Date(2026, 10, 16, 9, 30).getTime();
    focus.tick();
    expect(focus.current()).toMatchObject({ phase: 'running', profileName: 'Study', plannedMs: 50 * 60_000 });
  });

  it('does not run schedules on unselected days', () => {
    const p = db.saveFocusProfile({ name: 'Weekend', mode: 'blocklist', domains: [], categories: [] });
    db.saveFocusSchedule({ profileId: p, weekdayMask: 0b1100000, startMinute: 9 * 60, durationMinutes: 30, enabled: true });
    focus.tick(); // Monday 09:00
    expect(focus.current().phase).toBe('idle');
  });

  it('rejects invalid durations and unknown profiles', () => {
    expect(() => focus.start(null, 0)).toThrow();
    expect(() => focus.start(12345, 25)).toThrow();
  });
});

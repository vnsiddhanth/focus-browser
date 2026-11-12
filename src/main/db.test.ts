import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FocusDb, localDay } from './db';
import { blockAllWeek } from './engine/schedule';

let dir: string;
let path: string;
let db: FocusDb;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'focusdb-'));
  path = join(dir, 'focus.db');
  db = new FocusDb(path);
});
afterEach(() => {
  try { db.close(); } catch { /* already closed */ }
  rmSync(dir, { recursive: true, force: true });
});

describe('FocusDb', () => {
  it('migrates a new database to the latest schema', () => {
    expect(db.schemaVersion).toBe(1);
    expect(db.storageSummary().map((t) => t.table)).toContain('usage_segment');
  });

  it('recovers segments left open by a crash at their last heartbeat', () => {
    const t0 = new Date(2026, 10, 16, 10).getTime();
    const id = db.openSegment('github.com', 'development', t0, true);
    db.heartbeatSegment(id, t0 + 30_000);
    db.heartbeatSegment(id, t0 + 60_000);
    db.close(); // simulated crash: never closed

    db = new FocusDb(path);
    expect(db.recoveredSegments).toBe(1);
    const [seg] = db.segmentsBetween(localDay(t0), localDay(t0));
    expect(seg!.ended_at - seg!.started_at).toBe(60_000);
  });

  it('round-trips rules and rejects invalid schedules', () => {
    const id = db.saveRule({ name: 'Social', target: { type: 'category', value: 'social' }, schedule: blockAllWeek(), enabled: true });
    expect(db.listRules()).toMatchObject([{ id, name: 'Social', target: { type: 'category', value: 'social' } }]);
    expect(() => db.saveRule({ name: 'bad', target: { type: 'domain', value: 'x.com' }, schedule: [] as never, enabled: true })).toThrow();
    db.deleteRule(id);
    expect(db.listRules()).toEqual([]);
  });

  it('enforces referential integrity for focus schedules', () => {
    expect(() => db.saveFocusSchedule({ profileId: 999, weekdayMask: 31, startMinute: 540, durationMinutes: 50, enabled: true })).toThrow();
    const p = db.saveFocusProfile({ name: 'Study', mode: 'allowlist', domains: ['docs.google.com'], categories: ['education'] });
    db.saveFocusSchedule({ profileId: p, weekdayMask: 31, startMinute: 540, durationMinutes: 50, enabled: true });
    db.deleteFocusProfile(p);
    expect(db.listFocusSchedules()).toEqual([]); // cascaded
  });

  it('only returns unexpired allowances', () => {
    db.addAllowance({ type: 'domain', value: 'reddit.com' }, 0, 1_000);
    db.addAllowance({ type: 'domain', value: 'x.com' }, 0, 5_000);
    expect(db.listActiveAllowances(2_000).map((a) => a.target.value)).toEqual(['x.com']);
  });

  it('records a limit violation once per day', () => {
    const t = Date.now();
    expect(db.recordLimitViolation(t, 1)).toBe(true);
    expect(db.recordLimitViolation(t + 1000, 1)).toBe(false);
  });

  it('escapes LIKE wildcards in history search', () => {
    db.addHistory('https://a.com/100%', 'percent', 'a.com', 1);
    db.addHistory('https://b.com/x', 'other', 'b.com', 2);
    expect(db.searchHistory('%').map((h) => h.title)).toEqual(['percent']);
  });

  it('deletes data by category and everything', () => {
    db.addHistory('https://a.com', 'A', 'a.com', 1);
    db.openSegment('a.com', 'other', Date.now(), true);
    expect(db.deleteData('history')).toBe(1);
    expect(db.deleteData('all')).toBeGreaterThanOrEqual(1);
    expect(db.storageSummary().every((t) => t.rows === 0)).toBe(true);
  });

  it('merges settings with defaults', () => {
    db.setSetting('general', { theme: 'dark' });
    expect(db.getSetting('general', { theme: 'system', homePage: 'x' })).toEqual({ theme: 'dark', homePage: 'x' });
  });
});

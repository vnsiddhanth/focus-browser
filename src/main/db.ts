import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type {
  BlockRule,
  Bookmark,
  CategoryKey,
  FocusProfile,
  FocusSchedule,
  HistoryEntry,
  LimitTarget,
  RuleTarget,
  ScheduleTemplate,
  TemporaryAllowance,
  UsageLimit,
} from '../shared/model';
import { isCategoryKey } from '../shared/model';
import { validateSchedule } from './engine/schedule';

/** Local calendar day (YYYY-MM-DD) for an epoch-ms instant. */
export function localDay(t: number): string {
  const d = new Date(t);
  const m = (d.getMonth() + 1).toString().padStart(2, '0');
  const day = d.getDate().toString().padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export interface SegmentRow {
  id: number;
  host: string;
  category: CategoryKey;
  started_at: number;
  ended_at: number;
  day: string;
  new_visit: number;
}

/**
 * Migrations: index i upgrades schema version i -> i+1. Never edit a shipped
 * migration; append a new one.
 */
const MIGRATIONS: string[] = [
  `
  CREATE TABLE usage_segment (
    id INTEGER PRIMARY KEY,
    host TEXT NOT NULL,
    category TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    ended_at INTEGER NOT NULL,
    day TEXT NOT NULL,
    new_visit INTEGER NOT NULL DEFAULT 0,
    is_open INTEGER NOT NULL DEFAULT 1,
    CHECK (ended_at >= started_at)
  );
  CREATE INDEX usage_segment_day_host ON usage_segment(day, host);
  CREATE INDEX usage_segment_open ON usage_segment(is_open) WHERE is_open = 1;

  CREATE TABLE block_rule (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    target_type TEXT NOT NULL CHECK (target_type IN ('domain','category')),
    target_value TEXT NOT NULL,
    schedule_json TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE schedule_template (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    schedule_json TEXT NOT NULL
  );

  CREATE TABLE usage_limit (
    id INTEGER PRIMARY KEY,
    target_type TEXT NOT NULL CHECK (target_type IN ('domain','category','total')),
    target_value TEXT NOT NULL,
    period TEXT NOT NULL CHECK (period IN ('day','week')),
    limit_minutes INTEGER NOT NULL CHECK (limit_minutes > 0),
    enabled INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE temporary_allowance (
    id INTEGER PRIMARY KEY,
    target_type TEXT NOT NULL CHECK (target_type IN ('domain','category')),
    target_value TEXT NOT NULL,
    granted_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX temporary_allowance_expiry ON temporary_allowance(expires_at);

  CREATE TABLE focus_profile (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    mode TEXT NOT NULL CHECK (mode IN ('blocklist','allowlist')),
    domains_json TEXT NOT NULL,
    categories_json TEXT NOT NULL
  );

  CREATE TABLE focus_schedule (
    id INTEGER PRIMARY KEY,
    profile_id INTEGER NOT NULL REFERENCES focus_profile(id) ON DELETE CASCADE,
    weekday_mask INTEGER NOT NULL CHECK (weekday_mask BETWEEN 1 AND 127),
    start_minute INTEGER NOT NULL CHECK (start_minute BETWEEN 0 AND 1439),
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 1 AND 600),
    enabled INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX focus_schedule_profile ON focus_schedule(profile_id);

  CREATE TABLE focus_session (
    id INTEGER PRIMARY KEY,
    profile_id INTEGER REFERENCES focus_profile(id) ON DELETE SET NULL,
    profile_name TEXT,
    planned_ms INTEGER NOT NULL,
    focused_ms INTEGER NOT NULL DEFAULT 0,
    interruptions INTEGER NOT NULL DEFAULT 0,
    started_at INTEGER NOT NULL,
    ended_at INTEGER,
    day TEXT NOT NULL,
    completed INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX focus_session_day ON focus_session(day);

  CREATE TABLE blocked_attempt (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    day TEXT NOT NULL,
    host TEXT NOT NULL,
    reason TEXT NOT NULL,
    rule_id INTEGER
  );
  CREATE INDEX blocked_attempt_day ON blocked_attempt(day);

  -- Never stores pixels, image URLs, URL paths or page text.
  CREATE TABLE safety_event (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    day TEXT NOT NULL,
    host TEXT NOT NULL,
    signal TEXT NOT NULL,
    action TEXT NOT NULL,
    score REAL
  );
  CREATE INDEX safety_event_day ON safety_event(day);

  CREATE TABLE limit_violation (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    day TEXT NOT NULL,
    limit_id INTEGER NOT NULL,
    UNIQUE (day, limit_id)
  );

  CREATE TABLE history (
    id INTEGER PRIMARY KEY,
    url TEXT NOT NULL,
    title TEXT NOT NULL,
    host TEXT NOT NULL,
    visited_at INTEGER NOT NULL
  );
  CREATE INDEX history_visited ON history(visited_at);

  CREATE TABLE bookmark (
    id INTEGER PRIMARY KEY,
    parent_id INTEGER REFERENCES bookmark(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    url TEXT,
    position INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX bookmark_parent ON bookmark(parent_id, position);

  CREATE TABLE domain_override (
    host TEXT PRIMARY KEY,
    category TEXT NOT NULL
  );

  CREATE TABLE false_positive_report (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    host TEXT NOT NULL,
    reported_category TEXT NOT NULL,
    note TEXT NOT NULL
  );

  CREATE TABLE setting (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL
  );

  CREATE TABLE notification_log (
    dedupe_key TEXT PRIMARY KEY,
    at INTEGER NOT NULL
  );
  `,
];

export class FocusDb {
  readonly db: DatabaseSync;
  /** Segments left open by a crash and closed at their last heartbeat on startup. */
  readonly recoveredSegments: number;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;');
    this.migrate();
    this.recoveredSegments = this.recoverOpenSegments();
  }

  close(): void {
    this.db.close();
  }

  get schemaVersion(): number {
    return (this.db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  }

  private migrate(): void {
    const from = this.schemaVersion;
    if (from > MIGRATIONS.length) {
      throw new Error(`Database schema v${from} is newer than this app (v${MIGRATIONS.length}).`);
    }
    for (let v = from; v < MIGRATIONS.length; v++) {
      this.tx(() => {
        this.db.exec(MIGRATIONS[v]!);
        this.db.exec(`PRAGMA user_version = ${v + 1}`);
      });
    }
  }

  tx<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  private all<T>(sql: string, ...params: SQLInputValue[]): T[] {
    return this.db.prepare(sql).all(...params) as T[];
  }

  private get<T>(sql: string, ...params: SQLInputValue[]): T | undefined {
    return this.db.prepare(sql).get(...params) as T | undefined;
  }

  private run(sql: string, ...params: SQLInputValue[]): number {
    return Number(this.db.prepare(sql).run(...params).lastInsertRowid);
  }

  // ---- Usage segments --------------------------------------------------

  /** Crash recovery: an open segment's ended_at is its last heartbeat. */
  private recoverOpenSegments(): number {
    const r = this.db.prepare('UPDATE usage_segment SET is_open = 0 WHERE is_open = 1').run();
    return Number(r.changes);
  }

  openSegment(host: string, category: CategoryKey, startedAt: number, newVisit: boolean): number {
    return this.run(
      'INSERT INTO usage_segment (host, category, started_at, ended_at, day, new_visit, is_open) VALUES (?,?,?,?,?,?,1)',
      host, category, startedAt, startedAt, localDay(startedAt), newVisit ? 1 : 0,
    );
  }

  heartbeatSegment(id: number, at: number): void {
    this.db.prepare('UPDATE usage_segment SET ended_at = MAX(ended_at, ?) WHERE id = ? AND is_open = 1').run(at, id);
  }

  closeSegment(id: number, endedAt: number): void {
    this.db.prepare('UPDATE usage_segment SET ended_at = MAX(started_at, ?), is_open = 0 WHERE id = ?').run(endedAt, id);
  }

  segmentsBetween(fromDay: string, toDay: string): SegmentRow[] {
    return this.all<SegmentRow>(
      'SELECT id, host, category, started_at, ended_at, day, new_visit FROM usage_segment WHERE day BETWEEN ? AND ? ORDER BY started_at',
      fromDay, toDay,
    );
  }

  // ---- Rules -------------------------------------------------------------

  listRules(): BlockRule[] {
    return this.all<{ id: number; name: string; target_type: string; target_value: string; schedule_json: string; enabled: number; created_at: number }>(
      'SELECT * FROM block_rule ORDER BY id',
    ).flatMap((r) => {
      const target = parseTarget(r.target_type, r.target_value);
      if (!target || target.type === 'total') return [];
      return [{
        id: r.id, name: r.name, target, schedule: validateSchedule(JSON.parse(r.schedule_json)),
        enabled: !!r.enabled, createdAt: r.created_at,
      }];
    });
  }

  saveRule(rule: Omit<BlockRule, 'id' | 'createdAt'> & { id?: number }): number {
    const schedule = JSON.stringify(validateSchedule(rule.schedule));
    if (rule.id) {
      this.db.prepare('UPDATE block_rule SET name=?, target_type=?, target_value=?, schedule_json=?, enabled=? WHERE id=?')
        .run(rule.name, rule.target.type, rule.target.value, schedule, rule.enabled ? 1 : 0, rule.id);
      return rule.id;
    }
    return this.run(
      'INSERT INTO block_rule (name, target_type, target_value, schedule_json, enabled, created_at) VALUES (?,?,?,?,?,?)',
      rule.name, rule.target.type, rule.target.value, schedule, rule.enabled ? 1 : 0, Date.now(),
    );
  }

  deleteRule(id: number): void {
    this.db.prepare('DELETE FROM block_rule WHERE id = ?').run(id);
  }

  listTemplates(): ScheduleTemplate[] {
    return this.all<{ id: number; name: string; schedule_json: string }>('SELECT * FROM schedule_template ORDER BY name')
      .map((r) => ({ id: r.id, name: r.name, schedule: validateSchedule(JSON.parse(r.schedule_json)) }));
  }

  saveTemplate(name: string, schedule: unknown): number {
    return this.run('INSERT INTO schedule_template (name, schedule_json) VALUES (?,?)', name, JSON.stringify(validateSchedule(schedule)));
  }

  deleteTemplate(id: number): void {
    this.db.prepare('DELETE FROM schedule_template WHERE id = ?').run(id);
  }

  // ---- Limits & allowances ----------------------------------------------

  listLimits(): UsageLimit[] {
    return this.all<{ id: number; target_type: string; target_value: string; period: 'day' | 'week'; limit_minutes: number; enabled: number }>(
      'SELECT * FROM usage_limit ORDER BY id',
    ).flatMap((r) => {
      const target = parseTarget(r.target_type, r.target_value);
      return target ? [{ id: r.id, target, period: r.period, limitMinutes: r.limit_minutes, enabled: !!r.enabled }] : [];
    });
  }

  saveLimit(l: Omit<UsageLimit, 'id'> & { id?: number }): number {
    if (l.id) {
      this.db.prepare('UPDATE usage_limit SET target_type=?, target_value=?, period=?, limit_minutes=?, enabled=? WHERE id=?')
        .run(l.target.type, l.target.value, l.period, l.limitMinutes, l.enabled ? 1 : 0, l.id);
      return l.id;
    }
    return this.run('INSERT INTO usage_limit (target_type, target_value, period, limit_minutes, enabled) VALUES (?,?,?,?,?)',
      l.target.type, l.target.value, l.period, l.limitMinutes, l.enabled ? 1 : 0);
  }

  deleteLimit(id: number): void {
    this.db.prepare('DELETE FROM usage_limit WHERE id = ?').run(id);
  }

  listActiveAllowances(now: number): TemporaryAllowance[] {
    return this.all<{ id: number; target_type: string; target_value: string; granted_at: number; expires_at: number }>(
      'SELECT * FROM temporary_allowance WHERE expires_at > ? ORDER BY expires_at', now,
    ).flatMap((r) => {
      const target = parseTarget(r.target_type, r.target_value);
      if (!target || target.type === 'total') return [];
      return [{ id: r.id, target, grantedAt: r.granted_at, expiresAt: r.expires_at }];
    });
  }

  addAllowance(target: RuleTarget, grantedAt: number, expiresAt: number): number {
    return this.run('INSERT INTO temporary_allowance (target_type, target_value, granted_at, expires_at) VALUES (?,?,?,?)',
      target.type, target.value, grantedAt, expiresAt);
  }

  revokeAllowance(id: number): void {
    this.db.prepare('DELETE FROM temporary_allowance WHERE id = ?').run(id);
  }

  // ---- Focus -------------------------------------------------------------

  listFocusProfiles(): FocusProfile[] {
    return this.all<{ id: number; name: string; mode: 'blocklist' | 'allowlist'; domains_json: string; categories_json: string }>(
      'SELECT * FROM focus_profile ORDER BY id',
    ).map((r) => ({
      id: r.id, name: r.name, mode: r.mode,
      domains: (JSON.parse(r.domains_json) as unknown[]).filter((d): d is string => typeof d === 'string'),
      categories: (JSON.parse(r.categories_json) as unknown[]).filter(isCategoryKey),
    }));
  }

  saveFocusProfile(p: Omit<FocusProfile, 'id'> & { id?: number }): number {
    const domains = JSON.stringify(p.domains);
    const cats = JSON.stringify(p.categories);
    if (p.id) {
      this.db.prepare('UPDATE focus_profile SET name=?, mode=?, domains_json=?, categories_json=? WHERE id=?')
        .run(p.name, p.mode, domains, cats, p.id);
      return p.id;
    }
    return this.run('INSERT INTO focus_profile (name, mode, domains_json, categories_json) VALUES (?,?,?,?)', p.name, p.mode, domains, cats);
  }

  deleteFocusProfile(id: number): void {
    this.db.prepare('DELETE FROM focus_profile WHERE id = ?').run(id);
  }

  listFocusSchedules(): FocusSchedule[] {
    return this.all<{ id: number; profile_id: number; weekday_mask: number; start_minute: number; duration_minutes: number; enabled: number }>(
      'SELECT * FROM focus_schedule ORDER BY start_minute',
    ).map((r) => ({
      id: r.id, profileId: r.profile_id, weekdayMask: r.weekday_mask, startMinute: r.start_minute,
      durationMinutes: r.duration_minutes, enabled: !!r.enabled,
    }));
  }

  saveFocusSchedule(s: Omit<FocusSchedule, 'id'> & { id?: number }): number {
    if (s.id) {
      this.db.prepare('UPDATE focus_schedule SET profile_id=?, weekday_mask=?, start_minute=?, duration_minutes=?, enabled=? WHERE id=?')
        .run(s.profileId, s.weekdayMask, s.startMinute, s.durationMinutes, s.enabled ? 1 : 0, s.id);
      return s.id;
    }
    return this.run('INSERT INTO focus_schedule (profile_id, weekday_mask, start_minute, duration_minutes, enabled) VALUES (?,?,?,?,?)',
      s.profileId, s.weekdayMask, s.startMinute, s.durationMinutes, s.enabled ? 1 : 0);
  }

  deleteFocusSchedule(id: number): void {
    this.db.prepare('DELETE FROM focus_schedule WHERE id = ?').run(id);
  }

  startFocusSession(profileId: number | null, profileName: string | null, plannedMs: number, at: number): number {
    return this.run('INSERT INTO focus_session (profile_id, profile_name, planned_ms, started_at, day) VALUES (?,?,?,?,?)',
      profileId, profileName, plannedMs, at, localDay(at));
  }

  updateFocusSession(id: number, focusedMs: number, interruptions: number, endedAt: number | null, completed: boolean): void {
    this.db.prepare('UPDATE focus_session SET focused_ms=?, interruptions=?, ended_at=?, completed=? WHERE id=?')
      .run(focusedMs, interruptions, endedAt, completed ? 1 : 0, id);
  }

  /** Sessions left unfinished by a crash. */
  unfinishedFocusSession(): { id: number; profile_id: number | null; profile_name: string | null; planned_ms: number; focused_ms: number; interruptions: number } | undefined {
    return this.get('SELECT * FROM focus_session WHERE ended_at IS NULL ORDER BY id DESC LIMIT 1');
  }

  focusSessionsBetween(fromDay: string, toDay: string) {
    return this.all<{ id: number; profile_name: string | null; planned_ms: number; focused_ms: number; interruptions: number; started_at: number; ended_at: number | null; day: string; completed: number }>(
      'SELECT * FROM focus_session WHERE day BETWEEN ? AND ? ORDER BY started_at DESC', fromDay, toDay,
    );
  }

  // ---- Events ------------------------------------------------------------

  recordBlockedAttempt(at: number, host: string, reason: string, ruleId: number | null): void {
    this.run('INSERT INTO blocked_attempt (at, day, host, reason, rule_id) VALUES (?,?,?,?,?)', at, localDay(at), host, reason, ruleId);
  }

  blockedAttemptsBetween(fromDay: string, toDay: string) {
    return this.all<{ reason: string; host: string; n: number }>(
      'SELECT reason, host, COUNT(*) AS n FROM blocked_attempt WHERE day BETWEEN ? AND ? GROUP BY reason, host', fromDay, toDay,
    );
  }

  recordSafetyEvent(at: number, host: string, signal: string, action: string, score: number | null): void {
    this.run('INSERT INTO safety_event (at, day, host, signal, action, score) VALUES (?,?,?,?,?,?)', at, localDay(at), host, signal, action, score);
  }

  safetyEvents(limit = 200) {
    return this.all<{ id: number; at: number; host: string; signal: string; action: string; score: number | null }>(
      'SELECT id, at, host, signal, action, score FROM safety_event ORDER BY at DESC LIMIT ?', limit,
    );
  }

  safetyEventCountBetween(fromDay: string, toDay: string): number {
    return this.get<{ n: number }>('SELECT COUNT(*) AS n FROM safety_event WHERE day BETWEEN ? AND ?', fromDay, toDay)?.n ?? 0;
  }

  /** Returns true the first time a limit is violated on a given day. */
  recordLimitViolation(at: number, limitId: number): boolean {
    const r = this.db.prepare('INSERT OR IGNORE INTO limit_violation (at, day, limit_id) VALUES (?,?,?)').run(at, localDay(at), limitId);
    return Number(r.changes) > 0;
  }

  limitViolationCountBetween(fromDay: string, toDay: string): number {
    return this.get<{ n: number }>('SELECT COUNT(*) AS n FROM limit_violation WHERE day BETWEEN ? AND ?', fromDay, toDay)?.n ?? 0;
  }

  addFalsePositiveReport(host: string, category: string, note: string): void {
    this.run('INSERT INTO false_positive_report (at, host, reported_category, note) VALUES (?,?,?,?)', Date.now(), host, category, note);
  }

  listFalsePositiveReports() {
    return this.all<{ id: number; at: number; host: string; reported_category: string; note: string }>(
      'SELECT * FROM false_positive_report ORDER BY at DESC',
    );
  }

  // ---- History & bookmarks ----------------------------------------------

  addHistory(url: string, title: string, host: string, at: number): void {
    this.run('INSERT INTO history (url, title, host, visited_at) VALUES (?,?,?,?)', url, title, host, at);
  }

  updateLatestHistoryTitle(url: string, title: string): void {
    this.db.prepare('UPDATE history SET title = ? WHERE id = (SELECT id FROM history WHERE url = ? ORDER BY visited_at DESC LIMIT 1)').run(title, url);
  }

  searchHistory(query: string, limit = 300): HistoryEntry[] {
    const like = `%${query.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    return this.all<{ id: number; url: string; title: string; visited_at: number }>(
      "SELECT id, url, title, visited_at FROM history WHERE url LIKE ? ESCAPE '\\' OR title LIKE ? ESCAPE '\\' ORDER BY visited_at DESC LIMIT ?",
      like, like, limit,
    ).map((r) => ({ id: r.id, url: r.url, title: r.title, visitedAt: r.visited_at }));
  }

  /** Distinct URLs for address-bar suggestions, most frequent first. */
  suggest(prefix: string, limit = 6): { url: string; title: string }[] {
    const like = `%${prefix.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    return this.all<{ url: string; title: string }>(
      "SELECT url, MAX(title) AS title FROM history WHERE url LIKE ? ESCAPE '\\' OR title LIKE ? ESCAPE '\\' GROUP BY url ORDER BY COUNT(*) DESC, MAX(visited_at) DESC LIMIT ?",
      like, like, limit,
    );
  }

  deleteHistory(ids: number[]): void {
    this.tx(() => { for (const id of ids) this.db.prepare('DELETE FROM history WHERE id = ?').run(id); });
  }

  clearHistory(): void {
    this.db.exec('DELETE FROM history');
  }

  listBookmarks(): Bookmark[] {
    return this.all<{ id: number; parent_id: number | null; title: string; url: string | null; position: number }>(
      'SELECT id, parent_id, title, url, position FROM bookmark ORDER BY parent_id, position',
    ).map((r) => ({ id: r.id, parentId: r.parent_id, title: r.title, url: r.url, position: r.position }));
  }

  addBookmark(parentId: number | null, title: string, url: string | null): number {
    const pos = this.get<{ p: number }>('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM bookmark WHERE parent_id IS ?', parentId)?.p ?? 0;
    return this.run('INSERT INTO bookmark (parent_id, title, url, position, created_at) VALUES (?,?,?,?,?)', parentId, title, url, pos, Date.now());
  }

  updateBookmark(id: number, title: string, url: string | null, parentId: number | null): void {
    this.db.prepare('UPDATE bookmark SET title=?, url=?, parent_id=? WHERE id=?').run(title, url, parentId, id);
  }

  deleteBookmark(id: number): void {
    this.db.prepare('DELETE FROM bookmark WHERE id = ?').run(id);
  }

  findBookmarkByUrl(url: string): number | undefined {
    return this.get<{ id: number }>('SELECT id FROM bookmark WHERE url = ? LIMIT 1', url)?.id;
  }

  // ---- Classification overrides -----------------------------------------

  listOverrides(): { host: string; category: string }[] {
    return this.all('SELECT host, category FROM domain_override ORDER BY host');
  }

  setOverride(host: string, category: CategoryKey | null): void {
    if (category) this.db.prepare('INSERT OR REPLACE INTO domain_override (host, category) VALUES (?,?)').run(host, category);
    else this.db.prepare('DELETE FROM domain_override WHERE host = ?').run(host);
  }

  // ---- Settings ----------------------------------------------------------

  getSetting<T>(key: string, fallback: T): T {
    const row = this.get<{ value_json: string }>('SELECT value_json FROM setting WHERE key = ?', key);
    if (!row) return fallback;
    try {
      return { ...fallback, ...(JSON.parse(row.value_json) as T) };
    } catch {
      return fallback;
    }
  }

  setSetting(key: string, value: unknown): void {
    this.db.prepare('INSERT OR REPLACE INTO setting (key, value_json) VALUES (?,?)').run(key, JSON.stringify(value));
  }

  /** True the first time `key` is seen: prevents duplicate notifications. */
  claimNotification(key: string, at: number): boolean {
    return Number(this.db.prepare('INSERT OR IGNORE INTO notification_log (dedupe_key, at) VALUES (?,?)').run(key, at).changes) > 0;
  }

  // ---- Privacy -----------------------------------------------------------

  /** Deletes data in a category. Returns the number of rows removed. */
  deleteData(kind: 'history' | 'analytics' | 'focus' | 'classifications' | 'safety' | 'all'): number {
    const tables: Record<typeof kind, string[]> = {
      history: ['history'],
      analytics: ['usage_segment', 'blocked_attempt', 'limit_violation', 'notification_log'],
      focus: ['focus_session'],
      classifications: ['domain_override', 'false_positive_report'],
      safety: ['safety_event'],
      all: [
        'usage_segment', 'blocked_attempt', 'safety_event', 'limit_violation', 'history', 'bookmark', 'block_rule',
        'schedule_template', 'usage_limit', 'temporary_allowance', 'focus_session', 'focus_schedule', 'focus_profile',
        'domain_override', 'false_positive_report', 'setting', 'notification_log',
      ],
    };
    return this.tx(() =>
      tables[kind].reduce((n, t) => n + Number(this.db.prepare(`DELETE FROM ${t}`).run().changes), 0),
    );
  }

  /** Full export of user data as plain JSON-able objects. */
  exportAll(): Record<string, unknown[]> {
    const tables = [
      'usage_segment', 'blocked_attempt', 'safety_event', 'limit_violation', 'history', 'bookmark', 'block_rule',
      'schedule_template', 'usage_limit', 'temporary_allowance', 'focus_profile', 'focus_schedule', 'focus_session',
      'domain_override', 'false_positive_report', 'setting',
    ];
    return Object.fromEntries(tables.map((t) => [t, this.all(`SELECT * FROM ${t}`)]));
  }

  storageSummary(): { table: string; rows: number }[] {
    const tables = this.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
    return tables.map((t) => ({ table: t.name, rows: this.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t.name}`)?.n ?? 0 }));
  }

  /** Data retention: removes raw rows older than `days`. */
  applyRetention(days: number, now = Date.now()): void {
    const cutoff = localDay(now - days * 86_400_000);
    this.tx(() => {
      for (const t of ['usage_segment', 'blocked_attempt', 'safety_event', 'limit_violation']) {
        this.db.prepare(`DELETE FROM ${t} WHERE day < ?`).run(cutoff);
      }
      this.db.prepare('DELETE FROM history WHERE visited_at < ?').run(now - days * 86_400_000);
      this.db.prepare('DELETE FROM temporary_allowance WHERE expires_at < ?').run(now - 86_400_000);
    });
  }
}

function parseTarget(type: string, value: string): LimitTarget | null {
  if (type === 'domain') return { type, value };
  if (type === 'category') return isCategoryKey(value) ? { type, value } : null;
  if (type === 'total') return { type, value: '' };
  return null;
}

# Database Schema

**Status:** draft DDL; implemented in M3. Version 1 is not yet frozen.

## Storage

- One SQLite database per profile: `<profile dir>\Focus\focus.db`. It is opened through Chromium `//sql` (`sql::Database`).
- Rollback journal, **not** WAL. Upstream `sql::DatabaseOptions` marks `wal_mode` as not for shipping features.
- Versioning and migrations: `sql::MetaTable`. Every version step has its own migration function and a unit test that migrates a fixture DB from the previous version.
- `PRAGMA foreign_keys = ON`. All writes go through `sql::Transaction`. Usage writes are batched (≤ 1 transaction per 30 s while browsing).
- Corruption: the error callback calls `RazeAndPoison`, the user is notified, and data can be restored from the last export.
- Off-the-record (private) profiles **never** open this database.

## Times

- Instants are stored as `INTEGER` microseconds since the Unix epoch, UTC.
- `day_local` is an `INTEGER` `YYYYMMDD` in the time zone in effect when the time was spent.
- `tz_offset_min` records that zone's UTC offset.

## Draft DDL (v1)

```sql
CREATE TABLE browsing_session (
  id INTEGER PRIMARY KEY,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  clean_shutdown INTEGER NOT NULL DEFAULT 0);

CREATE TABLE category (
  id INTEGER PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  is_builtin INTEGER NOT NULL,
  productivity INTEGER NOT NULL DEFAULT 0); -- -1 distracting, 0 neutral, 1 productive

CREATE TABLE domain (
  id INTEGER PRIMARY KEY,
  etld1 TEXT NOT NULL UNIQUE,
  category_id INTEGER REFERENCES category(id),
  category_source INTEGER NOT NULL); -- 0 db, 1 heuristic, 2 user

CREATE TABLE domain_category_override (
  domain_id INTEGER PRIMARY KEY REFERENCES domain(id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES category(id),
  created_at INTEGER NOT NULL);

CREATE TABLE usage_segment (
  id INTEGER PRIMARY KEY,
  session_id INTEGER NOT NULL REFERENCES browsing_session(id),
  domain_id INTEGER NOT NULL REFERENCES domain(id),
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  duration_ms INTEGER NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
  day_local INTEGER NOT NULL,
  tz_offset_min INTEGER NOT NULL,
  end_reason INTEGER); -- tab/window/idle/lock/suspend/midnight/crash
CREATE INDEX usage_segment_day_domain ON usage_segment(day_local, domain_id);
CREATE INDEX usage_segment_session ON usage_segment(session_id);

CREATE TABLE segment_heartbeat (
  segment_id INTEGER PRIMARY KEY REFERENCES usage_segment(id) ON DELETE CASCADE,
  last_alive_at INTEGER NOT NULL);

CREATE TABLE visit (
  id INTEGER PRIMARY KEY,
  domain_id INTEGER NOT NULL REFERENCES domain(id),
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  active_ms INTEGER NOT NULL DEFAULT 0,
  day_local INTEGER NOT NULL);
CREATE INDEX visit_day_domain ON visit(day_local, domain_id);

CREATE TABLE daily_domain_usage (
  day_local INTEGER NOT NULL,
  domain_id INTEGER NOT NULL REFERENCES domain(id),
  active_ms INTEGER NOT NULL,
  visits INTEGER NOT NULL,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  PRIMARY KEY (day_local, domain_id));

CREATE TABLE daily_category_usage (
  day_local INTEGER NOT NULL,
  category_id INTEGER NOT NULL REFERENCES category(id),
  active_ms INTEGER NOT NULL,
  PRIMARY KEY (day_local, category_id));

CREATE TABLE schedule_template (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL);

CREATE TABLE weekly_schedule (
  id INTEGER PRIMARY KEY,
  template_id INTEGER REFERENCES schedule_template(id) ON DELETE SET NULL);

CREATE TABLE day_policy (
  schedule_id INTEGER NOT NULL REFERENCES weekly_schedule(id) ON DELETE CASCADE,
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6), -- 0 = Monday
  mode INTEGER NOT NULL, -- 0 allow_all, 1 block_all, 2 windows
  PRIMARY KEY (schedule_id, weekday));

CREATE TABLE time_window (
  id INTEGER PRIMARY KEY,
  schedule_id INTEGER NOT NULL REFERENCES weekly_schedule(id) ON DELETE CASCADE,
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_min INTEGER NOT NULL CHECK (start_min BETWEEN 0 AND 1439),
  end_min INTEGER NOT NULL CHECK (end_min BETWEEN 1 AND 1440),
  effect INTEGER NOT NULL, -- 0 allow, 1 block
  CHECK (start_min < end_min));
CREATE INDEX time_window_schedule ON time_window(schedule_id, weekday);

CREATE TABLE block_rule (
  id INTEGER PRIMARY KEY,
  target_type INTEGER NOT NULL, -- 0 domain, 1 category, 2 all
  domain_id INTEGER REFERENCES domain(id) ON DELETE CASCADE,
  category_id INTEGER REFERENCES category(id) ON DELETE CASCADE,
  include_subdomains INTEGER NOT NULL DEFAULT 1,
  schedule_id INTEGER REFERENCES weekly_schedule(id),
  enabled INTEGER NOT NULL DEFAULT 1,
  locked_until INTEGER,
  created_at INTEGER NOT NULL);

CREATE TABLE usage_limit (
  id INTEGER PRIMARY KEY,
  target_type INTEGER NOT NULL,
  domain_id INTEGER REFERENCES domain(id) ON DELETE CASCADE,
  category_id INTEGER REFERENCES category(id) ON DELETE CASCADE,
  period INTEGER NOT NULL, -- 0 day, 1 week
  limit_ms INTEGER NOT NULL CHECK (limit_ms > 0),
  enabled INTEGER NOT NULL DEFAULT 1);

CREATE TABLE temporary_allowance (
  id INTEGER PRIMARY KEY,
  target_type INTEGER NOT NULL,
  domain_id INTEGER REFERENCES domain(id) ON DELETE CASCADE,
  category_id INTEGER REFERENCES category(id) ON DELETE CASCADE,
  granted_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL);
CREATE INDEX temporary_allowance_expiry ON temporary_allowance(expires_at);

CREATE TABLE focus_profile (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  mode INTEGER NOT NULL); -- 0 blocklist, 1 allowlist-only

CREATE TABLE focus_profile_entry (
  profile_id INTEGER NOT NULL REFERENCES focus_profile(id) ON DELETE CASCADE,
  target_type INTEGER NOT NULL,
  domain_id INTEGER REFERENCES domain(id) ON DELETE CASCADE,
  category_id INTEGER REFERENCES category(id) ON DELETE CASCADE,
  effect INTEGER NOT NULL);

CREATE TABLE focus_schedule (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL REFERENCES focus_profile(id) ON DELETE CASCADE,
  schedule_id INTEGER NOT NULL REFERENCES weekly_schedule(id),
  duration_min INTEGER NOT NULL,
  break_min INTEGER NOT NULL DEFAULT 0);

CREATE TABLE focus_session (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER REFERENCES focus_profile(id) ON DELETE SET NULL,
  planned_ms INTEGER NOT NULL,
  actual_ms INTEGER NOT NULL DEFAULT 0,
  state INTEGER NOT NULL,
  interruptions INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER NOT NULL,
  ended_at INTEGER);

CREATE TABLE blocked_attempt (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  domain_id INTEGER NOT NULL REFERENCES domain(id),
  reason INTEGER NOT NULL, -- schedule/limit/focus/safety/category
  rule_id INTEGER);
CREATE INDEX blocked_attempt_at ON blocked_attempt(at);

-- Never stores pixels, image URLs, URL paths, or page text.
CREATE TABLE content_safety_event (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  domain_id INTEGER NOT NULL REFERENCES domain(id),
  signal INTEGER NOT NULL, -- domain/url/title/image/video
  score REAL,
  action INTEGER NOT NULL, -- warned/blurred/blocked
  mode INTEGER NOT NULL);
CREATE INDEX content_safety_event_at ON content_safety_event(at);

CREATE TABLE notification_log (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  kind INTEGER NOT NULL,
  dedupe_key TEXT NOT NULL UNIQUE);
```

Simple scalar settings (notification thresholds, quiet hours, privacy toggles, protection mode) live in the profile `PrefService`, not in SQL.

## Retention (defaults; the user can change them)

| Data | Default retention |
|---|---|
| `usage_segment`, `visit`, `blocked_attempt`, `content_safety_event` | 90 days |
| Daily rollups | 2 years |
| Notification log | 30 days |

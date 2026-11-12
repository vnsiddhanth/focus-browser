import { EventEmitter } from 'node:events';
import type { FocusProfile, FocusState } from '../../shared/model';
import type { FocusDb } from '../db';
import { localMinute, localWeekday } from '../engine/schedule';

export const IDLE_FOCUS: FocusState = {
  phase: 'idle', sessionId: null, profileId: null, profileName: null,
  plannedMs: 0, elapsedMs: 0, phaseStartedAt: null, breakMs: 0, interruptions: 0,
};

export interface FocusEvents {
  changed: [FocusState];
  completed: [FocusState];
  breakOver: [];
  upcoming: [profileName: string, startsInMinutes: number];
}

/**
 * Focus session state machine: idle -> running <-> paused -> (break) -> idle.
 * Elapsed focus time excludes pauses. Every transition is persisted, so a
 * session survives a crash or restart (it comes back paused).
 */
export class FocusService extends EventEmitter<FocusEvents> {
  private state: FocusState = { ...IDLE_FOCUS };
  private lastScheduleMinute = '';

  constructor(private readonly db: FocusDb, private readonly now: () => number = Date.now) {
    super();
    const u = db.unfinishedFocusSession();
    if (u) {
      this.state = {
        phase: 'paused', sessionId: u.id, profileId: u.profile_id, profileName: u.profile_name,
        plannedMs: u.planned_ms, elapsedMs: u.focused_ms, phaseStartedAt: null, breakMs: 0, interruptions: u.interruptions,
      };
    }
  }

  current(): FocusState {
    return { ...this.state, elapsedMs: this.liveElapsed() };
  }

  profile(): FocusProfile | null {
    if (this.state.profileId === null) return null;
    return this.db.listFocusProfiles().find((p) => p.id === this.state.profileId) ?? null;
  }

  start(profileId: number | null, minutes: number, breakMinutes = 0): FocusState {
    if (this.state.phase === 'running' || this.state.phase === 'paused') this.end(false);
    const profile = profileId === null ? null : this.db.listFocusProfiles().find((p) => p.id === profileId) ?? null;
    if (profileId !== null && !profile) throw new Error('Unknown focus profile');
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 600) throw new Error('Duration must be 1-600 minutes');
    const t = this.now();
    const plannedMs = Math.round(minutes * 60_000);
    const id = this.db.startFocusSession(profile?.id ?? null, profile?.name ?? null, plannedMs, t);
    this.state = {
      phase: 'running', sessionId: id, profileId: profile?.id ?? null, profileName: profile?.name ?? null,
      plannedMs, elapsedMs: 0, phaseStartedAt: t, breakMs: Math.max(0, Math.min(120, breakMinutes)) * 60_000, interruptions: 0,
    };
    this.emit('changed', this.current());
    return this.current();
  }

  pause(): FocusState {
    if (this.state.phase !== 'running') return this.current();
    this.freeze();
    this.state = { ...this.state, phase: 'paused' };
    this.persist(null, false);
    this.emit('changed', this.current());
    return this.current();
  }

  resume(): FocusState {
    if (this.state.phase !== 'paused') return this.current();
    this.state = { ...this.state, phase: 'running', phaseStartedAt: this.now() };
    this.emit('changed', this.current());
    return this.current();
  }

  end(completed = false): FocusState {
    if (this.state.phase === 'running' || this.state.phase === 'paused') {
      this.freeze();
      this.persist(this.now(), completed);
    }
    this.state = { ...IDLE_FOCUS };
    this.emit('changed', this.current());
    return this.current();
  }

  /** A blocked navigation during a session counts as an interruption. */
  recordInterruption(): void {
    if (this.state.phase !== 'running') return;
    this.state = { ...this.state, interruptions: this.state.interruptions + 1 };
    this.persist(null, false);
  }

  /** Called every few seconds: completes sessions, ends breaks, runs schedules. */
  tick(): void {
    const t = this.now();
    if (this.state.phase === 'running' && this.liveElapsed() >= this.state.plannedMs) {
      const done = { ...this.state, elapsedMs: this.state.plannedMs, phaseStartedAt: null };
      this.state = done;
      this.persist(t, true);
      this.emit('completed', done);
      this.state = done.breakMs > 0
        ? { ...IDLE_FOCUS, phase: 'break', phaseStartedAt: t, breakMs: done.breakMs }
        : { ...IDLE_FOCUS };
      this.emit('changed', this.current());
    } else if (this.state.phase === 'break' && t - (this.state.phaseStartedAt ?? t) >= this.state.breakMs) {
      this.state = { ...IDLE_FOCUS };
      this.emit('breakOver');
      this.emit('changed', this.current());
    }
    this.runSchedules(new Date(t));
  }

  private runSchedules(now: Date): void {
    const key = `${now.toDateString()} ${localMinute(now)}`;
    if (key === this.lastScheduleMinute) return;
    this.lastScheduleMinute = key;
    const weekday = localWeekday(now);
    const minute = localMinute(now);
    const profiles = this.db.listFocusProfiles();
    for (const s of this.db.listFocusSchedules()) {
      if (!s.enabled || !(s.weekdayMask & (1 << weekday))) continue;
      const p = profiles.find((x) => x.id === s.profileId);
      if (!p) continue;
      if (s.startMinute - minute === 10) this.emit('upcoming', p.name, 10);
      if (s.startMinute === minute && this.state.phase === 'idle') this.start(p.id, s.durationMinutes);
    }
  }

  /** Folds the running stretch into elapsedMs so it is never counted twice. */
  private freeze(): void {
    this.state = { ...this.state, elapsedMs: this.liveElapsed(), phaseStartedAt: null };
  }

  private liveElapsed(): number {
    const s = this.state;
    if (s.phase === 'running' && s.phaseStartedAt !== null) return s.elapsedMs + (this.now() - s.phaseStartedAt);
    return s.elapsedMs;
  }

  private persist(endedAt: number | null, completed: boolean): void {
    if (this.state.sessionId === null) return;
    this.db.updateFocusSession(this.state.sessionId, Math.round(this.liveElapsed()), this.state.interruptions, endedAt, completed);
  }
}

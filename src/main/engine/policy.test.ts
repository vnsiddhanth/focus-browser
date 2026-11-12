import { describe, expect, it } from 'vitest';
import type { BlockRule, FocusState, SafetySettings, WeeklySchedule } from '../../shared/model';
import { emptyUsage, evaluate, type PolicySnapshot, type Site } from './policy';
import { allowAllWeek, blockAllWeek } from './schedule';
import { reportingHost } from './hosts';

const monday9 = new Date(2026, 10, 16, 9, 0);

const idleFocus: FocusState = {
  phase: 'idle', sessionId: null, profileId: null, profileName: null,
  plannedMs: 0, elapsedMs: 0, phaseStartedAt: null, breakMs: 0, interruptions: 0,
};
const safety: SafetySettings = {
  mode: 'standard', blockedCategories: ['adult'], safeSearch: true,
  imageDetection: false, imageSensitivity: 0.7, allowlist: [],
};

function snap(over: Partial<PolicySnapshot> = {}): PolicySnapshot {
  return {
    rules: [], limits: [], allowances: [], safety, focus: idleFocus,
    focusProfile: null, usage: emptyUsage(), ...over,
  };
}

const site = (host: string, category: Site['category'] = 'other'): Site => ({
  host, reportingHost: reportingHost(host), category,
});

const rule = (id: number, target: BlockRule['target'], schedule: WeeklySchedule): BlockRule => ({
  id, name: `r${id}`, target, schedule, enabled: true, createdAt: 0,
});

// Social blocked weekdays 9-18.
const workHours: WeeklySchedule = [
  ...Array.from({ length: 5 }, () => ({
    mode: 'windows' as const, windows: [{ start: 540, end: 1080, effect: 'block' as const }],
  })),
  { mode: 'allow_all' }, { mode: 'allow_all' },
];

describe('evaluate', () => {
  it('allows by default', () => {
    expect(evaluate(site('github.com', 'development'), snap(), monday9).blocked).toBe(false);
  });

  it('blocks via site schedule including subdomains, reports reopen time', () => {
    const v = evaluate(site('old.reddit.com', 'social'),
      snap({ rules: [rule(1, { type: 'domain', value: 'reddit.com' }, workHours)] }), monday9);
    expect(v).toMatchObject({ blocked: true, reason: 'site_schedule', ruleId: 1 });
    expect(v.until).toBe(new Date(2026, 10, 16, 18, 0).getTime());
  });

  it('blocks via category schedule', () => {
    const v = evaluate(site('instagram.com', 'social'),
      snap({ rules: [rule(2, { type: 'category', value: 'social' }, workHours)] }), monday9);
    expect(v).toMatchObject({ blocked: true, reason: 'category_schedule' });
  });

  it('ignores disabled rules', () => {
    const r = { ...rule(1, { type: 'domain', value: 'reddit.com' }, blockAllWeek()), enabled: false };
    expect(evaluate(site('reddit.com'), snap({ rules: [r] }), monday9).blocked).toBe(false);
  });

  it('site rule is reported before category rule', () => {
    const v = evaluate(site('reddit.com', 'social'), snap({
      rules: [
        rule(1, { type: 'category', value: 'social' }, blockAllWeek()),
        rule(2, { type: 'domain', value: 'reddit.com' }, blockAllWeek()),
      ],
    }), monday9);
    expect(v.ruleId).toBe(2);
  });

  it('temporary allowance overrides schedules until it expires', () => {
    const rules = [rule(1, { type: 'domain', value: 'reddit.com' }, blockAllWeek())];
    const allowances = [{
      id: 1, target: { type: 'domain' as const, value: 'reddit.com' },
      grantedAt: monday9.getTime(), expiresAt: monday9.getTime() + 10 * 60_000,
    }];
    expect(evaluate(site('reddit.com'), snap({ rules, allowances }), monday9).blocked).toBe(false);
    const later = new Date(monday9.getTime() + 11 * 60_000);
    expect(evaluate(site('reddit.com'), snap({ rules, allowances }), later).blocked).toBe(true);
  });

  it('blocks adult content by default and honours the allowlist', () => {
    expect(evaluate(site('x.example', 'adult'), snap(), monday9)).toMatchObject({ blocked: true, reason: 'safety' });
    const s = { ...safety, allowlist: ['x.example'] };
    expect(evaluate(site('x.example', 'adult'), snap({ safety: s }), monday9).blocked).toBe(false);
    const off = { ...safety, mode: 'off' as const };
    expect(evaluate(site('x.example', 'adult'), snap({ safety: off }), monday9).blocked).toBe(false);
  });

  it('strict safety cannot be bypassed by an allowance', () => {
    const allowances = [{
      id: 1, target: { type: 'category' as const, value: 'adult' as const },
      grantedAt: 0, expiresAt: monday9.getTime() + 60_000,
    }];
    const strict = { ...safety, mode: 'strict' as const };
    expect(evaluate(site('x.example', 'adult'), snap({ allowances, safety: strict }), monday9).blocked).toBe(true);
    expect(evaluate(site('x.example', 'adult'), snap({ allowances }), monday9).blocked).toBe(false);
  });

  it('focus allowlist profile blocks everything not listed', () => {
    const focus = { ...idleFocus, phase: 'running' as const };
    const focusProfile = {
      id: 1, name: 'Study', mode: 'allowlist' as const,
      domains: ['docs.google.com'], categories: ['education' as const],
    };
    const s = snap({ focus, focusProfile });
    expect(evaluate(site('docs.google.com', 'productivity'), s, monday9).blocked).toBe(false);
    expect(evaluate(site('coursera.org', 'education'), s, monday9).blocked).toBe(false);
    expect(evaluate(site('youtube.com', 'video'), s, monday9)).toMatchObject({ blocked: true, reason: 'focus' });
  });

  it('focus blocklist profile blocks listed categories only', () => {
    const focus = { ...idleFocus, phase: 'running' as const };
    const focusProfile = { id: 1, name: 'Work', mode: 'blocklist' as const, domains: [], categories: ['social' as const] };
    const s = snap({ focus, focusProfile });
    expect(evaluate(site('instagram.com', 'social'), s, monday9).blocked).toBe(true);
    expect(evaluate(site('github.com', 'development'), s, monday9).blocked).toBe(false);
  });

  it('enforces daily site and category limits', () => {
    const usage = emptyUsage();
    usage.dayByHost.set('youtube.com', 30 * 60_000);
    usage.dayByCategory.set('social', 10 * 60_000);
    const limits = [
      { id: 1, target: { type: 'domain' as const, value: 'youtube.com' }, period: 'day' as const, limitMinutes: 30, enabled: true },
      { id: 2, target: { type: 'category' as const, value: 'social' as const }, period: 'day' as const, limitMinutes: 60, enabled: true },
    ];
    expect(evaluate(site('m.youtube.com', 'video'), snap({ usage, limits }), monday9))
      .toMatchObject({ blocked: true, reason: 'limit', ruleId: 1 });
    expect(evaluate(site('instagram.com', 'social'), snap({ usage, limits }), monday9).blocked).toBe(false);
  });

  it('enforces a total daily limit on every site', () => {
    const usage = emptyUsage();
    usage.dayTotalMs = 120 * 60_000;
    const limits = [{ id: 3, target: { type: 'total' as const, value: '' as const }, period: 'day' as const, limitMinutes: 120, enabled: true }];
    expect(evaluate(site('github.com', 'development'), snap({ usage, limits }), monday9).blocked).toBe(true);
  });

  it('allow-all schedule never blocks', () => {
    const rules = [rule(1, { type: 'domain', value: 'reddit.com' }, allowAllWeek())];
    expect(evaluate(site('reddit.com'), snap({ rules }), monday9).blocked).toBe(false);
  });
});

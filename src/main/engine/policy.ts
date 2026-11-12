import type {
  BlockRule,
  CategoryKey,
  FocusProfile,
  FocusState,
  LimitTarget,
  RuleTarget,
  SafetySettings,
  TemporaryAllowance,
  UsageLimit,
  Verdict,
} from '../../shared/model';
import { CATEGORY_LABELS } from '../../shared/model';
import { hostMatches } from './hosts';
import { nextScheduleChange, scheduleBlocksAt } from './schedule';

/** Everything the policy needs, as an immutable snapshot. No I/O on this path. */
export interface PolicySnapshot {
  rules: BlockRule[];
  limits: UsageLimit[];
  allowances: TemporaryAllowance[];
  safety: SafetySettings;
  focus: FocusState;
  focusProfile: FocusProfile | null;
  /** Usage so far in the current day/week, for limit checks. */
  usage: UsageCounters;
}

export interface UsageCounters {
  dayTotalMs: number;
  weekTotalMs: number;
  dayByHost: Map<string, number>; // keyed by reporting host
  weekByHost: Map<string, number>;
  dayByCategory: Map<CategoryKey, number>;
  weekByCategory: Map<CategoryKey, number>;
}

export function emptyUsage(): UsageCounters {
  return {
    dayTotalMs: 0,
    weekTotalMs: 0,
    dayByHost: new Map(),
    weekByHost: new Map(),
    dayByCategory: new Map(),
    weekByCategory: new Map(),
  };
}

export interface Site {
  host: string;
  reportingHost: string;
  category: CategoryKey;
}

export function targetMatches(target: RuleTarget, site: Site): boolean {
  return target.type === 'domain' ? hostMatches(site.host, target.value) : target.value === site.category;
}

function describe(target: RuleTarget): string {
  return target.type === 'domain' ? target.value : CATEGORY_LABELS[target.value];
}

/** Minutes used against a limit, for the given site. */
export function usedMsForLimit(limit: UsageLimit, site: Site | null, usage: UsageCounters): number {
  const week = limit.period === 'week';
  const t: LimitTarget = limit.target;
  if (t.type === 'total') return week ? usage.weekTotalMs : usage.dayTotalMs;
  if (t.type === 'category') {
    return (week ? usage.weekByCategory : usage.dayByCategory).get(t.value) ?? 0;
  }
  // Domain limits count the rule's domain. Usage is keyed by reporting host, so
  // a limit on "reddit.com" counts all of reddit.com's subdomains.
  const map = week ? usage.weekByHost : usage.dayByHost;
  if (site && hostMatches(site.host, t.value)) return map.get(site.reportingHost) ?? 0;
  return map.get(t.value) ?? 0;
}

function limitApplies(limit: UsageLimit, site: Site): boolean {
  return limit.target.type === 'total' || targetMatches(limit.target as RuleTarget, site);
}

/**
 * Decides whether `site` may load at `now`. Precedence, first decisive wins:
 *  1. unexpired temporary allowance  -> allow
 *  2. content-safety allowlist        -> allow (safety only)
 *  3. content-safety category block   -> block
 *  4. active focus session            -> block if the profile forbids the site
 *  5. exhausted usage limit           -> block
 *  6. site schedule                   -> block
 *  7. category schedule               -> block
 *  8. default                         -> allow
 */
export function evaluate(site: Site, snap: PolicySnapshot, now: Date): Verdict {
  const nowMs = now.getTime();

  // 3 (with 2): content safety cannot be bypassed by temporary allowances in
  // strict mode, so it is checked before allowances when strict.
  const safetyBlock = safetyVerdict(site, snap.safety);
  if (safetyBlock && snap.safety.mode === 'strict') return safetyBlock;

  // 1. Temporary allowances.
  const allowance = snap.allowances.find((a) => a.expiresAt > nowMs && targetMatches(a.target, site));
  if (allowance) return { blocked: false, until: allowance.expiresAt };

  if (safetyBlock) return safetyBlock;

  // 4. Focus session.
  if ((snap.focus.phase === 'running' || snap.focus.phase === 'paused') && snap.focusProfile) {
    const p = snap.focusProfile;
    const listed =
      p.domains.some((d) => hostMatches(site.host, d)) || p.categories.includes(site.category);
    const blocked = p.mode === 'allowlist' ? !listed : listed;
    if (blocked) {
      return {
        blocked: true,
        reason: 'focus',
        detail: `Blocked during your “${p.name}” focus session.`,
      };
    }
  }

  // 5. Usage limits.
  for (const limit of snap.limits) {
    if (!limit.enabled || !limitApplies(limit, site)) continue;
    const used = usedMsForLimit(limit, site, snap.usage);
    if (used >= limit.limitMinutes * 60_000) {
      const what = limit.target.type === 'total' ? 'total browsing' : describe(limit.target as RuleTarget);
      return {
        blocked: true,
        reason: 'limit',
        ruleId: limit.id,
        detail: `You used your ${limit.period === 'day' ? 'daily' : 'weekly'} limit of ${limit.limitMinutes} min for ${what}.`,
      };
    }
  }

  // 6-7. Schedules: site rules take precedence over category rules.
  const enabled = snap.rules.filter((r) => r.enabled && targetMatches(r.target, site));
  const ordered = [
    ...enabled.filter((r) => r.target.type === 'domain'),
    ...enabled.filter((r) => r.target.type === 'category'),
  ];
  for (const rule of ordered) {
    if (scheduleBlocksAt(rule.schedule, now)) {
      return {
        blocked: true,
        reason: rule.target.type === 'domain' ? 'site_schedule' : 'category_schedule',
        ruleId: rule.id,
        detail: `${describe(rule.target)} is blocked by your “${rule.name}” schedule.`,
        until: nextScheduleChange(rule.schedule, now) ?? undefined,
      };
    }
  }

  return { blocked: false };
}

function safetyVerdict(site: Site, safety: SafetySettings): Verdict | null {
  if (safety.mode === 'off') return null;
  if (safety.allowlist.some((d) => hostMatches(site.host, d))) return null;
  if ((safety.blockedCategories as string[]).includes(site.category)) {
    return {
      blocked: true,
      reason: 'safety',
      detail: `This site is classified as ${CATEGORY_LABELS[site.category].toLowerCase()} and is restricted by your content-safety settings.`,
    };
  }
  return null;
}

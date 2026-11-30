import type { GeneralSettings, NotificationSettings, SafetySettings } from '../../shared/model';
import { SAFETY_CATEGORIES } from '../../shared/model';
import type { FocusDb } from '../db';
import { normalizeUserDomain } from '../engine/hosts';

export const DEFAULT_GENERAL: GeneralSettings = {
  searchEngine: 'duckduckgo',
  homePage: 'focus://app/app.html#/newtab',
  idleThresholdSeconds: 120,
  mediaIdleCapMinutes: 30,
  onboarded: false,
  theme: 'system',
  retentionDays: 90,
};

export const DEFAULT_SAFETY: SafetySettings = {
  mode: 'standard',
  blockedCategories: ['adult'],
  safeSearch: true,
  imageDetection: false,
  imageSensitivity: 0.7,
  allowlist: [],
};

export const DEFAULT_NOTIFICATIONS: NotificationSettings = {
  enabled: true,
  limitWarningPercent: 80,
  quietHours: { enabled: false, start: 22 * 60, end: 7 * 60 },
  categories: { limits: true, focus: true, summaries: true, safety: true },
};

export interface PermissionDecision {
  origin: string;
  permission: string;
  allow: boolean;
}

export type DataSaverMode = 'auto' | 'on' | 'off';

export interface BrowserSettings {
  blockPopups: boolean;
  permissions: PermissionDecision[];
  /** Skip requests to known ad and tracking hosts. */
  blockAds: boolean;
  /** auto = on only when the connection is slow (2G/3G or OS data saver). */
  dataSaver: DataSaverMode;
}

export const DEFAULT_BROWSER: BrowserSettings = { blockPopups: true, permissions: [], blockAds: true, dataSaver: 'auto' };

/** Typed access to persisted settings, with validation of untrusted input. */
export class Settings {
  /** browser() is read for every network request, so it's cached in memory. */
  private browserCache: BrowserSettings | null = null;

  constructor(private readonly db: FocusDb) {}

  general(): GeneralSettings {
    return this.db.getSetting('general', DEFAULT_GENERAL);
  }
  safety(): SafetySettings {
    return this.db.getSetting('safety', DEFAULT_SAFETY);
  }
  notifications(): NotificationSettings {
    return this.db.getSetting('notifications', DEFAULT_NOTIFICATIONS);
  }
  browser(): BrowserSettings {
    this.browserCache ??= this.db.getSetting('browser', DEFAULT_BROWSER);
    return this.browserCache;
  }

  /** Call after data is deleted outside setBrowser (e.g. "delete everything"). */
  invalidate(): void {
    this.browserCache = null;
  }

  setGeneral(input: Partial<GeneralSettings>): GeneralSettings {
    const cur = this.general();
    const next: GeneralSettings = {
      searchEngine: (['duckduckgo', 'google', 'bing', 'brave'] as const).includes(input.searchEngine as never)
        ? input.searchEngine! : cur.searchEngine,
      homePage: typeof input.homePage === 'string' && /^(https?|focus):\/\//.test(input.homePage) ? input.homePage : cur.homePage,
      idleThresholdSeconds: clampInt(input.idleThresholdSeconds, 30, 1800, cur.idleThresholdSeconds),
      mediaIdleCapMinutes: clampInt(input.mediaIdleCapMinutes, 1, 240, cur.mediaIdleCapMinutes),
      onboarded: typeof input.onboarded === 'boolean' ? input.onboarded : cur.onboarded,
      theme: (['system', 'light', 'dark'] as const).includes(input.theme as never) ? input.theme! : cur.theme,
      retentionDays: clampInt(input.retentionDays, 7, 3650, cur.retentionDays),
    };
    this.db.setSetting('general', next);
    return next;
  }

  setSafety(input: Partial<SafetySettings>): SafetySettings {
    const cur = this.safety();
    const mode = (['off', 'standard', 'strict', 'custom'] as const).includes(input.mode as never) ? input.mode! : cur.mode;
    let blocked = Array.isArray(input.blockedCategories)
      ? input.blockedCategories.filter((c) => (SAFETY_CATEGORIES as readonly string[]).includes(c))
      : cur.blockedCategories;
    // Presets: standard = adult; strict = all safety categories.
    if (input.mode && input.mode !== cur.mode) {
      if (mode === 'standard') blocked = ['adult'];
      if (mode === 'strict') blocked = [...SAFETY_CATEGORIES];
    }
    const next: SafetySettings = {
      mode,
      blockedCategories: [...new Set(blocked)],
      safeSearch: typeof input.safeSearch === 'boolean' ? input.safeSearch : cur.safeSearch,
      imageDetection: typeof input.imageDetection === 'boolean' ? input.imageDetection : cur.imageDetection,
      imageSensitivity: typeof input.imageSensitivity === 'number' && input.imageSensitivity >= 0.3 && input.imageSensitivity <= 0.95
        ? input.imageSensitivity : cur.imageSensitivity,
      allowlist: Array.isArray(input.allowlist)
        ? [...new Set(input.allowlist.map((d) => normalizeUserDomain(String(d))).filter(Boolean))]
        : cur.allowlist,
    };
    this.db.setSetting('safety', next);
    return next;
  }

  setNotifications(input: Partial<NotificationSettings>): NotificationSettings {
    const cur = this.notifications();
    const qh = input.quietHours ?? cur.quietHours;
    const cats = input.categories ?? cur.categories;
    const next: NotificationSettings = {
      enabled: typeof input.enabled === 'boolean' ? input.enabled : cur.enabled,
      limitWarningPercent: clampInt(input.limitWarningPercent, 50, 99, cur.limitWarningPercent),
      quietHours: {
        enabled: !!qh.enabled,
        start: clampInt(qh.start, 0, 1439, cur.quietHours.start),
        end: clampInt(qh.end, 0, 1439, cur.quietHours.end),
      },
      categories: {
        limits: !!cats.limits, focus: !!cats.focus, summaries: !!cats.summaries, safety: !!cats.safety,
      },
    };
    this.db.setSetting('notifications', next);
    return next;
  }

  setBrowser(input: Partial<BrowserSettings>): BrowserSettings {
    const cur = this.browser();
    const next: BrowserSettings = {
      blockPopups: typeof input.blockPopups === 'boolean' ? input.blockPopups : cur.blockPopups,
      permissions: Array.isArray(input.permissions)
        ? input.permissions.filter((p) => typeof p?.origin === 'string' && typeof p.permission === 'string')
            .map((p) => ({ origin: p.origin, permission: p.permission, allow: !!p.allow }))
        : cur.permissions,
      blockAds: typeof input.blockAds === 'boolean' ? input.blockAds : cur.blockAds,
      dataSaver: (['auto', 'on', 'off'] as const).includes(input.dataSaver as never) ? input.dataSaver! : cur.dataSaver,
    };
    this.db.setSetting('browser', next);
    this.browserCache = next;
    return next;
  }

  rememberPermission(origin: string, permission: string, allow: boolean): void {
    const b = this.browser();
    const rest = b.permissions.filter((p) => !(p.origin === origin && p.permission === permission));
    this.setBrowser({ permissions: [...rest, { origin, permission, allow }] });
  }
}

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
}

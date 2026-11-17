// Data model shared by the main process and the renderer UIs.

export const CATEGORY_KEYS = [
  'social',
  'entertainment',
  'video',
  'education',
  'productivity',
  'development',
  'shopping',
  'communication',
  'news',
  'gaming',
  'finance',
  'adult',
  'gambling',
  'dating',
  'drugs',
  'violence',
  'other',
] as const;
export type CategoryKey = (typeof CATEGORY_KEYS)[number];

export const CATEGORY_LABELS: Record<CategoryKey, string> = {
  social: 'Social media',
  entertainment: 'Entertainment',
  video: 'Video streaming',
  education: 'Education',
  productivity: 'Productivity',
  development: 'Development',
  shopping: 'Shopping',
  communication: 'Communication',
  news: 'News',
  gaming: 'Gaming',
  finance: 'Finance',
  adult: 'Adult content',
  gambling: 'Gambling',
  dating: 'Dating',
  drugs: 'Drugs',
  violence: 'Violence & graphic',
  other: 'Other',
};

/** +1 productive, -1 distracting, 0 neutral. Used for productive/distracting time. */
export const CATEGORY_PRODUCTIVITY: Record<CategoryKey, -1 | 0 | 1> = {
  social: -1,
  entertainment: -1,
  video: -1,
  education: 1,
  productivity: 1,
  development: 1,
  shopping: -1,
  communication: 0,
  news: 0,
  gaming: -1,
  finance: 0,
  adult: -1,
  gambling: -1,
  dating: -1,
  drugs: -1,
  violence: -1,
  other: 0,
};

/** Categories governed by Content Safety rather than ordinary schedules. */
export const SAFETY_CATEGORIES = ['adult', 'gambling', 'dating', 'drugs', 'violence'] as const;
export type SafetyCategory = (typeof SAFETY_CATEGORIES)[number];

export function isCategoryKey(v: unknown): v is CategoryKey {
  return typeof v === 'string' && (CATEGORY_KEYS as readonly string[]).includes(v);
}

// ---- Scheduling --------------------------------------------------------

/** Monday = 0 ... Sunday = 6 (ISO order). */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export const WEEKDAY_LABELS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** Minutes since local midnight; start inclusive, end exclusive. 0 <= start < end <= 1440. */
export interface TimeWindow {
  start: number;
  end: number;
  effect: 'allow' | 'block';
}

export type DayPolicy =
  | { mode: 'allow_all' }
  | { mode: 'block_all' }
  | { mode: 'windows'; windows: TimeWindow[] };

/** Exactly 7 entries, Monday first. */
export type WeeklySchedule = DayPolicy[];

export type RuleTarget =
  | { type: 'domain'; value: string }
  | { type: 'category'; value: CategoryKey };

export interface BlockRule {
  id: number;
  name: string;
  target: RuleTarget;
  schedule: WeeklySchedule;
  enabled: boolean;
  createdAt: number;
}

export interface ScheduleTemplate {
  id: number;
  name: string;
  schedule: WeeklySchedule;
}

export type LimitTarget = RuleTarget | { type: 'total'; value: '' };

export interface UsageLimit {
  id: number;
  target: LimitTarget;
  period: 'day' | 'week';
  limitMinutes: number;
  enabled: boolean;
}

export interface TemporaryAllowance {
  id: number;
  target: RuleTarget;
  grantedAt: number;
  expiresAt: number;
}

// ---- Focus -------------------------------------------------------------

export interface FocusProfile {
  id: number;
  name: string;
  /** blocklist: block listed sites/categories. allowlist: allow only listed ones. */
  mode: 'blocklist' | 'allowlist';
  domains: string[];
  categories: CategoryKey[];
}

export type FocusPhase = 'idle' | 'running' | 'paused' | 'break';

export interface FocusState {
  phase: FocusPhase;
  sessionId: number | null;
  profileId: number | null;
  profileName: string | null;
  plannedMs: number;
  /** Focused time accumulated so far (excludes pauses and breaks). */
  elapsedMs: number;
  /** Wall time when the current running/break stretch started. */
  phaseStartedAt: number | null;
  breakMs: number;
  interruptions: number;
}

export interface FocusSchedule {
  id: number;
  profileId: number;
  /** Bit i set = runs on weekday i (Monday = bit 0). */
  weekdayMask: number;
  startMinute: number;
  durationMinutes: number;
  enabled: boolean;
}

// ---- Content safety ----------------------------------------------------

export type SafetyMode = 'off' | 'standard' | 'strict' | 'custom';

export interface SafetySettings {
  mode: SafetyMode;
  blockedCategories: SafetyCategory[];
  safeSearch: boolean;
  imageDetection: boolean;
  /** 0..1, probability threshold used by the image classifier. */
  imageSensitivity: number;
  allowlist: string[];
}

// ---- Verdicts ----------------------------------------------------------

export type BlockReason = 'site_schedule' | 'category_schedule' | 'limit' | 'focus' | 'safety';

export interface Verdict {
  blocked: boolean;
  reason?: BlockReason;
  ruleId?: number;
  /** Human-readable detail for the blocked page. */
  detail?: string;
  /** When the verdict is expected to change, if known (epoch ms). */
  until?: number;
}

// ---- Reports -----------------------------------------------------------

export interface SiteUsage {
  host: string;
  category: CategoryKey;
  activeMs: number;
  visits: number;
  firstSeen: number;
  lastSeen: number;
}

export interface UsageReport {
  from: string; // YYYY-MM-DD inclusive
  to: string; // YYYY-MM-DD inclusive
  totalMs: number;
  productiveMs: number;
  distractingMs: number;
  visits: number;
  sites: SiteUsage[];
  categories: { category: CategoryKey; activeMs: number }[];
  daily: { day: string; activeMs: number; productiveMs: number; distractingMs: number }[];
  hourly: number[]; // 24 buckets of active ms
  blockedAttempts: number;
  blockedByReason: Record<string, number>;
  safetyBlocks: number;
  focus: { sessions: number; completed: number; focusedMs: number; interruptions: number };
  limitViolations: number;
  previous?: { totalMs: number; productiveMs: number; distractingMs: number };
}

export interface HistoryEntry {
  id: number;
  url: string;
  title: string;
  visitedAt: number;
}

export interface Bookmark {
  id: number;
  parentId: number | null;
  title: string;
  url: string | null; // null = folder
  position: number;
}

export interface DownloadItem {
  id: string;
  url: string;
  filename: string;
  savePath: string;
  totalBytes: number;
  receivedBytes: number;
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted' | 'paused';
  startedAt: number;
}

export const GROUP_COLORS = ['blue', 'red', 'yellow', 'green', 'pink', 'purple', 'cyan', 'orange', 'grey'] as const;
export type GroupColor = (typeof GROUP_COLORS)[number];

export interface TabGroup {
  id: number;
  title: string;
  color: GroupColor;
  collapsed: boolean;
}

export interface TabInfo {
  id: number;
  title: string;
  url: string;
  favicon: string | null;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  pinned: boolean;
  audible: boolean;
  secure: 'secure' | 'insecure' | 'internal' | 'none';
  zoom: number;
  progress: number;
  groupId: number | null;
}

export interface WindowState {
  windowId: number;
  private: boolean;
  activeTabId: number | null;
  tabs: TabInfo[];
  groups: TabGroup[];
  /** Changes when a page's content classification changes. */
  pageVersion: number;
  focus: FocusState;
  bookmarked: boolean;
}

export interface NotificationSettings {
  enabled: boolean;
  limitWarningPercent: number; // e.g. 80
  quietHours: { enabled: boolean; start: number; end: number }; // minutes
  categories: { limits: boolean; focus: boolean; summaries: boolean; safety: boolean };
}

export interface GeneralSettings {
  searchEngine: 'duckduckgo' | 'google' | 'bing' | 'brave';
  homePage: string;
  idleThresholdSeconds: number;
  mediaIdleCapMinutes: number;
  onboarded: boolean;
  theme: 'system' | 'light' | 'dark';
  retentionDays: number;
}

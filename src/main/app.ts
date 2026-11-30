import {
  app,
  BaseWindow,
  dialog,
  Menu,
  net,
  powerMonitor,
  session as electronSession,
  shell,
  webContents as allWebContents,
  type DownloadItem as ElectronDownload,
  type Session,
  type WebContents,
  type MenuItemConstructorOptions,
} from 'electron';
import { existsSync, readFileSync } from 'node:fs';
import { join, normalize, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { CategoryKey, DownloadItem, FocusState, RuleTarget, TabGroup, Verdict } from '../shared/model';
import { CATEGORY_LABELS, GROUP_COLORS } from '../shared/model';
import { FocusDb, localDay } from './db';
import { DomainList } from './domainList';
import { AdBlocker, dataSaverSkips, isSlowConnection, type AdHostData } from './engine/adblock';
import { Classifier, classifyPageSignals, parseOverrides, type DomainDatabase } from './engine/classifier';
import { normalizeHost, registrableDomain, reportingHost } from './engine/hosts';
import { evaluate, usedMsForLimit, type PolicySnapshot, type Site } from './engine/policy';
import { classifyPage, isContentClassifiable, makeCreatorKey, PAGE_CATEGORIES, type PageSignals, type PageVerdict } from './engine/pageClassifier';
import { ActivityTracker, DEFAULT_TRACKER_CONFIG } from './engine/tracker';
import { FocusService } from './services/focus';
import { Notifier } from './services/notifier';
import { Settings } from './services/settings';
import { UsageStore } from './services/usage';
import { enforceSafeSearch, internalUrl, isInternalUrl, NEW_TAB_URL } from './urls';
import { FocusWindow, type Tab, type WindowHost } from './windows';

const PRIVATE_PARTITION = 'focus-private';
const TICK_MS = 5_000;

interface SavedSession {
  windows: { tabs: { url: string; pinned: boolean; groupId?: number | null }[]; activeIndex: number; groups?: TabGroup[] }[];
}

export class FocusApp implements WindowHost {
  readonly db: FocusDb;
  readonly settings: Settings;
  readonly classifier: Classifier;
  readonly adBlocker: AdBlocker;
  /** Requests skipped this run, shown in Settings → Speed & data. */
  readonly speed = { adsBlocked: 0, fontsSkipped: 0 };
  /** Reported by the toolbar from the Network Information API. */
  private slowConnection = false;
  readonly domainList: DomainList;
  readonly usage: UsageStore;
  readonly tracker: ActivityTracker;
  readonly focus: FocusService;
  readonly notifier: Notifier;
  readonly windows = new Set<FocusWindow>();
  readonly downloads = new Map<string, DownloadItem & { item?: ElectronDownload }>();
  readonly preloadPath: string;
  readonly rendererRoot: string;
  readonly startedAt = Date.now();

  private locked = false;
  /** Per-tab page classification, keyed by webContents id, valid only for `url`. */
  private readonly pageVerdicts = new Map<number, { url: string; verdict: PageVerdict | null; channel: string | null }>();
  /** Tabs let through a category block so their content can be checked; value = audio was muted before. */
  private readonly pendingPageCheck = new Map<number, boolean>();
  private readonly pageCheckTimers = new Map<number, NodeJS.Timeout>();
  private pageChecks = 0;

  /** Bumped whenever a page classification changes, so the toolbar knows to refresh. */
  pageVersion(): number {
    return this.pageChecks;
  }
  private suspended = false;
  private lastMinute = -1;
  private sessionSaveTimer: NodeJS.Timeout | null = null;
  private allowanceTimers: NodeJS.Timeout[] = [];
  private readonly configuredSessions = new WeakSet<Session>();
  private quitting = false;

  constructor(userDataDir: string, private readonly appRoot: string) {
    this.preloadPath = join(appRoot, 'dist', 'preload', 'index.js');
    this.rendererRoot = join(appRoot, 'dist', 'renderer');
    this.db = new FocusDb(join(userDataDir, 'focus.db'));
    this.settings = new Settings(this.db);
    const data = JSON.parse(readFileSync(join(appRoot, 'dist', 'data', 'domains.json'), 'utf8')) as DomainDatabase;
    // SQLite can't read inside app.asar; the packaged build keeps this file unpacked.
    const listPath = join(appRoot.replace(/app\.asar$/, 'app.asar.unpacked'), 'dist', 'data', 'generated', 'domains.db');
    this.domainList = new DomainList(listPath);
    this.classifier = new Classifier(data, this.domainList.lookup);
    const adData = JSON.parse(readFileSync(join(appRoot, 'dist', 'data', 'adhosts.json'), 'utf8')) as AdHostData;
    this.adBlocker = new AdBlocker(adData);
    this.classifier.setOverrides(parseOverrides(this.db.listOverrides()));
    this.usage = new UsageStore(this.db);
    const g = this.settings.general();
    this.tracker = new ActivityTracker(this.usage, {
      ...DEFAULT_TRACKER_CONFIG,
      idleThresholdSeconds: g.idleThresholdSeconds,
      mediaIdleCapSeconds: g.mediaIdleCapMinutes * 60,
    });
    this.focus = new FocusService(this.db);
    this.notifier = new Notifier(this.db, () => this.settings.notifications());
  }

  // ---- Startup -----------------------------------------------------------------

  start(): void {
    this.configureSession(electronSession.defaultSession);
    this.wireFocus();
    this.wirePower();
    this.restoreSession();
    setInterval(() => this.tick(), TICK_MS);
    // Housekeeping off the startup path: old raw records are deleted shortly after launch.
    setTimeout(() => {
      try { this.db.applyRetention(this.settings.general().retentionDays); } catch { /* db closed on quick exit */ }
    }, 5_000);
    this.scheduleAllowanceExpiry();
  }

  /** Protocol, enforcement, permissions and downloads for one session (normal or private). */
  configureSession(ses: Session): void {
    if (this.configuredSessions.has(ses)) return;
    this.configuredSessions.add(ses);

    // focus:// serves only files from the built renderer directory.
    ses.protocol.handle('focus', async (req) => {
      const url = new URL(req.url);
      if (url.host !== 'app') return new Response('Not found', { status: 404 });
      const rel = normalize(decodeURIComponent(url.pathname)).replace(/^[/\\]+/, '');
      const file = resolve(this.rendererRoot, rel || 'app.html');
      if (!file.startsWith(this.rendererRoot + sep) || !existsSync(file)) return new Response('Not found', { status: 404 });
      const res = await net.fetch(pathToFileURL(file).toString());
      const headers = new Headers(res.headers);
      headers.set('Content-Security-Policy',
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: http:; " +
        "connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
      headers.set('X-Content-Type-Options', 'nosniff');
      return new Response(res.body, { status: res.status, headers });
    });

    // Navigation enforcement: every main-frame and sub-frame request, including
    // every redirect hop, passes through here before it is sent.
    ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
      const isMain = details.resourceType === 'mainFrame';
      // Speed: skip ad/tracker downloads, and web fonts in Data Saver mode.
      if (!isMain) {
        const b = this.settings.browser();
        if (b.blockAds && this.adBlocker.shouldBlock(details.url, details.resourceType)) {
          this.speed.adsBlocked++;
          return callback({ cancel: true });
        }
        if (details.resourceType !== 'subFrame' && this.dataSaverActive() && dataSaverSkips(details.resourceType)) {
          this.speed.fontsSkipped++;
          return callback({ cancel: true });
        }
      }
      if (!isMain && details.resourceType !== 'subFrame') return callback({});
      const site = this.siteFor(details.url);
      if (!site) return callback({});
      const verdict = this.evaluateSite(site);
      const wcReq = details.webContents;
      if (verdict.blocked && isMain && wcReq && !wcReq.isDestroyed() && this.couldPassOnContent(site, verdict)) {
        // Let it load muted; the page check decides within a couple of seconds.
        if (!this.pendingPageCheck.has(wcReq.id)) this.pendingPageCheck.set(wcReq.id, wcReq.isAudioMuted());
        wcReq.setAudioMuted(true);
        return callback({});
      }
      if (verdict.blocked) {
        if (isMain) {
          this.recordBlock(site, verdict);
          const wc = details.webContents;
          callback({ cancel: true });
          if (wc && !wc.isDestroyed()) setImmediate(() => this.showBlockedPage(wc, details.url, site, verdict));
        } else {
          callback({ cancel: true });
        }
        return;
      }
      if (isMain && this.settings.safety().safeSearch && this.settings.safety().mode !== 'off') {
        const safe = enforceSafeSearch(details.url);
        if (safe) return callback({ redirectURL: safe });
      }
      callback({});
    });

    // One listener per session is allowed, so both header rules live here.
    ses.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
      if (/^https?:\/\/([^/]+\.)?(youtube\.com|youtube-nocookie\.com|googlevideo\.com)(:\d+)?\//.test(details.url)) {
        const s = this.settings.safety();
        if (s.safeSearch && s.mode !== 'off') details.requestHeaders['YouTube-Restrict'] = s.mode === 'strict' ? 'Strict' : 'Moderate';
      }
      // Standard "Save-Data" client hint: sites that honour it send lighter pages.
      if (this.dataSaverActive()) details.requestHeaders['Save-Data'] = 'on';
      callback({ requestHeaders: details.requestHeaders });
    });

    ses.setPermissionRequestHandler((wc, permission, callback, details) => {
      void this.decidePermission(wc, permission, details.requestingUrl, (details as { mediaTypes?: string[] }).mediaTypes)
        .then(callback);
    });
    ses.setPermissionCheckHandler((_wc, permission, origin) => {
      if (origin.startsWith('focus://')) return permission === 'clipboard-sanitized-write';
      const saved = this.settings.browser().permissions.find((p) => p.origin === origin && p.permission === permission);
      if (saved) return saved.allow;
      return ['fullscreen', 'clipboard-sanitized-write', 'pointerLock'].includes(permission);
    });

    ses.on('will-download', (_e, item) => this.trackDownload(item, ses === this.privateSession()));
  }

  /** Data Saver is on when set to "on", or "auto" on a slow connection. */
  dataSaverActive(): boolean {
    const mode = this.settings.browser().dataSaver;
    return mode === 'on' || (mode === 'auto' && this.slowConnection);
  }

  /** From the toolbar's Network Information API reading (effectiveType, saveData). */
  setConnection(effectiveType: unknown, saveData: unknown): void {
    this.slowConnection = isSlowConnection(effectiveType, saveData);
  }

  speedStats() {
    return {
      ...this.speed,
      adHosts: this.adBlocker.size,
      slowConnection: this.slowConnection,
      dataSaverActive: this.dataSaverActive(),
    };
  }

  private privateSessionCache: Session | null = null;
  privateSession(): Session {
    if (!this.privateSessionCache) {
      this.privateSessionCache = electronSession.fromPartition(PRIVATE_PARTITION, { cache: false });
      this.configureSession(this.privateSessionCache);
    }
    return this.privateSessionCache;
  }

  sessionFor(isPrivate: boolean): Session {
    return isPrivate ? this.privateSession() : electronSession.defaultSession;
  }

  // ---- Policy --------------------------------------------------------------------

  /**
   * The site for a URL. With a tab's webContents, a page-level classification
   * of that exact page (see engine/pageClassifier.ts) replaces the domain's
   * category for mixed-content sites such as YouTube.
   */
  siteFor(url: string, wc?: WebContents): Site | null {
    const host = normalizeHost(url);
    if (!host) return null;
    const c = this.classifier.classify(host);
    const site: Site = { host, reportingHost: reportingHost(host), category: c.category };
    const page = wc ? this.pageVerdicts.get(wc.id) : undefined;
    if (page?.verdict && sameDocument(page.url, url) && isContentClassifiable(c.category, c.source === 'user')) {
      site.category = page.verdict.category;
    }
    return site;
  }

  /** The page classification shown in the toolbar chip, if this tab has one. */
  pageInfo(wc: WebContents): { verdict: PageVerdict | null; channel: string | null; classifiable: boolean } | null {
    const url = wc.getURL();
    const host = normalizeHost(url);
    if (!host) return null;
    const c = this.classifier.classify(host);
    const page = this.pageVerdicts.get(wc.id);
    const fresh = page && sameDocument(page.url, url) ? page : null;
    return { verdict: fresh?.verdict ?? null, channel: fresh?.channel ?? null, classifiable: isContentClassifiable(c.category, c.source === 'user') };
  }

  /** The toolbar chip menu: what this page counts as, and how to change it. */
  showSiteMenu(w: FocusWindow): void {
    const tab = w.activeTab();
    if (!tab) return;
    const wc = tab.view.webContents;
    const url = wc.getURL();
    const site = this.siteFor(url, wc);
    const info = this.pageInfo(wc);
    if (!site || !info) return;
    const domainClass = this.classifier.classify(site.host);
    const choices = PAGE_CATEGORIES.filter((c) => c !== 'other');
    const label = (c: CategoryKey) => CATEGORY_LABELS[c];
    const why = info.verdict ? ` (${info.verdict.reason})` : domainClass.source === 'user' ? ' (your choice for this site)' : ' (site default)';
    const creatorKey = makeCreatorKey(site.reportingHost, info.channel);
    const rule = creatorKey ? this.creatorRules().get(creatorKey) : undefined;
    const items: MenuItemConstructorOptions[] = [
      { label: `Counted as ${label(site.category)}${why}`, enabled: false },
      { type: 'separator' },
    ];
    if (info.channel && creatorKey) {
      items.push({
        label: `Always count “${info.channel}” as`,
        submenu: [
          ...choices.map((c): MenuItemConstructorOptions => ({ label: label(c), type: 'radio', checked: rule === c, click: () => this.setCreatorRule(creatorKey, c) })),
          { type: 'separator' },
          { label: 'Decide from each video’s content', type: 'radio', checked: !rule, click: () => this.setCreatorRule(creatorKey, null) },
        ],
      });
    }
    items.push({
      label: `Count all of ${site.reportingHost} as`,
      submenu: [
        ...choices.map((c): MenuItemConstructorOptions => ({
          label: label(c), type: 'radio', checked: domainClass.source === 'user' && domainClass.category === c,
          click: () => this.setClassification(site.reportingHost, c),
        })),
        { type: 'separator' },
        {
          label: info.classifiable || domainClass.source !== 'user' ? 'Decide from each page’s content' : 'Use the default',
          type: 'radio', checked: domainClass.source !== 'user', click: () => this.setClassification(site.reportingHost, null),
        },
      ],
    });
    items.push({ type: 'separator' }, { label: 'Open Screen time', click: () => w.createTab(internalUrl('screentime')) });
    Menu.buildFromTemplate(items).popup({ window: w.win });
  }

  /** Your "always count this channel as …" rules, keyed by makeCreatorKey(). */
  creatorRules(): Map<string, CategoryKey> {
    const raw = this.db.getSetting<Record<string, string>>('creatorRules', {});
    return new Map(Object.entries(raw).filter(([, v]) => (PAGE_CATEGORIES as readonly string[]).includes(v)) as [string, CategoryKey][]);
  }

  setCreatorRule(key: string, category: CategoryKey | null): void {
    const raw = this.db.getSetting<Record<string, string>>('creatorRules', {});
    if (category) raw[key.slice(0, 220)] = category;
    else delete raw[key];
    this.db.setSetting('creatorRules', raw);
    // Re-read every open page against the new rule.
    for (const w of this.windows) for (const t of w.tabs) this.classifyTab(t, w, 0);
  }

  /**
   * True if a block of this site depends only on its *category*, so a page
   * with different content (a lecture on YouTube during "block video") could
   * be allowed. Site rules and content safety are never deferred.
   */
  private couldPassOnContent(site: Site, verdict: Verdict): boolean {
    if (verdict.reason === 'safety' || verdict.reason === 'site_schedule') return false;
    const c = this.classifier.classify(site.host);
    if (!isContentClassifiable(c.category, c.source === 'user')) return false;
    const snap = this.snapshot();
    const now = new Date();
    return (['education', 'development', 'productivity'] as CategoryKey[]).some((category) => !evaluate({ ...site, category }, snap, now).blocked);
  }

  snapshot(): PolicySnapshot {
    const now = Date.now();
    return {
      rules: this.db.listRules(),
      limits: this.db.listLimits(),
      allowances: this.db.listActiveAllowances(now),
      safety: this.settings.safety(),
      focus: this.focus.current(),
      focusProfile: this.focus.profile(),
      usage: this.usage.counters(this.tracker.active()),
    };
  }

  evaluateSite(site: Site): Verdict {
    return evaluate(site, this.snapshot(), new Date());
  }

  private recordBlock(site: Site, verdict: Verdict): void {
    this.db.recordBlockedAttempt(Date.now(), site.reportingHost, verdict.reason ?? 'unknown', verdict.ruleId ?? null);
    if (verdict.reason === 'safety') this.db.recordSafetyEvent(Date.now(), site.reportingHost, 'domain', 'blocked', null);
    if (verdict.reason === 'focus') this.focus.recordInterruption();
  }

  showBlockedPage(wc: WebContents, url: string, site: Site, verdict: Verdict): void {
    const params: Record<string, string> = {
      url, host: site.reportingHost, category: site.category, reason: verdict.reason ?? '',
      detail: verdict.detail ?? '', strict: String(verdict.reason === 'safety' && this.settings.safety().mode === 'strict'),
    };
    if (verdict.until) params.until = String(verdict.until);
    void wc.loadURL(internalUrl('blocked', params)).catch(() => {});
  }

  /** Re-checks every open tab, e.g. when a schedule window opens or a limit runs out. */
  reEvaluateTabs(): void {
    for (const w of this.windows) {
      for (const t of w.tabs) {
        const wc = t.view.webContents;
        const url = wc.getURL();
        const site = this.siteFor(url, wc);
        if (!site) continue;
        const verdict = this.evaluateSite(site);
        if (verdict.blocked) {
          this.recordBlock(site, verdict);
          this.showBlockedPage(wc, url, site, verdict);
        }
      }
    }
    for (const w of this.windows) w.pushState();
  }

  /** Grants temporary access to the registrable domain of `url`, then reopens it. */
  grantAllowance(url: string, minutes: number, sender: WebContents): void {
    const host = normalizeHost(url);
    if (!host) throw new Error('Invalid URL');
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 240) throw new Error('Allowance must be 1-240 minutes');
    const site = this.siteFor(url)!;
    const safety = this.settings.safety();
    if (safety.mode === 'strict' && (safety.blockedCategories as string[]).includes(site.category)) {
      throw new Error('Strict content safety does not allow temporary access to this site.');
    }
    const now = Date.now();
    const target: RuleTarget = { type: 'domain', value: registrableDomain(host) };
    this.db.addAllowance(target, now, now + minutes * 60_000);
    this.scheduleAllowanceExpiry();
    void sender.loadURL(url).catch(() => {});
  }

  private scheduleAllowanceExpiry(): void {
    for (const t of this.allowanceTimers) clearTimeout(t);
    const now = Date.now();
    this.allowanceTimers = this.db.listActiveAllowances(now)
      .filter((a) => a.expiresAt - now < 2 ** 31 - 1)
      .map((a) => setTimeout(() => this.reEvaluateTabs(), a.expiresAt - now + 250));
  }

  /** Call after any change to rules, limits, settings or classifications. */
  policyChanged(): void {
    this.scheduleAllowanceExpiry();
    this.reEvaluateTabs();
  }

  // ---- Tracking, limits, schedules -----------------------------------------------

  private focusedWindow(): FocusWindow | null {
    const focused = BaseWindow.getFocusedWindow();
    if (!focused) return null;
    for (const w of this.windows) if (w.win === focused) return w;
    return null;
  }

  /** Feeds the tracker with the current foreground state. */
  updateTracking(): void {
    const w = this.focusedWindow();
    const tab = w?.activeTab();
    const url = tab?.view.webContents.getURL() ?? '';
    const site = this.siteFor(url, tab?.view.webContents);
    this.tracker.update({
      host: site?.reportingHost ?? null,
      category: site?.category ?? 'other',
      isPrivate: !!w?.isPrivate,
      windowFocused: !!w,
      idleSeconds: powerMonitor.getSystemIdleTime(),
      mediaPlaying: !!tab && tab.view.webContents.isCurrentlyAudible(),
      locked: this.locked,
      suspended: this.suspended,
    });
  }

  private tick(): void {
    this.updateTracking();
    this.tracker.tick();
    this.focus.tick();
    this.checkLimits();
    const minute = Math.floor(Date.now() / 60_000);
    if (minute !== this.lastMinute) {
      // Schedules are minute-granular: re-check open tabs on every minute boundary.
      this.lastMinute = minute;
      this.reEvaluateTabs();
    }
  }

  private checkLimits(): void {
    const live = this.tracker.active();
    if (!live) return;
    const site: Site = { host: live.host, reportingHost: live.host, category: live.category };
    const usage = this.usage.counters(live);
    const warnPct = this.settings.notifications().limitWarningPercent;
    const day = localDay(Date.now());
    for (const limit of this.db.listLimits()) {
      if (!limit.enabled) continue;
      const applies = limit.target.type === 'total' ||
        (limit.target.type === 'category' ? limit.target.value === site.category : registrableDomain(site.host) === registrableDomain(limit.target.value));
      if (!applies) continue;
      const used = usedMsForLimit(limit, site, usage);
      const cap = limit.limitMinutes * 60_000;
      const what = limit.target.type === 'total' ? 'total browsing'
        : limit.target.type === 'category' ? CATEGORY_LABELS[limit.target.value] : limit.target.value;
      const period = limit.period === 'day' ? 'daily' : 'weekly';
      if (used >= cap) {
        if (this.db.recordLimitViolation(Date.now(), limit.id)) {
          this.notifier.notify('limits', 'Limit reached', `You've reached your ${period} ${limit.limitMinutes}-minute limit for ${what}.`, `limit:${limit.id}:${day}:100`);
          this.reEvaluateTabs();
        }
      } else if (used >= (cap * warnPct) / 100) {
        this.notifier.notify('limits', `${warnPct}% of your limit used`,
          `You've used ${Math.round(used / 60_000)} of ${limit.limitMinutes} minutes of your ${period} limit for ${what}.`,
          `limit:${limit.id}:${day}:${warnPct}`);
      }
    }
  }

  private wirePower(): void {
    powerMonitor.on('lock-screen', () => { this.locked = true; this.updateTracking(); });
    powerMonitor.on('unlock-screen', () => { this.locked = false; this.updateTracking(); });
    powerMonitor.on('suspend', () => { this.suspended = true; this.tracker.flush(); this.updateTracking(); });
    powerMonitor.on('resume', () => {
      this.suspended = false;
      this.updateTracking();
      this.scheduleAllowanceExpiry();
      this.reEvaluateTabs(); // the day or schedule may have changed while asleep
    });
  }

  private wireFocus(): void {
    this.focus.on('changed', (s: FocusState) => {
      for (const w of this.windows) w.pushState();
      this.broadcast('focus', s);
      this.reEvaluateTabs();
    });
    this.focus.on('completed', (s) => {
      const done = this.db.focusSessionsBetween(localDay(Date.now()), localDay(Date.now())).filter((x) => x.completed).length;
      this.notifier.notify('focus', 'Focus session complete',
        `${Math.round(s.plannedMs / 60_000)} minutes of focus${s.profileName ? ` (${s.profileName})` : ''}. ${done} completed today.`);
    });
    this.focus.on('breakOver', () => this.notifier.notify('focus', 'Break is over', 'Ready for another focus session?'));
    this.focus.on('upcoming', (name, mins) =>
      this.notifier.notify('focus', 'Focus session soon', `Your scheduled “${name}” focus session starts in ${mins} minutes.`,
        `focus-upcoming:${name}:${localDay(Date.now())}:${new Date().getHours()}:${new Date().getMinutes()}`));
  }

  // ---- WindowHost ------------------------------------------------------------------

  searchEngine() { return this.settings.general().searchEngine; }
  homePage() { return this.settings.general().homePage || NEW_TAB_URL; }
  focusState() { return this.focus.current(); }
  blockPopups() { return this.settings.browser().blockPopups; }
  isBookmarked(url: string) { return this.db.findBookmarkByUrl(url) !== undefined; }

  toggleBookmark(url: string, title: string): void {
    if (!/^(https?|file):/.test(url)) return;
    const id = this.db.findBookmarkByUrl(url);
    if (id !== undefined) this.db.deleteBookmark(id);
    else this.db.addBookmark(null, title || url, url);
    this.broadcast('bookmarks', null);
  }

  openWindow(opts: { isPrivate: boolean; urls?: string[] }): FocusWindow {
    const w = new FocusWindow(this, { isPrivate: opts.isPrivate, urls: opts.urls?.map((url) => ({ url })) });
    this.windows.add(w);
    return w;
  }

  onWindowChanged(_w: FocusWindow): void {
    this.updateTracking();
    this.saveSessionSoon();
  }

  onWindowClosed(w: FocusWindow): void {
    const wasLast = [...this.windows].filter((x) => !x.isPrivate).length === 1 && !w.isPrivate;
    this.windows.delete(w);
    // Closing the last normal window keeps its tabs for next launch.
    if (!wasLast && !this.quitting) this.saveSessionNow();
    if (w.isPrivate && ![...this.windows].some((x) => x.isPrivate) && this.privateSessionCache) {
      void this.privateSessionCache.clearStorageData();
      void this.privateSessionCache.clearCache();
    }
    this.updateTracking();
    if (this.windows.size === 0) app.quit();
  }

  onNavigated(tab: Tab, w: FocusWindow): void {
    const wc = tab.view.webContents;
    const url = wc.getURL();
    if (!w.isPrivate && /^https?:/.test(url)) this.db.addHistory(url, wc.getTitle() || url, normalizeHost(url), Date.now());
    // Single-page sites (YouTube) change video without a page load: check the new page once it has rendered.
    if (/^https?:/.test(url)) this.classifyTab(tab, w, 1200);
    else if (this.pendingPageCheck.has(wc.id)) {
      wc.setAudioMuted(this.pendingPageCheck.get(wc.id)!);
      this.pendingPageCheck.delete(wc.id);
    }
    this.updateTracking();
    this.saveSessionSoon();
  }

  onTitle(tab: Tab, w: FocusWindow): void {
    const wc = tab.view.webContents;
    if (!w.isPrivate && /^https?:/.test(wc.getURL())) this.db.updateLatestHistoryTitle(wc.getURL(), wc.getTitle());
    if (/^https?:/.test(wc.getURL())) this.classifyTab(tab, w, 600);
  }

  /** Schedules (debounced) a page-content check of a tab. */
  classifyTab(tab: Tab, w: FocusWindow, delayMs: number): void {
    const wc = tab.view.webContents;
    const id = wc.id;
    clearTimeout(this.pageCheckTimers.get(id));
    this.pageCheckTimers.set(id, setTimeout(() => {
      this.pageCheckTimers.delete(id);
      if (!wc.isDestroyed()) void this.runPageCheck(tab, w);
    }, delayMs));
  }

  private async runPageCheck(tab: Tab, w: FocusWindow): Promise<void> {
    const wc = tab.view.webContents;
    const url = wc.getURL();
    const host = normalizeHost(url);
    if (!host) return this.settlePending(tab, w);
    const c = this.classifier.classify(host);
    if (!isContentClassifiable(c.category, c.source === 'user')) {
      this.pageVerdicts.delete(wc.id);
      return this.settlePending(tab, w);
    }
    let signals: PageSignals | null = null;
    try {
      const r = await wc.executeJavaScriptInIsolatedWorld(1002, [{ code: PAGE_SIGNALS_SCRIPT }]) as Record<string, unknown>;
      const s = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');
      signals = {
        url, title: s(r?.title, 300), description: s(r?.description, 600), keywords: s(r?.keywords, 300),
        headings: s(r?.headings, 200), channel: s(r?.channel, 100) || null, genre: s(r?.genre, 60) || null,
      };
    } catch { /* navigated away or not scriptable: keep the domain category */ }
    if (wc.isDestroyed() || wc.getURL() !== url) return; // a newer check will follow
    const verdict = signals ? classifyPage(signals, reportingHost(host), this.creatorRules()) : null;
    this.pageVerdicts.set(wc.id, { url, verdict, channel: signals?.channel ?? null });
    this.pageChecks++;
    this.settlePending(tab, w);
  }

  /** After a page check: enforce, restore audio if we muted it, refresh tracking and the toolbar. */
  private settlePending(tab: Tab, w: FocusWindow): void {
    const wc = tab.view.webContents;
    if (wc.isDestroyed()) return;
    const url = wc.getURL();
    const site = this.siteFor(url, wc);
    const verdict = site ? this.evaluateSite(site) : null;
    const pending = this.pendingPageCheck.get(wc.id);
    this.pendingPageCheck.delete(wc.id);
    if (site && verdict?.blocked) {
      this.recordBlock(site, verdict);
      this.showBlockedPage(wc, url, site, verdict);
    }
    if (pending !== undefined) wc.setAudioMuted(pending);
    this.updateTracking();
    w.pushState();
  }

  /** Local page-level classification: the RTA adult label and explicit titles. */
  onPageLoaded(tab: Tab, w: FocusWindow): void {
    const wc = tab.view.webContents;
    const url = wc.getURL();
    if (/^https?:/.test(url)) this.classifyTab(tab, w, 300);
    const site = this.siteFor(url);
    if (!site || this.settings.safety().mode === 'off') return;
    const current = this.classifier.classify(site.host);
    if (current.source === 'user' || current.source === 'database') return;
    void wc.executeJavaScriptInIsolatedWorld(1001, [{
      code: `({ title: document.title, rating: document.querySelector('meta[name="rating" i]')?.getAttribute('content') ?? null })`,
    }]).then((r: { title?: unknown; rating?: unknown }) => {
      const title = typeof r?.title === 'string' ? r.title.slice(0, 500) : '';
      const rating = typeof r?.rating === 'string' ? r.rating.slice(0, 200) : null;
      const cat = classifyPageSignals(title, rating);
      if (!cat || cat === current.category) return;
      this.classifier.recordPageSignal(site.host, cat);
      this.db.recordSafetyEvent(Date.now(), site.reportingHost, 'page', 'classified', null);
      this.notifier.notify('safety', 'Restricted content detected', `${site.reportingHost} was identified as adult content.`,
        `safety:${site.reportingHost}:${localDay(Date.now())}`);
      this.reEvaluateTabs();
    }).catch(() => { /* page navigated away */ });
  }

  // ---- Session restore ------------------------------------------------------------

  private saveSessionSoon(): void {
    if (this.sessionSaveTimer) return;
    this.sessionSaveTimer = setTimeout(() => {
      this.sessionSaveTimer = null;
      this.saveSessionNow();
    }, 1_000);
  }

  saveSessionNow(): void {
    const windows = [...this.windows].filter((w) => !w.isPrivate && !w.isDestroyed).map((w) => ({
      tabs: w.tabs.map((t) => ({ url: t.view.webContents.getURL() || NEW_TAB_URL, pinned: t.pinned, groupId: t.groupId })),
      activeIndex: Math.max(0, w.tabs.findIndex((t) => t.id === w.activeId)),
      groups: [...w.groups.values()],
    })).filter((w) => w.tabs.length > 0);
    if (windows.length) this.db.setSetting('session', { windows } satisfies SavedSession);
  }

  private restoreSession(): void {
    const saved = this.db.getSetting<SavedSession>('session', { windows: [] });
    const valid = saved.windows.filter((w) => Array.isArray(w.tabs) && w.tabs.length > 0);
    if (!valid.length) {
      this.openWindow({ isPrivate: false });
      return;
    }
    for (const sw of valid) {
      // Restored tabs pass through enforcement like any navigation.
      const tabs = sw.tabs.filter((t) => typeof t.url === 'string' && /^(https?|focus|file):/.test(t.url))
        .map((t) => ({ url: t.url, pinned: !!t.pinned, groupId: typeof t.groupId === 'number' ? t.groupId : null }));
      const groups = (Array.isArray(sw.groups) ? sw.groups : []).filter((g) =>
        g && typeof g.id === 'number' && typeof g.title === 'string' && (GROUP_COLORS as readonly string[]).includes(g.color))
        .map((g) => ({ id: g.id, title: g.title.slice(0, 40), color: g.color, collapsed: !!g.collapsed }));
      const w = new FocusWindow(this, { isPrivate: false, urls: tabs.length ? tabs : undefined, groups });
      this.windows.add(w);
      const active = w.tabs[sw.activeIndex];
      if (active) w.activate(active.id);
    }
  }

  // ---- Permissions & downloads --------------------------------------------------------

  private async decidePermission(wc: WebContents | null, permission: string, requestingUrl: string, mediaTypes?: string[]): Promise<boolean> {
    let origin: string;
    try {
      origin = new URL(requestingUrl).origin;
    } catch {
      return false;
    }
    if (origin.startsWith('focus://')) return false;
    if (['fullscreen', 'clipboard-sanitized-write', 'pointerLock'].includes(permission)) return true;
    const key = permission === 'media' ? `media:${(mediaTypes ?? []).sort().join('+') || 'any'}` : permission;
    const saved = this.settings.browser().permissions.find((p) => p.origin === origin && p.permission === key);
    if (saved) return saved.allow;
    const labels: Record<string, string> = {
      media: mediaTypes?.includes('video') && mediaTypes?.includes('audio') ? 'camera and microphone'
        : mediaTypes?.includes('video') ? 'camera' : 'microphone',
      geolocation: 'location', notifications: 'notifications', 'clipboard-read': 'clipboard',
      midi: 'MIDI devices', midiSysex: 'MIDI devices', 'display-capture': 'screen', openExternal: 'external apps',
    };
    const label = labels[permission];
    if (!label) return false; // unknown/unsupported permissions are denied
    const win = [...this.windows].find((w) => w.tabs.some((t) => t.view.webContents === wc))?.win;
    const opts = {
      type: 'question' as const,
      buttons: ['Allow', 'Block'],
      defaultId: 1,
      cancelId: 1,
      title: 'Permission request',
      message: `${origin} wants to use your ${label}.`,
      checkboxLabel: 'Remember this decision',
      checkboxChecked: true,
    };
    const r = win ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts);
    const allow = r.response === 0;
    if (r.checkboxChecked) this.settings.rememberPermission(origin, key, allow);
    return allow;
  }

  private trackDownload(item: ElectronDownload, isPrivate: boolean): void {
    const dir = app.getPath('downloads');
    const name = item.getFilename().replace(/[<>:"/\\|?*]/g, '_') || 'download';
    let path = join(dir, name);
    for (let i = 1; existsSync(path) && i < 1000; i++) {
      const dot = name.lastIndexOf('.');
      path = join(dir, dot > 0 ? `${name.slice(0, dot)} (${i})${name.slice(dot)}` : `${name} (${i})`);
    }
    item.setSavePath(path);
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const entry: DownloadItem & { item?: ElectronDownload } = {
      id, url: item.getURL(), filename: name, savePath: path, totalBytes: item.getTotalBytes(),
      receivedBytes: 0, state: 'progressing', startedAt: Date.now(), item,
    };
    this.downloads.set(id, entry);
    const push = () => this.broadcast('downloads', this.listDownloads());
    item.on('updated', (_e, state) => {
      entry.receivedBytes = item.getReceivedBytes();
      entry.totalBytes = item.getTotalBytes();
      entry.state = state === 'interrupted' ? 'interrupted' : item.isPaused() ? 'paused' : 'progressing';
      push();
    });
    item.once('done', (_e, state) => {
      entry.receivedBytes = item.getReceivedBytes();
      entry.state = state;
      entry.item = undefined;
      if (isPrivate) entry.url = '';
      push();
    });
    push();
  }

  listDownloads(): DownloadItem[] {
    return [...this.downloads.values()].map(({ item: _item, ...d }) => d).sort((a, b) => b.startedAt - a.startedAt);
  }

  downloadAction(id: string, action: 'cancel' | 'pause' | 'resume' | 'open' | 'show' | 'remove'): void {
    const d = this.downloads.get(id);
    if (!d) return;
    if (action === 'cancel') d.item?.cancel();
    if (action === 'pause') d.item?.pause();
    if (action === 'resume' && d.item?.canResume()) d.item.resume();
    if (action === 'open' && d.state === 'completed') void shell.openPath(d.savePath);
    if (action === 'show') shell.showItemInFolder(d.savePath);
    if (action === 'remove' && d.state !== 'progressing') this.downloads.delete(id);
    this.broadcast('downloads', this.listDownloads());
  }

  // ---- Misc ------------------------------------------------------------------------

  /** Sends an event to every internal page and toolbar. */
  broadcast(channel: string, payload: unknown): void {
    for (const wc of allWebContents.getAllWebContents()) {
      if (!wc.isDestroyed() && isInternalUrl(wc.getURL())) wc.send(channel, payload);
    }
  }

  windowForChrome(wc: WebContents): FocusWindow | undefined {
    return [...this.windows].find((w) => w.chrome.webContents === wc);
  }

  windowForTab(wc: WebContents): FocusWindow | undefined {
    return [...this.windows].find((w) => w.tabs.some((t) => t.view.webContents === wc));
  }

  /** Opens a URL in a new tab of the window that owns `sender` (or the last window). */
  openInTab(url: string, sender?: WebContents): void {
    const w = (sender && (this.windowForTab(sender) ?? this.windowForChrome(sender))) ?? [...this.windows].pop();
    if (w) w.createTab(url);
    else this.openWindow({ isPrivate: false, urls: [url] });
  }

  setClassification(host: string, category: CategoryKey | null): void {
    this.db.setOverride(host, category);
    this.classifier.setOverrides(parseOverrides(this.db.listOverrides()));
    this.policyChanged();
    // The site may have become (or stopped being) content-classified.
    for (const w of this.windows) for (const t of w.tabs) this.classifyTab(t, w, 0);
  }

  applyTrackerSettings(): void {
    const g = this.settings.general();
    this.tracker.setConfig({ ...DEFAULT_TRACKER_CONFIG, idleThresholdSeconds: g.idleThresholdSeconds, mediaIdleCapSeconds: g.mediaIdleCapMinutes * 60 });
  }

  showMainMenu(w: FocusWindow): void {
    const open = (route: string) => () => w.createTab(internalUrl(route));
    Menu.buildFromTemplate([
      { label: 'New tab', accelerator: 'CmdOrCtrl+T', click: () => w.createTab(NEW_TAB_URL) },
      { label: 'New window', accelerator: 'CmdOrCtrl+N', click: () => this.openWindow({ isPrivate: false }) },
      { label: 'New private window', accelerator: 'CmdOrCtrl+Shift+N', click: () => this.openWindow({ isPrivate: true }) },
      { type: 'separator' },
      { label: 'Today', click: open('dashboard') },
      { label: 'Screen time', click: open('screentime') },
      { label: 'Focus', click: open('focus') },
      { label: 'Blocking', click: open('blocking') },
      { label: 'Content safety', click: open('safety') },
      { type: 'separator' },
      { label: 'History', accelerator: 'CmdOrCtrl+H', click: open('history') },
      { label: 'Bookmarks', click: open('bookmarks') },
      { label: 'Downloads', accelerator: 'CmdOrCtrl+J', click: open('downloads') },
      { type: 'separator' },
      { label: 'Zoom in', accelerator: 'CmdOrCtrl+=', click: () => w.zoom(0.5) },
      { label: 'Zoom out', accelerator: 'CmdOrCtrl+-', click: () => w.zoom(-0.5) },
      { label: 'Reset zoom', accelerator: 'CmdOrCtrl+0', click: () => w.zoom(0) },
      { label: 'Full screen', accelerator: 'F11', click: () => w.win.setFullScreen(!w.win.isFullScreen()) },
      { label: 'Find in page…', accelerator: 'CmdOrCtrl+F', click: () => w.chrome.webContents.send('command', 'find') },
      { label: 'Print…', accelerator: 'CmdOrCtrl+P', click: () => w.activeTab()?.view.webContents.print() },
      { type: 'separator' },
      { label: 'Settings', click: open('settings') },
      { label: 'Privacy & data', click: open('privacy') },
      { label: 'How to use Focus Browser', accelerator: 'F1', click: open('help') },
      { label: 'About Focus Browser', click: open('about') },
      { type: 'separator' },
      { label: 'Exit', click: () => app.quit() },
    ]).popup({ window: w.win });
  }

  shutdown(): void {
    this.quitting = true;
    this.saveSessionNow();
    this.tracker.flush();
    if (this.focus.current().phase === 'running') this.focus.pause();
    this.db.close();
    this.domainList.close();
  }
}

/** Same page, ignoring the #fragment. */
function sameDocument(a: string, b: string): boolean {
  return a.split('#')[0] === b.split('#')[0];
}

/**
 * Collects page-classification signals. Runs in an isolated world (the page's
 * own scripts can't see or change it) and returns plain text only.
 * On YouTube, which changes videos without reloading, it reads the live video
 * title, channel and description, and trusts YouTube's category label only if
 * that label is for the video in the address bar.
 */
const PAGE_SIGNALS_SCRIPT = `(() => {
  const q = (s) => document.querySelector(s);
  const meta = (s) => q(s)?.getAttribute('content') || '';
  const text = (el) => (el?.textContent || '').replace(/\\s+/g, ' ').trim();
  let title = document.title;
  let description = meta('meta[name="description"]') || meta('meta[property="og:description"]');
  let channel = meta('meta[name="author"]') || meta('meta[property="article:author"]') || '';
  let genre = '';
  if (location.hostname.endsWith('youtube.com')) {
    const vid = new URLSearchParams(location.search).get('v');
    const h1 = text(q('ytd-watch-metadata h1'));
    if (h1) title = h1;
    const live = text(q('ytd-watch-metadata ytd-channel-name a')) || text(q('#owner #channel-name a'));
    channel = live || '';
    const d = text(q('ytd-watch-metadata #description-inline-expander')) || text(q('#description-inline-expander'));
    if (d) description = d;
    const mfUrl = q('link[itemprop="url"]')?.getAttribute('href') || '';
    const fresh = !!vid && mfUrl.includes(vid);
    if (fresh) {
      genre = meta('meta[itemprop="genre"]');
      if (!channel) channel = q('span[itemprop="author"] link[itemprop="name"]')?.getAttribute('content') || '';
    }
    if (!vid && location.pathname.startsWith('/@')) channel = decodeURIComponent(location.pathname.slice(2).split('/')[0]);
    if (vid && !fresh && !live) description = '';
  }
  return {
    title: title.slice(0, 300), description: description.slice(0, 600),
    keywords: meta('meta[name="keywords"]').slice(0, 300), headings: text(q('h1')).slice(0, 200),
    channel: channel.slice(0, 100), genre: genre.slice(0, 60),
  };
})()`;

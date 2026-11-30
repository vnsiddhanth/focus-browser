import { app, dialog, ipcMain, session as electronSession, type IpcMainInvokeEvent } from 'electron';
import { writeFileSync } from 'node:fs';
import type { FocusApp } from './app';
import { localDay } from './db';
import { normalizeHost, normalizeUserDomain, reportingHost } from './engine/hosts';
import { isValidDay, rangeFor, type RangePreset } from './engine/reports';
import { validateSchedule } from './engine/schedule';
import { buildReport } from './services/reportService';
import { mark, RENDERER_MARKS } from './perf';
import { CATEGORY_LABELS, isCategoryKey, type LimitTarget, type RuleTarget } from '../shared/model';
import { internalUrl, isInternalUrl, NEW_TAB_URL } from './urls';
import type { FocusWindow } from './windows';

type Scope = 'chrome' | 'app';
type Ctx = { event: IpcMainInvokeEvent; win?: FocusWindow };

class IpcError extends Error {}

const fail = (msg: string): never => { throw new IpcError(msg); };
const str = (v: unknown, max = 2048): string => (typeof v === 'string' && v.length <= max ? v : fail('Expected a string'));
const int = (v: unknown, min: number, max: number): number =>
  (Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : fail('Expected an integer in range'));
const bool = (v: unknown): boolean => (typeof v === 'boolean' ? v : fail('Expected a boolean'));
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : fail('Expected an object'));

function ruleTarget(v: unknown): RuleTarget {
  const o = obj(v);
  if (o.type === 'domain') {
    const d = normalizeUserDomain(str(o.value, 253));
    return d ? { type: 'domain', value: d } : fail('Invalid domain');
  }
  if (o.type === 'category' && isCategoryKey(o.value)) return { type: 'category', value: o.value };
  return fail('Invalid target');
}

function limitTarget(v: unknown): LimitTarget {
  const o = obj(v);
  return o.type === 'total' ? { type: 'total', value: '' } : ruleTarget(o);
}

/**
 * Registers every IPC handler. Each handler is scoped:
 *  - 'chrome': only a window's toolbar UI may call it,
 *  - 'app': only Focus Browser's own pages (focus://app, main frame) may call it.
 * Arguments are validated here; renderers are treated as untrusted.
 */
export function registerIpc(fa: FocusApp): void {
  const handle = (channel: string, scope: Scope, fn: (arg: unknown, ctx: Ctx) => unknown) => {
    ipcMain.handle(channel, async (event, arg) => {
      const frameUrl = event.senderFrame?.url ?? '';
      const isMainFrame = event.senderFrame === event.sender.mainFrame;
      if (!isMainFrame || !isInternalUrl(frameUrl)) throw new Error('Forbidden');
      const ctx: Ctx = { event };
      if (scope === 'chrome') {
        ctx.win = fa.windowForChrome(event.sender);
        if (!ctx.win) throw new Error('Forbidden');
      }
      try {
        return await fn(arg, ctx);
      } catch (e) {
        throw new Error(e instanceof Error ? e.message : 'Failed');
      }
    });
  };
  const changed = <T>(r: T): T => { fa.policyChanged(); return r; };

  // ---- Toolbar / tabs ------------------------------------------------------------
  handle('state:get', 'chrome', (_a, { win }) => win!.state());
  handle('tab:new', 'chrome', (_a, { win }) => { win!.createTab(NEW_TAB_URL); });
  handle('tab:close', 'chrome', (a, { win }) => win!.closeTab(int(a, 0, 2 ** 31)));
  handle('tab:activate', 'chrome', (a, { win }) => win!.activate(int(a, 0, 2 ** 31)));
  handle('tab:move', 'chrome', (a, { win }) => { const o = obj(a); win!.moveTab(int(o.id, 0, 2 ** 31), int(o.index, 0, 1000)); });
  handle('tab:menu', 'chrome', (a, { win }) => win!.showTabMenu(int(a, 0, 2 ** 31)));
  handle('group:menu', 'chrome', (a, { win }) => win!.showGroupMenu(int(a, 1, 2 ** 31)));
  handle('site:menu', 'chrome', (_a, { win }) => fa.showSiteMenu(win!));
  handle('group:update', 'chrome', (a, { win }) => {
    const o = obj(a);
    win!.updateGroup(int(o.id, 1, 2 ** 31), {
      title: o.title === undefined ? undefined : str(o.title, 40),
      collapsed: o.collapsed === undefined ? undefined : bool(o.collapsed),
    });
  });
  handle('nav:go', 'chrome', (a, { win }) => win!.navigate(str(a, 8192)));
  handle('nav:back', 'chrome', (_a, { win }) => { const h = win!.activeTab()?.view.webContents.navigationHistory; if (h?.canGoBack()) h.goBack(); });
  handle('nav:forward', 'chrome', (_a, { win }) => { const h = win!.activeTab()?.view.webContents.navigationHistory; if (h?.canGoForward()) h.goForward(); });
  handle('nav:reload', 'chrome', (_a, { win }) => win!.activeTab()?.view.webContents.reload());
  handle('nav:stop', 'chrome', (_a, { win }) => win!.activeTab()?.view.webContents.stop());
  handle('nav:home', 'chrome', (_a, { win }) => win!.navigate(fa.homePage()));
  handle('chrome:overlay', 'chrome', (a, { win }) => win!.setOverlay(bool(a)));
  handle('chrome:menu', 'chrome', (_a, { win }) => fa.showMainMenu(win!));
  handle('find', 'chrome', (a, { win }) => { const o = obj(a); win!.findInPage(str(o.text, 500), !!o.forward, !!o.findNext); });
  handle('find:stop', 'chrome', (_a, { win }) => win!.stopFind());
  handle('zoom', 'chrome', (a, { win }) => win!.zoom(Number(a) === 0 ? 0 : Number(a) > 0 ? 0.5 : -0.5));
  handle('bookmark:toggle', 'chrome', (_a, { win }) => {
    const wc = win!.activeTab()?.view.webContents;
    if (wc) fa.toggleBookmark(wc.getURL(), wc.getTitle());
    win!.pushState();
  });
  handle('window:new', 'chrome', (a) => { fa.openWindow({ isPrivate: !!a }); });
  handle('suggest', 'chrome', (a, { win }) => (win!.isPrivate ? [] : fa.db.suggest(str(a, 500))));
  handle('focus:quick', 'chrome', (_a, { win }) => win!.createTab(internalUrl('focus')));
  // Toolbar shortcuts to Focus Browser's own pages. Reuses the current tab when
  // it's already an internal page (e.g. a new tab), otherwise opens a new one.
  handle('open:page', 'chrome', (a, { win }) => {
    const page = str(a, 40);
    if (!['dashboard', 'blocking', 'focus', 'screentime', 'safety', 'settings', 'help'].includes(page)) fail('Unknown page');
    const current = win!.activeTab()?.view.webContents.getURL() ?? '';
    if (isInternalUrl(current) && !current.includes('#/blocked')) win!.navigate(internalUrl(page));
    else win!.createTab(internalUrl(page));
  });
  // The toolbar's site chip: today's time on the active site and the tightest
  // time limit that applies to it. Nothing for private windows.
  handle('site:status', 'chrome', (a, { win }) => {
    if (win!.isPrivate) return null;
    const url = str(a, 8192);
    const host = normalizeHost(url);
    if (!host) return null;
    const site = reportingHost(host);
    const wc = win!.activeTab()?.view.webContents;
    const pageWc = wc && wc.getURL() === url ? wc : undefined;
    const category = fa.siteFor(url, pageWc)?.category ?? fa.classifier.classify(host).category;
    const page = pageWc ? fa.pageInfo(pageWc) : null;
    const usage = fa.usage.counters(fa.tracker.active());
    let limit: { leftMs: number; period: 'day' | 'week'; label: string } | null = null;
    for (const l of fa.db.listLimits()) {
      if (!l.enabled) continue;
      const t = l.target;
      const week = l.period === 'week';
      let used: number | null = null;
      if (t.type === 'total') used = week ? usage.weekTotalMs : usage.dayTotalMs;
      else if (t.type === 'category' && t.value === category) used = (week ? usage.weekByCategory : usage.dayByCategory).get(t.value) ?? 0;
      else if (t.type === 'domain' && reportingHost(t.value) === site) used = (week ? usage.weekByHost : usage.dayByHost).get(site) ?? 0;
      if (used === null) continue;
      const leftMs = Math.max(0, l.limitMinutes * 60_000 - used);
      if (!limit || leftMs < limit.leftMs) {
        limit = { leftMs, period: l.period, label: t.type === 'total' ? 'all browsing' : t.type === 'category' ? t.value : site };
      }
    }
    return { host: site, category, categoryLabel: CATEGORY_LABELS[category], byContent: !!page?.verdict, reason: page?.verdict?.reason ?? null, todayMs: usage.dayByHost.get(site) ?? 0, limit };
  });

  // ---- Reports ---------------------------------------------------------------------
  handle('report:get', 'app', (a) => {
    const o = obj(a);
    let range: { from: string; to: string };
    if (typeof o.preset === 'string') {
      const presets: RangePreset[] = ['today', 'yesterday', 'last7', 'last30', 'thisWeek', 'lastWeek', 'thisMonth', 'lastMonth'];
      if (!presets.includes(o.preset as RangePreset)) fail('Unknown range');
      range = rangeFor(o.preset as RangePreset, new Date());
    } else {
      if (!isValidDay(o.from) || !isValidDay(o.to) || o.from > o.to) fail('Invalid date range');
      range = { from: o.from as string, to: o.to as string };
    }
    return buildReport(fa.db, range.from, range.to, fa.tracker.active());
  });
  handle('report:live', 'app', () => fa.tracker.active());

  // ---- Rules, templates, limits, allowances -------------------------------------------
  handle('rules:list', 'app', () => fa.db.listRules());
  handle('rules:save', 'app', (a) => {
    const o = obj(a);
    return changed(fa.db.saveRule({
      id: o.id === undefined ? undefined : int(o.id, 1, 2 ** 31),
      name: str(o.name, 100).trim() || fail('Name required'),
      target: ruleTarget(o.target),
      schedule: validateSchedule(o.schedule),
      enabled: bool(o.enabled),
    }));
  });
  handle('rules:delete', 'app', (a) => changed(fa.db.deleteRule(int(a, 1, 2 ** 31))));
  handle('templates:list', 'app', () => fa.db.listTemplates());
  handle('templates:save', 'app', (a) => { const o = obj(a); return fa.db.saveTemplate(str(o.name, 100), o.schedule); });
  handle('templates:delete', 'app', (a) => fa.db.deleteTemplate(int(a, 1, 2 ** 31)));
  handle('limits:list', 'app', () => fa.db.listLimits());
  handle('limits:save', 'app', (a) => {
    const o = obj(a);
    return changed(fa.db.saveLimit({
      id: o.id === undefined ? undefined : int(o.id, 1, 2 ** 31),
      target: limitTarget(o.target),
      period: o.period === 'week' ? 'week' : o.period === 'day' ? 'day' : fail('Invalid period'),
      limitMinutes: int(o.limitMinutes, 1, 10_080),
      enabled: bool(o.enabled),
    }));
  });
  handle('limits:delete', 'app', (a) => changed(fa.db.deleteLimit(int(a, 1, 2 ** 31))));
  handle('allowances:list', 'app', () => fa.db.listActiveAllowances(Date.now()));
  handle('allowance:revoke', 'app', (a) => changed(fa.db.revokeAllowance(int(a, 1, 2 ** 31))));
  handle('allowance:grant', 'app', (a, { event }) => {
    const o = obj(a);
    fa.grantAllowance(str(o.url, 8192), int(o.minutes, 1, 240), event.sender);
  });
  handle('usage:limitsStatus', 'app', () => {
    const usage = fa.usage.counters(fa.tracker.active());
    return fa.db.listLimits().map((l) => {
      const week = l.period === 'week';
      const t = l.target;
      const used = t.type === 'total' ? (week ? usage.weekTotalMs : usage.dayTotalMs)
        : t.type === 'category' ? (week ? usage.weekByCategory : usage.dayByCategory).get(t.value) ?? 0
        : (week ? usage.weekByHost : usage.dayByHost).get(reportingHost(t.value)) ?? 0;
      return { id: l.id, usedMs: used };
    });
  });

  // ---- Focus ---------------------------------------------------------------------------
  handle('focus:state', 'app', () => fa.focus.current());
  handle('focus:start', 'app', (a) => {
    const o = obj(a);
    return fa.focus.start(o.profileId === null || o.profileId === undefined ? null : int(o.profileId, 1, 2 ** 31),
      int(o.minutes, 1, 600), o.breakMinutes === undefined ? 0 : int(o.breakMinutes, 0, 120));
  });
  handle('focus:pause', 'app', () => fa.focus.pause());
  handle('focus:resume', 'app', () => fa.focus.resume());
  handle('focus:end', 'app', () => fa.focus.end(false));
  handle('focus:history', 'app', () => fa.db.focusSessionsBetween(localDay(Date.now() - 30 * 86_400_000), localDay(Date.now())));
  handle('profiles:list', 'app', () => fa.db.listFocusProfiles());
  handle('profiles:save', 'app', (a) => {
    const o = obj(a);
    const domains = Array.isArray(o.domains) ? o.domains.map((d) => normalizeUserDomain(String(d))).filter(Boolean) : [];
    const categories = Array.isArray(o.categories) ? o.categories.filter(isCategoryKey) : [];
    return changed(fa.db.saveFocusProfile({
      id: o.id === undefined ? undefined : int(o.id, 1, 2 ** 31),
      name: str(o.name, 100).trim() || fail('Name required'),
      mode: o.mode === 'allowlist' ? 'allowlist' : 'blocklist',
      domains: [...new Set(domains)].slice(0, 500),
      categories: [...new Set(categories)],
    }));
  });
  handle('profiles:delete', 'app', (a) => changed(fa.db.deleteFocusProfile(int(a, 1, 2 ** 31))));
  handle('focusSchedules:list', 'app', () => fa.db.listFocusSchedules());
  handle('focusSchedules:save', 'app', (a) => {
    const o = obj(a);
    return fa.db.saveFocusSchedule({
      id: o.id === undefined ? undefined : int(o.id, 1, 2 ** 31),
      profileId: int(o.profileId, 1, 2 ** 31),
      weekdayMask: int(o.weekdayMask, 1, 127),
      startMinute: int(o.startMinute, 0, 1439),
      durationMinutes: int(o.durationMinutes, 1, 600),
      enabled: bool(o.enabled),
    });
  });
  handle('focusSchedules:delete', 'app', (a) => fa.db.deleteFocusSchedule(int(a, 1, 2 ** 31)));

  // ---- Content safety & classification -----------------------------------------------
  handle('safety:get', 'app', () => fa.settings.safety());
  handle('safety:set', 'app', (a) => changed(fa.settings.setSafety(obj(a))));
  handle('safety:events', 'app', () => fa.db.safetyEvents());
  handle('safety:report', 'app', (a) => {
    const o = obj(a);
    const host = normalizeUserDomain(str(o.host, 253)) || fail('Invalid domain');
    const category = isCategoryKey(o.category) ? o.category : fail('Invalid category');
    fa.db.addFalsePositiveReport(host, category, str(o.note ?? '', 1000));
    if (o.applyLocally === true) fa.setClassification(host, category);
  });
  handle('safety:reports', 'app', () => fa.db.listFalsePositiveReports());
  handle('classify:get', 'app', (a) => {
    const raw = str(a, 2048);
    const host = normalizeHost(raw) || normalizeUserDomain(raw);
    if (!host) return null;
    return { host, ...fa.classifier.classify(host) };
  });
  handle('classify:info', 'app', () => ({
    curated: fa.classifier.size,
    list: fa.domainList.info,
    domains: fa.classifier.size + fa.domainList.info.total,
    version: fa.classifier.version,
  }));
  handle('overrides:list', 'app', () => fa.db.listOverrides());
  handle('override:set', 'app', (a) => {
    const o = obj(a);
    const host = normalizeUserDomain(str(o.host, 253)) || fail('Invalid domain');
    fa.setClassification(host, o.category === null ? null : isCategoryKey(o.category) ? o.category : fail('Invalid category'));
  });

  // ---- History, bookmarks, downloads ----------------------------------------------------
  handle('history:search', 'app', (a) => fa.db.searchHistory(str(a ?? '', 500)));
  handle('history:delete', 'app', (a) => fa.db.deleteHistory(Array.isArray(a) ? a.map((x) => int(x, 1, 2 ** 53)) : fail('Expected ids')));
  handle('history:clear', 'app', () => fa.db.clearHistory());
  handle('bookmarks:list', 'app', () => fa.db.listBookmarks());
  handle('bookmarks:add', 'app', (a) => {
    const o = obj(a);
    const url = o.url === null ? null : str(o.url, 8192);
    if (url !== null && !/^(https?|file):/.test(url)) fail('Only web and file URLs can be bookmarked');
    const id = fa.db.addBookmark(o.parentId === null || o.parentId === undefined ? null : int(o.parentId, 1, 2 ** 31), str(o.title, 500), url);
    fa.broadcast('bookmarks', null);
    return id;
  });
  handle('bookmarks:update', 'app', (a) => {
    const o = obj(a);
    const url = o.url === null ? null : str(o.url, 8192);
    if (url !== null && !/^(https?|file):/.test(url)) fail('Only web and file URLs can be bookmarked');
    fa.db.updateBookmark(int(o.id, 1, 2 ** 31), str(o.title, 500), url, o.parentId === null || o.parentId === undefined ? null : int(o.parentId, 1, 2 ** 31));
    fa.broadcast('bookmarks', null);
  });
  handle('bookmarks:delete', 'app', (a) => { fa.db.deleteBookmark(int(a, 1, 2 ** 31)); fa.broadcast('bookmarks', null); });
  handle('downloads:list', 'app', () => fa.listDownloads());
  handle('download:action', 'app', (a) => {
    const o = obj(a);
    const action = o.action;
    if (!['cancel', 'pause', 'resume', 'open', 'show', 'remove'].includes(action as string)) fail('Invalid action');
    fa.downloadAction(str(o.id, 100), action as 'cancel');
  });

  // ---- Settings, privacy -----------------------------------------------------------------
  handle('settings:get', 'app', () => ({
    general: fa.settings.general(), notifications: fa.settings.notifications(), browser: fa.settings.browser(),
  }));
  handle('settings:set', 'app', (a) => {
    const o = obj(a);
    if (o.general) { fa.settings.setGeneral(obj(o.general)); fa.applyTrackerSettings(); }
    if (o.notifications) fa.settings.setNotifications(obj(o.notifications));
    if (o.browser) fa.settings.setBrowser(obj(o.browser));
    return { general: fa.settings.general(), notifications: fa.settings.notifications(), browser: fa.settings.browser() };
  });
  handle('privacy:summary', 'app', () => ({
    tables: fa.db.storageSummary(),
    dataPath: app.getPath('userData'),
    recoveredSegments: fa.db.recoveredSegments,
  }));
  handle('privacy:delete', 'app', async (a) => {
    const kind = str(a, 40);
    if (!['history', 'analytics', 'focus', 'classifications', 'safety', 'all', 'cookies'].includes(kind)) fail('Invalid kind');
    if (kind === 'cookies') {
      await electronSession.defaultSession.clearStorageData();
      await electronSession.defaultSession.clearCache();
      return 0;
    }
    const n = fa.db.deleteData(kind as 'all');
    fa.settings.invalidate(); // "all" also deletes settings
    if (kind === 'all') await electronSession.defaultSession.clearStorageData();
    fa.usage.reload();
    fa.classifier.setOverrides(new Map());
    fa.policyChanged();
    return n;
  });
  handle('privacy:export', 'app', async (_a, { event }) => {
    const win = fa.windowForTab(event.sender)?.win;
    const opts = {
      title: 'Export your data',
      defaultPath: `focus-browser-export-${localDay(Date.now())}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    };
    const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
    if (r.canceled || !r.filePath) return null;
    writeFileSync(r.filePath, JSON.stringify({ exportedAt: new Date().toISOString(), app: app.getVersion(), data: fa.db.exportAll() }, null, 2));
    return r.filePath;
  });
  handle('permissions:list', 'app', () => fa.settings.browser().permissions);
  handle('permissions:revoke', 'app', (a) => {
    const o = obj(a);
    const b = fa.settings.browser();
    fa.settings.setBrowser({ permissions: b.permissions.filter((p) => !(p.origin === o.origin && p.permission === o.permission)) });
  });

  // ---- Misc ------------------------------------------------------------------------------
  handle('open:url', 'app', (a, { event }) => {
    const url = str(a, 8192);
    if (!/^(https?|focus):/.test(url)) fail('Unsupported URL');
    if (url.startsWith('focus:') && !isInternalUrl(url)) fail('Unsupported URL');
    fa.openInTab(url, event.sender);
  });
  handle('navigate:self', 'app', (a, { event }) => {
    const url = str(a, 8192);
    if (!/^https?:/.test(url) && !isInternalUrl(url)) fail('Unsupported URL');
    void event.sender.loadURL(url);
  });
  handle('network:quality', 'chrome', (a) => {
    const o = obj(a);
    fa.setConnection(o.effectiveType, o.saveData);
  });
  handle('speed:stats', 'app', () => fa.speedStats());
  handle('perf:mark', 'app', (a) => { const name = str(a, 40); if (RENDERER_MARKS.has(name)) mark(name); });
  handle('app:info', 'app', () => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    chromium: process.versions.chrome,
    node: process.versions.node,
    startedAt: fa.startedAt,
    domains: fa.classifier.size + fa.domainList.info.total,
    curated: fa.classifier.size,
    list: fa.domainList.info,
  }));
}

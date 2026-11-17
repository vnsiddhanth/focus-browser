import {
  app,
  BaseWindow,
  clipboard,
  Menu,
  nativeTheme,
  session as electronSession,
  WebContentsView,
  type Input,
  type MenuItemConstructorOptions,
  type Session,
  type WebContents,
} from 'electron';
import { GROUP_COLORS, type FocusState, type GroupColor, type TabGroup, type TabInfo, type WindowState } from '../shared/model';
import { join } from 'node:path';
import { mark } from './perf';
import { CHROME_PAGE, internalUrl, isInternalUrl, NEW_TAB_URL, resolveInput } from './urls';

// The installed app uses the installer's ID (package.json build.appId). The
// dev build (electron.exe) gets its own, so the two never share a taskbar
// group, and so Windows' cached Electron icon for the old dev ID is not reused.
export const APP_USER_MODEL_ID = app.isPackaged ? 'app.focusbrowser.desktop' : 'app.focusbrowser.desktop.dev';
const ICON_PATH = join(__dirname, '..', process.platform === 'win32' ? 'icon.ico' : 'icon.png'); // dist/main -> dist/

/**
 * Windows draws a running app's taskbar button from its app ID, and in dev the
 * process is electron.exe, so the button showed the Electron logo (and Windows
 * caches that per app ID). Stamping the icon and relaunch command onto each
 * window makes the taskbar use our icon regardless of the exe or that cache.
 */
function setTaskbarDetails(win: BaseWindow): void {
  if (process.platform !== 'win32') return;
  win.setAppDetails({
    appId: APP_USER_MODEL_ID,
    appIconPath: ICON_PATH,
    appIconIndex: 0,
    relaunchCommand: app.isPackaged ? `"${process.execPath}"` : `"${process.execPath}" "${app.getAppPath()}"`,
    relaunchDisplayName: 'Focus Browser',
  });
}

const CHROME_HEIGHT = 84; // tab strip (40) + toolbar (44)
const TAB_STRIP_HEIGHT = 40;

/** Window-control colors matching the tab strip (see chrome.css). */
function titleBarColors(isPrivate: boolean): Electron.TitleBarOverlayOptions {
  if (isPrivate) return { color: '#1f1c33', symbolColor: '#d9d4ff', height: TAB_STRIP_HEIGHT };
  return nativeTheme.shouldUseDarkColors
    ? { color: '#232327', symbolColor: '#ececef', height: TAB_STRIP_HEIGHT }
    : { color: '#f0f0ed', symbolColor: '#1b1b1a', height: TAB_STRIP_HEIGHT };
}

/** What a window needs from the rest of the app. Keeps windows free of business logic. */
export interface WindowHost {
  preloadPath: string;
  searchEngine(): 'duckduckgo' | 'google' | 'bing' | 'brave';
  homePage(): string;
  focusState(): FocusState;
  isBookmarked(url: string): boolean;
  toggleBookmark(url: string, title: string): void;
  sessionFor(isPrivate: boolean): Session;
  openWindow(opts: { isPrivate: boolean; urls?: string[] }): FocusWindow;
  onWindowChanged(win: FocusWindow): void;
  onWindowClosed(win: FocusWindow): void;
  onNavigated(tab: Tab, win: FocusWindow): void;
  onTitle(tab: Tab, win: FocusWindow): void;
  onPageLoaded(tab: Tab, win: FocusWindow): void;
  blockPopups(): boolean;
  pageVersion(): number;
}

export interface Tab {
  id: number;
  view: WebContentsView;
  pinned: boolean;
  favicon: string | null;
  progress: number;
  groupId: number | null;
  /** The last http(s) URL a blocked page replaced, for "try again". */
  blockedUrl?: string;
}

export class FocusWindow {
  readonly win: BaseWindow;
  readonly chrome: WebContentsView;
  readonly isPrivate: boolean;
  readonly session: Session;
  tabs: Tab[] = [];
  /** Tab groups in this window. A group's tabs are always next to each other in `tabs`. */
  groups = new Map<number, TabGroup>();
  private nextGroupId = 1;
  activeId: number | null = null;
  private readonly closedTabs: string[] = [];
  private overlay = false;
  private htmlFullscreen = false;
  private pushScheduled = false;
  private destroyed = false;

  constructor(private readonly host: WindowHost, opts: { isPrivate: boolean; urls?: { url: string; pinned?: boolean; groupId?: number | null }[]; groups?: TabGroup[] }) {
    this.isPrivate = opts.isPrivate;
    this.session = host.sessionFor(opts.isPrivate);
    this.win = new BaseWindow({
      width: 1280,
      height: 820,
      minWidth: 520,
      minHeight: 400,
      title: opts.isPrivate ? 'Focus Browser — Private' : 'Focus Browser',
      icon: ICON_PATH,
      backgroundColor: opts.isPrivate ? '#1d1b2e' : '#f6f6f4',
      show: false,
      // Chrome-style: no OS title bar; the tab strip is the title bar and
      // Windows draws its min/max/close buttons over the tab strip's right end.
      titleBarStyle: 'hidden',
      titleBarOverlay: titleBarColors(opts.isPrivate),
    });
    setTaskbarDetails(this.win);
    const onTheme = () => { if (!this.destroyed) this.win.setTitleBarOverlay(titleBarColors(this.isPrivate)); };
    nativeTheme.on('updated', onTheme);
    this.win.on('closed', () => nativeTheme.off('updated', onTheme));

    this.chrome = new WebContentsView({
      webPreferences: {
        preload: host.preloadPath,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        session: electronSession.defaultSession, // chrome UI never shares the private session
      },
    });
    this.chrome.setBackgroundColor('#00000000');
    this.win.contentView.addChildView(this.chrome);
    void this.chrome.webContents.loadURL(`${CHROME_PAGE}${opts.isPrivate ? '?private=1' : ''}`);
    this.chrome.webContents.on('before-input-event', (e, input) => this.onKey(e, input));
    this.chrome.webContents.once('did-finish-load', () => {
      this.win.show();
      mark('window-shown');
      this.pushState();
    });

    this.win.on('resize', () => this.layout());
    this.win.on('focus', () => host.onWindowChanged(this));
    this.win.on('blur', () => host.onWindowChanged(this));
    this.win.on('closed', () => this.destroy());

    const initial: { url: string; pinned?: boolean; groupId?: number | null }[] = opts.urls?.length ? opts.urls : [{ url: host.homePage() }];
    for (const g of opts.groups ?? []) {
      this.groups.set(g.id, { ...g });
      this.nextGroupId = Math.max(this.nextGroupId, g.id + 1);
    }
    for (const t of initial) {
      const groupId = t.groupId != null && this.groups.has(t.groupId) ? t.groupId : null;
      this.createTab(t.url, { activate: false, pinned: t.pinned && groupId === null, groupId });
    }
    this.normalizeGroups();
    this.activate(this.tabs[0]!.id);
  }

  // ---- Tabs ----------------------------------------------------------------

  activeTab(): Tab | undefined {
    return this.tabs.find((t) => t.id === this.activeId);
  }

  tabById(id: number): Tab | undefined {
    return this.tabs.find((t) => t.id === id);
  }

  createTab(url: string, opts: { activate?: boolean; pinned?: boolean; afterId?: number; groupId?: number | null } = {}): Tab {
    const view = new WebContentsView({
      webPreferences: {
        preload: this.host.preloadPath,
        session: this.session,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true,
        spellcheck: true,
      },
    });
    view.setBackgroundColor('#ffffff');
    view.setVisible(false);
    // A tab opened next to a grouped tab (e.g. "New tab to the right", links) joins that group.
    const inherit = opts.afterId !== undefined ? this.tabById(opts.afterId)?.groupId ?? null : null;
    const groupId = opts.groupId !== undefined ? opts.groupId : inherit;
    const tab: Tab = { id: view.webContents.id, view, pinned: !!opts.pinned, favicon: null, progress: 0, groupId };
    const afterIdx = opts.afterId !== undefined ? this.tabs.findIndex((t) => t.id === opts.afterId) : -1;
    if (afterIdx >= 0) this.tabs.splice(afterIdx + 1, 0, tab);
    else this.tabs.push(tab);
    this.sortPinned();
    this.win.contentView.addChildView(view);
    this.wireTab(tab);
    void view.webContents.loadURL(url).catch(() => { /* failures surface via did-fail-load */ });
    if (opts.activate !== false) this.activate(tab.id);
    this.layout();
    this.pushState();
    return tab;
  }

  private wireTab(tab: Tab): void {
    const wc = tab.view.webContents;
    const changed = () => this.pushState();
    wc.on('before-input-event', (e, input) => this.onKey(e, input));
    // Web pages may not navigate into privileged focus:// pages.
    wc.on('will-navigate', (e) => {
      if (isInternalUrl(e.url) && !isInternalUrl(wc.getURL()) && wc.getURL() !== '') e.preventDefault();
    });
    wc.on('will-frame-navigate', (e) => {
      if (!e.isMainFrame && isInternalUrl(e.url)) e.preventDefault();
    });
    wc.on('did-start-loading', () => { tab.progress = 0.1; changed(); });
    wc.on('dom-ready', () => { tab.progress = 0.7; changed(); });
    wc.on('did-stop-loading', () => { tab.progress = 1; changed(); });
    wc.on('page-title-updated', () => { this.host.onTitle(tab, this); changed(); });
    wc.on('page-favicon-updated', (_e, favicons) => { tab.favicon = favicons[0] ?? null; changed(); });
    wc.on('did-navigate', () => { tab.favicon = null; this.host.onNavigated(tab, this); changed(); });
    wc.on('did-navigate-in-page', (_e, _url, isMainFrame) => { if (isMainFrame) { this.host.onNavigated(tab, this); changed(); } });
    wc.on('did-finish-load', () => { mark('first-page-loaded'); this.host.onPageLoaded(tab, this); });
    wc.on('audio-state-changed', changed);
    wc.on('zoom-changed', (_e, dir) => {
      wc.setZoomLevel(Math.max(-5, Math.min(5, wc.getZoomLevel() + (dir === 'in' ? 0.5 : -0.5))));
      changed();
    });
    wc.on('did-fail-load', (_e, code, description, url, isMainFrame) => {
      // -3 = aborted (user/redirect), -20 = blocked by client (our block page takes over).
      if (!isMainFrame || code === -3 || code === -20 || isInternalUrl(url)) return;
      void wc.loadURL(internalUrl('error', { code: String(code), description, url }));
    });
    wc.on('enter-html-full-screen', () => { this.htmlFullscreen = true; this.win.setFullScreen(true); this.layout(); });
    wc.on('leave-html-full-screen', () => { this.htmlFullscreen = false; this.win.setFullScreen(false); this.layout(); });
    wc.on('found-in-page', (_e, result) => this.chrome.webContents.send('find-result', {
      active: result.activeMatchOrdinal, matches: result.matches,
    }));
    wc.on('context-menu', (_e, params) => this.showContextMenu(tab, params));
    wc.setWindowOpenHandler(({ url, disposition, features }) => {
      const scriptedPopup = disposition === 'new-window' && !!features;
      if (scriptedPopup && this.host.blockPopups()) {
        this.chrome.webContents.send('popup-blocked', url);
        return { action: 'deny' };
      }
      if (/^(https?|focus):/.test(url)) {
        this.createTab(url, { activate: disposition !== 'background-tab', afterId: tab.id });
      }
      return { action: 'deny' };
    });
  }

  activate(id: number): void {
    const tab = this.tabById(id);
    if (!tab) return;
    // Switching to a tab inside a collapsed group opens the group.
    const group = tab.groupId !== null ? this.groups.get(tab.groupId) : undefined;
    if (group?.collapsed) group.collapsed = false;
    this.activeId = id;
    for (const t of this.tabs) t.view.setVisible(t.id === id);
    this.layout();
    if (!this.overlay) tab.view.webContents.focus();
    this.host.onWindowChanged(this);
    this.pushState();
  }

  closeTab(id: number): void {
    const idx = this.tabs.findIndex((t) => t.id === id);
    if (idx < 0) return;
    const [tab] = this.tabs.splice(idx, 1);
    const url = tab!.view.webContents.getURL();
    if (url && !this.isPrivate) this.closedTabs.push(url);
    if (this.closedTabs.length > 25) this.closedTabs.shift();
    this.win.contentView.removeChildView(tab!.view);
    tab!.view.webContents.close();
    if (this.tabs.length === 0) {
      this.win.close();
      return;
    }
    this.normalizeGroups();
    if (this.activeId === id) this.activate(this.tabs[Math.min(idx, this.tabs.length - 1)]!.id);
    this.host.onWindowChanged(this);
    this.pushState();
  }

  reopenClosedTab(): void {
    const url = this.closedTabs.pop();
    if (url) this.createTab(url);
  }

  duplicateTab(id: number): void {
    const tab = this.tabById(id);
    if (tab) this.createTab(tab.view.webContents.getURL(), { afterId: id });
  }

  setPinned(id: number, pinned: boolean): void {
    const tab = this.tabById(id);
    if (!tab) return;
    tab.pinned = pinned;
    if (pinned) tab.groupId = null; // pinned tabs live outside groups
    this.sortPinned();
    this.normalizeGroups();
    this.pushState();
  }

  moveTab(id: number, toIndex: number): void {
    const from = this.tabs.findIndex((t) => t.id === id);
    if (from < 0) return;
    const [tab] = this.tabs.splice(from, 1);
    this.tabs.splice(Math.max(0, Math.min(this.tabs.length, toIndex)), 0, tab!);
    this.sortPinned();
    this.normalizeGroups();
    this.host.onWindowChanged(this);
    this.pushState();
  }

  private sortPinned(): void {
    this.tabs = [...this.tabs.filter((t) => t.pinned), ...this.tabs.filter((t) => !t.pinned)];
  }

  // ---- Tab groups -----------------------------------------------------------

  /** Keeps each group's tabs together (at the group's first position) and drops empty groups. */
  private normalizeGroups(): void {
    const out: Tab[] = [];
    const placed = new Set<number>();
    for (const t of this.tabs) {
      if (t.groupId === null || !this.groups.has(t.groupId)) { t.groupId = null; out.push(t); continue; }
      if (placed.has(t.groupId)) continue;
      placed.add(t.groupId);
      out.push(...this.tabs.filter((x) => x.groupId === t.groupId));
    }
    this.tabs = out;
    for (const id of [...this.groups.keys()]) if (!placed.has(id)) this.groups.delete(id);
  }

  private unusedColor(): GroupColor {
    const used = new Set([...this.groups.values()].map((g) => g.color));
    return GROUP_COLORS.find((c) => !used.has(c)) ?? GROUP_COLORS[this.groups.size % GROUP_COLORS.length]!;
  }

  addToNewGroup(tabId: number): number | null {
    const tab = this.tabById(tabId);
    if (!tab) return null;
    const id = this.nextGroupId++;
    this.groups.set(id, { id, title: '', color: this.unusedColor(), collapsed: false });
    tab.pinned = false;
    tab.groupId = id;
    this.sortPinned();
    this.normalizeGroups();
    this.changed();
    this.chrome.webContents.send('command', `rename-group:${id}`);
    return id;
  }

  addToGroup(tabId: number, groupId: number): void {
    const tab = this.tabById(tabId);
    if (!tab || !this.groups.has(groupId)) return;
    tab.pinned = false;
    // Join at the end of the group.
    this.tabs.splice(this.tabs.indexOf(tab), 1);
    const last = this.tabs.map((t) => t.groupId).lastIndexOf(groupId);
    this.tabs.splice(last + 1, 0, tab);
    tab.groupId = groupId;
    this.sortPinned();
    this.normalizeGroups();
    this.changed();
  }

  removeFromGroup(tabId: number): void {
    const tab = this.tabById(tabId);
    if (!tab || tab.groupId === null) return;
    const groupId = tab.groupId;
    tab.groupId = null;
    // Step out just after the rest of the group.
    this.tabs.splice(this.tabs.indexOf(tab), 1);
    const last = this.tabs.map((t) => t.groupId).lastIndexOf(groupId);
    this.tabs.splice(last + 1, 0, tab);
    this.normalizeGroups();
    this.changed();
  }

  updateGroup(groupId: number, patch: { title?: string; color?: GroupColor; collapsed?: boolean }): void {
    const g = this.groups.get(groupId);
    if (!g) return;
    if (patch.title !== undefined) g.title = patch.title.slice(0, 40);
    if (patch.color !== undefined && (GROUP_COLORS as readonly string[]).includes(patch.color)) g.color = patch.color;
    if (patch.collapsed !== undefined) {
      g.collapsed = patch.collapsed;
      // Collapsing the group that holds the active tab moves to the nearest tab outside it.
      const active = this.activeTab();
      if (g.collapsed && active?.groupId === groupId) {
        const outside = this.tabs.filter((t) => t.groupId !== groupId);
        if (outside.length) this.activate(outside[0]!.id);
        else g.collapsed = false;
      }
    }
    this.changed();
  }

  ungroup(groupId: number): void {
    for (const t of this.tabs) if (t.groupId === groupId) t.groupId = null;
    this.groups.delete(groupId);
    this.changed();
  }

  closeGroup(groupId: number): void {
    const ids = this.tabs.filter((t) => t.groupId === groupId).map((t) => t.id);
    if (ids.length === this.tabs.length) this.createTab(NEW_TAB_URL, { groupId: null });
    for (const id of ids) this.closeTab(id);
  }

  showGroupMenu(groupId: number): void {
    const g = this.groups.get(groupId);
    if (!g) return;
    const first = this.tabs.filter((t) => t.groupId === groupId).at(-1);
    Menu.buildFromTemplate([
      { label: 'Rename…', click: () => this.chrome.webContents.send('command', `rename-group:${groupId}`) },
      {
        label: 'Colour',
        submenu: GROUP_COLORS.map((c) => ({ label: c[0]!.toUpperCase() + c.slice(1), type: 'radio' as const, checked: g.color === c, click: () => this.updateGroup(groupId, { color: c }) })),
      },
      { label: g.collapsed ? 'Expand' : 'Collapse', click: () => this.updateGroup(groupId, { collapsed: !g.collapsed }) },
      { label: 'New tab in group', click: () => this.createTab(NEW_TAB_URL, { afterId: first?.id, groupId }) },
      { type: 'separator' },
      { label: 'Ungroup', click: () => this.ungroup(groupId) },
      { label: 'Close group', click: () => this.closeGroup(groupId) },
    ]).popup({ window: this.win });
  }

  private changed(): void {
    this.host.onWindowChanged(this);
    this.pushState();
  }

  cycle(delta: number): void {
    if (!this.tabs.length) return;
    const idx = this.tabs.findIndex((t) => t.id === this.activeId);
    this.activate(this.tabs[(idx + delta + this.tabs.length) % this.tabs.length]!.id);
  }

  navigate(input: string, tabId = this.activeId): void {
    const tab = tabId !== null ? this.tabById(tabId) : undefined;
    if (!tab) return;
    const url = resolveInput(input, this.host.searchEngine());
    void tab.view.webContents.loadURL(url).catch(() => {});
    tab.view.webContents.focus();
  }

  // ---- Layout & state --------------------------------------------------------

  setOverlay(on: boolean): void {
    this.overlay = on;
    if (on) this.win.contentView.addChildView(this.chrome); // bring to top
    this.layout();
    if (!on) this.activeTab()?.view.webContents.focus();
  }

  layout(): void {
    if (this.destroyed) return;
    const [w = 0, h = 0] = this.win.getContentSize();
    if (this.htmlFullscreen) {
      this.chrome.setVisible(false);
      this.activeTab()?.view.setBounds({ x: 0, y: 0, width: w, height: h });
      return;
    }
    this.chrome.setVisible(true);
    this.chrome.setBounds({ x: 0, y: 0, width: w, height: this.overlay ? h : CHROME_HEIGHT });
    for (const t of this.tabs) t.view.setBounds({ x: 0, y: CHROME_HEIGHT, width: w, height: Math.max(0, h - CHROME_HEIGHT) });
  }

  tabInfo(t: Tab): TabInfo {
    const wc = t.view.webContents;
    const url = wc.getURL();
    const secure: TabInfo['secure'] = isInternalUrl(url) ? 'internal'
      : url.startsWith('https:') ? 'secure' : url.startsWith('http:') ? 'insecure' : 'none';
    return {
      id: t.id,
      title: wc.getTitle() || url || 'New tab',
      url,
      favicon: t.favicon,
      loading: wc.isLoading(),
      canGoBack: wc.navigationHistory.canGoBack(),
      canGoForward: wc.navigationHistory.canGoForward(),
      pinned: t.pinned,
      audible: wc.isCurrentlyAudible(),
      secure,
      zoom: Math.round(Math.pow(1.2, wc.getZoomLevel()) * 100),
      progress: t.progress,
      groupId: t.groupId,
    };
  }

  state(): WindowState {
    const active = this.activeTab();
    const url = active?.view.webContents.getURL() ?? '';
    return {
      windowId: this.win.id,
      private: this.isPrivate,
      activeTabId: this.activeId,
      tabs: this.tabs.map((t) => this.tabInfo(t)),
      groups: [...this.groups.values()],
      pageVersion: this.host.pageVersion(),
      focus: this.host.focusState(),
      bookmarked: !!url && this.host.isBookmarked(url),
    };
  }

  /** Coalesced push of window state to the toolbar UI. */
  pushState(): void {
    if (this.pushScheduled || this.destroyed) return;
    this.pushScheduled = true;
    setImmediate(() => {
      this.pushScheduled = false;
      if (this.destroyed || this.chrome.webContents.isDestroyed()) return;
      this.chrome.webContents.send('state', this.state());
      const t = this.activeTab();
      this.win.setTitle(t ? `${t.view.webContents.getTitle() || 'New tab'} — Focus Browser${this.isPrivate ? ' (Private)' : ''}` : 'Focus Browser');
    });
  }

  private destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const t of this.tabs) if (!t.view.webContents.isDestroyed()) t.view.webContents.close();
    if (!this.chrome.webContents.isDestroyed()) this.chrome.webContents.close();
    this.host.onWindowClosed(this);
  }

  get isDestroyed(): boolean {
    return this.destroyed;
  }

  // ---- Keyboard & menus --------------------------------------------------------

  /** Browser shortcuts work regardless of which view has focus. */
  private onKey(e: Electron.Event, input: Input): void {
    if (input.type !== 'keyDown') return;
    const ctrl = input.control || input.meta;
    const k = input.key.toLowerCase();
    const tab = this.activeTab();
    const wc = tab?.view.webContents;
    let handled = true;
    if (ctrl && input.shift && k === 't') this.reopenClosedTab();
    else if (ctrl && input.shift && k === 'n') this.host.openWindow({ isPrivate: true });
    else if (ctrl && input.shift && k === 'a') this.chrome.webContents.send('command', 'tab-search');
    else if (ctrl && input.shift && (k === 'i' || k === 'j')) wc?.toggleDevTools();
    else if (ctrl && input.shift && k === 'r') wc?.reloadIgnoringCache();
    else if (ctrl && input.shift && k === 'delete') this.createTab(internalUrl('privacy'));
    else if (ctrl && input.shift && k === 'tab') this.cycle(-1);
    else if (ctrl && k === 'tab') this.cycle(1);
    else if (ctrl && k === 't') this.createTab(NEW_TAB_URL);
    else if (ctrl && k === 'n') this.host.openWindow({ isPrivate: false });
    else if (ctrl && k === 'w') { if (tab) this.closeTab(tab.id); }
    else if (ctrl && (k === 'l' || k === 'e')) this.chrome.webContents.send('command', 'focus-omnibox');
    else if ((ctrl && k === 'r') || k === 'f5') wc?.reload();
    else if (ctrl && k === 'd') { if (wc) this.host.toggleBookmark(wc.getURL(), wc.getTitle()); this.pushState(); }
    else if (k === 'f1') this.createTab(internalUrl('help'));
    else if (ctrl && k === 'h') this.createTab(internalUrl('history'));
    else if (ctrl && k === 'j') this.createTab(internalUrl('downloads'));
    else if (ctrl && k === 'f') this.chrome.webContents.send('command', 'find');
    else if (ctrl && k === 'p') wc?.print();
    else if (ctrl && (k === '=' || k === '+')) this.zoom(0.5);
    else if (ctrl && k === '-') this.zoom(-0.5);
    else if (ctrl && k === '0') this.zoom(0);
    else if (ctrl && /^[1-9]$/.test(k)) {
      const n = Number(k);
      const target = n === 9 ? this.tabs[this.tabs.length - 1] : this.tabs[n - 1];
      if (target) this.activate(target.id);
    } else if (input.alt && k === 'arrowleft') { if (wc?.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); }
    else if (input.alt && k === 'arrowright') { if (wc?.navigationHistory.canGoForward()) wc.navigationHistory.goForward(); }
    else if (input.alt && k === 'home') this.navigate(this.host.homePage());
    else if (k === 'f11') this.win.setFullScreen(!this.win.isFullScreen());
    else if (k === 'f12') wc?.toggleDevTools();
    else if (k === 'escape' && this.htmlFullscreen) wc?.executeJavaScript('document.exitFullscreen()').catch(() => {});
    else handled = false;
    if (handled) e.preventDefault();
  }

  zoom(delta: number): void {
    const wc = this.activeTab()?.view.webContents;
    if (!wc) return;
    wc.setZoomLevel(delta === 0 ? 0 : Math.max(-5, Math.min(5, wc.getZoomLevel() + delta)));
    this.pushState();
  }

  private showContextMenu(tab: Tab, p: Electron.ContextMenuParams): void {
    const wc = tab.view.webContents;
    const items: MenuItemConstructorOptions[] = [];
    if (p.linkURL) {
      items.push(
        { label: 'Open link in new tab', click: () => this.createTab(p.linkURL, { activate: false, afterId: tab.id }) },
        { label: 'Open link in new window', click: () => this.host.openWindow({ isPrivate: this.isPrivate, urls: [p.linkURL] }) },
        { label: 'Open link in private window', click: () => this.host.openWindow({ isPrivate: true, urls: [p.linkURL] }) },
        { label: 'Copy link address', click: () => clipboard.writeText(p.linkURL) },
        { type: 'separator' },
      );
    }
    if (p.mediaType === 'image' && p.srcURL) {
      items.push(
        { label: 'Open image in new tab', click: () => this.createTab(p.srcURL, { activate: false, afterId: tab.id }) },
        { label: 'Save image as…', click: () => wc.downloadURL(p.srcURL) },
        { label: 'Copy image', click: () => wc.copyImageAt(p.x, p.y) },
        { label: 'Copy image address', click: () => clipboard.writeText(p.srcURL) },
        { type: 'separator' },
      );
    }
    if (p.isEditable) {
      items.push(
        { role: 'undo', enabled: p.editFlags.canUndo }, { role: 'redo', enabled: p.editFlags.canRedo }, { type: 'separator' },
        { role: 'cut', enabled: p.editFlags.canCut }, { role: 'copy', enabled: p.editFlags.canCopy },
        { role: 'paste', enabled: p.editFlags.canPaste }, { role: 'selectAll' }, { type: 'separator' },
      );
    } else if (p.selectionText) {
      const text = p.selectionText.trim().slice(0, 200);
      items.push(
        { role: 'copy' },
        { label: `Search for “${text.length > 30 ? `${text.slice(0, 30)}…` : text}”`, click: () => this.createTab(resolveInput(text, this.host.searchEngine()), { afterId: tab.id }) },
        { type: 'separator' },
      );
    }
    items.push(
      { label: 'Back', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() },
      { label: 'Forward', enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() },
      { label: 'Reload', click: () => wc.reload() },
      { type: 'separator' },
      { label: 'Print…', click: () => wc.print() },
      { label: 'Inspect', click: () => wc.inspectElement(p.x, p.y) },
    );
    Menu.buildFromTemplate(items).popup({ window: this.win });
  }

  showTabMenu(id: number): void {
    const tab = this.tabById(id);
    if (!tab) return;
    Menu.buildFromTemplate([
      { label: 'New tab to the right', click: () => this.createTab(NEW_TAB_URL, { afterId: id }) },
      { label: 'Reload', click: () => tab.view.webContents.reload() },
      { label: 'Duplicate', click: () => this.duplicateTab(id) },
      { label: tab.pinned ? 'Unpin' : 'Pin', click: () => this.setPinned(id, !tab.pinned) },
      { type: 'separator' },
      { label: 'Add to new group', click: () => this.addToNewGroup(id) },
      ...(this.groups.size > 0 ? [{
        label: 'Add to group',
        submenu: [...this.groups.values()].filter((g) => g.id !== tab.groupId).map((g) => ({
          label: g.title || `Unnamed ${g.color} group`, click: () => this.addToGroup(id, g.id),
        })),
        enabled: [...this.groups.values()].some((g) => g.id !== tab.groupId),
      }] : []),
      ...(tab.groupId !== null ? [{ label: 'Remove from group', click: () => this.removeFromGroup(id) }] : []),
      { type: 'separator' },
      { label: tab.view.webContents.isAudioMuted() ? 'Unmute site' : 'Mute site', click: () => { tab.view.webContents.setAudioMuted(!tab.view.webContents.isAudioMuted()); this.pushState(); } },
      { type: 'separator' },
      { label: 'Close', click: () => this.closeTab(id) },
      { label: 'Close other tabs', click: () => this.tabs.filter((t) => t.id !== id && !t.pinned).forEach((t) => this.closeTab(t.id)) },
      { label: 'Reopen closed tab', enabled: this.closedTabs.length > 0, click: () => this.reopenClosedTab() },
    ]).popup({ window: this.win });
  }

  findInPage(text: string, forward: boolean, findNext: boolean): void {
    const wc = this.activeTab()?.view.webContents;
    if (!wc) return;
    if (!text) { wc.stopFindInPage('clearSelection'); return; }
    wc.findInPage(text, { forward, findNext });
  }

  stopFind(): void {
    this.activeTab()?.view.webContents.stopFindInPage('clearSelection');
  }
}

export function isTabContents(win: FocusWindow, wc: WebContents): boolean {
  return win.tabs.some((t) => t.view.webContents === wc);
}

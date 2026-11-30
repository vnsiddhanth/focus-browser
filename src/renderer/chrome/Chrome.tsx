import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import type { TabGroup, TabInfo, WindowState } from '../../shared/model';
import { invoke, on } from '../lib/api';
import { formatClock, formatDuration } from '../lib/format';
import {
  IconBack, IconBan, IconChart, IconClock, IconClose, IconForward, IconHome, IconLock, IconMask, IconMenu, IconPin, IconPlus, IconReload,
  IconSearch, IconSpeaker, IconStar, IconTarget, IconWarn,
} from '../lib/icons';

const isPrivate = new URLSearchParams(location.search).get('private') === '1';
if (isPrivate) document.documentElement.dataset.theme = 'dark';

type Overlay = null | 'suggest' | 'tabsearch';

interface SiteStatus {
  host: string; category: string; categoryLabel: string; byContent: boolean; reason: string | null;
  todayMs: number; limit: { leftMs: number; period: 'day' | 'week'; label: string } | null;
}

const PAGE_NAMES: Record<string, string> = {
  dashboard: 'Today', screentime: 'Screen time', focus: 'Focus', blocking: 'Blocking', safety: 'Content safety',
  history: 'History', bookmarks: 'Bookmarks', downloads: 'Downloads', settings: 'Settings', privacy: 'Privacy & data',
  about: 'About', newtab: 'New tab', onboarding: 'New tab', help: 'How to use',
};

/** "Today", "Blocking"… for Focus Browser's own pages, or null for web pages and the blocked page. */
function internalPageName(url: string): string | null {
  if (!url.startsWith('focus://app/') || url.includes('#/blocked')) return null;
  const path = (url.split('#/')[1] ?? '').split('?')[0] ?? '';
  return PAGE_NAMES[path] ?? 'Focus Browser';
}

const isInternal = (url: string) => url.startsWith('focus://app/');
const PRODUCTIVE = new Set(['education', 'development', 'productivity']);
const DISTRACTING = new Set(['social', 'entertainment', 'video', 'gaming', 'shopping']);
const looksLikeAddress = (text: string) => /^[a-z]+:\/\//i.test(text) || /^[^\s]+\.[a-z]{2,}(\/.*)?$/i.test(text) || /^localhost(:\d+)?/i.test(text);

/** Internal pages show an empty address bar, except the blocked page, which shows the URL that was blocked. */
function displayUrl(url: string): string {
  if (url.startsWith('focus://app/app.html#/blocked')) {
    return new URLSearchParams(url.split('?')[1] ?? '').get('url') ?? '';
  }
  if (url.startsWith('focus://app/')) return '';
  return url;
}

export function Chrome() {
  const [state, setState] = useState<WindowState | null>(null);
  const [input, setInput] = useState('');
  const [editing, setEditing] = useState(false);
  const [suggestions, setSuggestions] = useState<{ url: string; title: string }[]>([]);
  const [selected, setSelected] = useState(-1);
  const [overlay, setOverlayState] = useState<Overlay>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findText, setFindText] = useState('');
  const [findResult, setFindResult] = useState<{ active: number; matches: number } | null>(null);
  const [tabQuery, setTabQuery] = useState('');
  const [popupNotice, setPopupNotice] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const omnibox = useRef<HTMLInputElement>(null);
  const findInput = useRef<HTMLInputElement>(null);
  const tabSearchInput = useRef<HTMLInputElement>(null);
  const dragId = useRef<number | null>(null);

  const active = useMemo(() => state?.tabs.find((t) => t.id === state.activeTabId) ?? null, [state]);
  const [site, setSite] = useState<SiteStatus | null>(null);
  const activeUrl = active?.url ?? '';
  useEffect(() => {
    if (!/^https?:/.test(activeUrl)) { setSite(null); return; }
    let live = true;
    const load = () => void invoke<SiteStatus | null>('site:status', activeUrl).then((s) => { if (live) setSite(s); }).catch(() => {});
    load();
    const t = setInterval(load, 30_000);
    return () => { live = false; clearInterval(t); };
  }, [activeUrl, state?.pageVersion]);
  const pageName = active ? internalPageName(active.url) : null;

  const setOverlay = useCallback((o: Overlay) => {
    setOverlayState(o);
    void invoke('chrome:overlay', o !== null);
  }, []);

  // Report connection quality so Data Saver ("auto") can switch on for 2G/3G.
  useEffect(() => {
    const conn = (navigator as Navigator & { connection?: EventTarget & { effectiveType?: string; saveData?: boolean } }).connection;
    if (!conn) return;
    const report = () => void invoke('network:quality', { effectiveType: conn.effectiveType, saveData: conn.saveData }).catch(() => {});
    report();
    conn.addEventListener('change', report);
    return () => conn.removeEventListener('change', report);
  }, []);

  useEffect(() => {
    void invoke<WindowState>('state:get').then(setState);
    const offs = [
      on<WindowState>('state', setState),
      on<{ active: number; matches: number }>('find-result', setFindResult),
      on<string>('popup-blocked', (url) => {
        setPopupNotice(url);
        setTimeout(() => setPopupNotice(null), 6000);
      }),
      on<string>('command', (cmd) => {
        if (cmd === 'focus-omnibox') { omnibox.current?.focus(); omnibox.current?.select(); }
        if (cmd === 'find') { setFindOpen(true); setTimeout(() => findInput.current?.select(), 0); }
        if (cmd.startsWith('rename-group:')) setRenaming(Number(cmd.split(':')[1]));
        if (cmd === 'tab-search') { setTabQuery(''); setOverlay('tabsearch'); setTimeout(() => tabSearchInput.current?.focus(), 0); }
      }),
    ];
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => { offs.forEach((f) => f()); clearInterval(timer); };
  }, [setOverlay]);

  // Keep the address bar in sync with the active tab unless the user is typing.
  useEffect(() => {
    if (!editing) setInput(active ? displayUrl(active.url) : '');
  }, [active?.url, active?.id, editing]);

  // New, empty tabs focus the address bar.
  useEffect(() => {
    if (active && active.url.includes('#/newtab')) omnibox.current?.focus();
  }, [active?.id]);

  const onOmniboxChange = async (v: string) => {
    setInput(v);
    setEditing(true);
    setSelected(-1);
    if (!v.trim()) { setSuggestions([]); if (overlay === 'suggest') setOverlay(null); return; }
    const s = v.trim().length < 2 ? [] : await invoke<{ url: string; title: string }[]>('suggest', v.trim());
    setSuggestions(s.slice(0, 7));
    if (overlay !== 'suggest') setOverlay('suggest');
  };

  const go = (value: string) => {
    if (!value.trim()) return;
    void invoke('nav:go', value);
    setEditing(false);
    setSuggestions([]);
    setOverlay(null);
    omnibox.current?.blur();
  };

  const onOmniboxKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') go(selected >= 0 ? suggestions[selected]!.url : input);
    else if (e.key === 'Escape') {
      setEditing(false);
      setSuggestions([]);
      setOverlay(null);
      setInput(active ? displayUrl(active.url) : '');
      omnibox.current?.blur();
    } else if (e.key === 'ArrowDown') { e.preventDefault(); setSelected((s) => Math.min(suggestions.length - 1, s + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSelected((s) => Math.max(-1, s - 1)); }
  };

  const doFind = (text: string, forward = true, findNext = false) => {
    setFindText(text);
    void invoke('find', { text, forward, findNext });
  };
  const closeFind = () => { setFindOpen(false); setFindResult(null); void invoke('find:stop'); };

  const onDrop = (e: DragEvent, target: TabInfo) => {
    e.preventDefault();
    if (dragId.current === null || !state) return;
    const index = state.tabs.findIndex((t) => t.id === target.id);
    void invoke('tab:move', { id: dragId.current, index });
    dragId.current = null;
  };

  const focus = state?.focus;
  const focusRemaining = focus && (focus.phase === 'running' || focus.phase === 'paused')
    ? focus.plannedMs - focus.elapsedMs
    : 0;
  // elapsedMs from main is a snapshot taken when state was pushed; advance it locally while running.
  const [focusSnapAt, setFocusSnapAt] = useState(Date.now());
  useEffect(() => setFocusSnapAt(Date.now()), [focus?.elapsedMs, focus?.phase]);
  const liveRemaining = focus?.phase === 'running' ? focusRemaining - (now - focusSnapAt) : focusRemaining;

  // The suggestion list sits directly under the address bar, whatever else is in the toolbar.
  const suggestPos = () => {
    const box = omnibox.current?.parentElement?.getBoundingClientRect();
    return box ? { left: box.left, width: box.width } : undefined;
  };

  const filteredTabs = state?.tabs.filter((t) =>
    !tabQuery || t.title.toLowerCase().includes(tabQuery.toLowerCase()) || t.url.toLowerCase().includes(tabQuery.toLowerCase())) ?? [];

  return (
    <div className={`chrome ${isPrivate ? 'private' : ''}`}>
      <div className="tabstrip" role="tablist" aria-label="Tabs">
        {isPrivate && <div className="private-badge" title="Private window: history and screen time are not saved"><IconMask size={15} /> Private</div>}
        {state?.tabs.map((t, i) => {
          const group = t.groupId !== null ? state.groups.find((g) => g.id === t.groupId) : undefined;
          const firstInGroup = !!group && state.tabs[i - 1]?.groupId !== t.groupId;
          const lastInGroup = !!group && state.tabs[i + 1]?.groupId !== t.groupId;
          return (
          <Fragment key={t.id}>
          {group && firstInGroup && (
            <GroupChip group={group} count={state.tabs.filter((x) => x.groupId === group.id).length} renaming={renaming === group.id}
              onRenamed={(title) => { setRenaming(null); if (title !== null) void invoke('group:update', { id: group.id, title }); }}
              onRename={() => setRenaming(group.id)} />
          )}
          {!(group?.collapsed) && (
          <div
            key={t.id}
            role="tab"
            aria-selected={t.id === state.activeTabId}
            tabIndex={0}
            className={`tab ${t.id === state.activeTabId ? 'active' : ''} ${t.pinned ? 'pinned' : ''} ${group ? `grouped g-${group.color}` : ''} ${lastInGroup ? 'group-end' : ''}`}
            title={t.title}
            draggable
            onDragStart={() => { dragId.current = t.id; }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => onDrop(e, t)}
            onMouseDown={(e) => {
              if (e.button === 1) { e.preventDefault(); void invoke('tab:close', t.id); }
              else if (e.button === 0) void invoke('tab:activate', t.id);
            }}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') void invoke('tab:activate', t.id); }}
            onContextMenu={(e) => { e.preventDefault(); void invoke('tab:menu', t.id); }}
          >
            <span className="tab-icon">
              {t.loading ? <span className="spinner" />
                : isInternal(t.url) ? <span className="brand-dot" aria-hidden />
                  : t.favicon ? <img src={t.favicon} alt="" /> : <span className="letter">{(t.title || '?').slice(0, 1).toUpperCase()}</span>}
            </span>
            {!t.pinned && <span className="tab-title">{t.title}</span>}
            {t.pinned && <IconPin size={10} className="pin-mark" />}
            {t.audible && <IconSpeaker size={13} className="audible" />}
            {!t.pinned && (
              <button className="tab-close" aria-label={`Close ${t.title}`} onMouseDown={(e) => e.stopPropagation()}
                onClick={(e) => { e.stopPropagation(); void invoke('tab:close', t.id); }}>
                <IconClose size={12} />
              </button>
            )}
          </div>
          )}
          </Fragment>
          );
        })}
        <button className="icon-btn newtab" aria-label="New tab (Ctrl+T)" title="New tab (Ctrl+T)" onClick={() => void invoke('tab:new')}>
          <IconPlus size={16} />
        </button>
        <div className="drag-space" />
        <button className="icon-btn" aria-label="Search tabs (Ctrl+Shift+A)" title="Search tabs (Ctrl+Shift+A)"
          onClick={() => { setTabQuery(''); setOverlay('tabsearch'); setTimeout(() => tabSearchInput.current?.focus(), 0); }}>
          <IconSearch size={15} />
        </button>
      </div>

      <div className="toolbar">
        <button className="icon-btn" aria-label="Back" title="Back (Alt+Left)" disabled={!active?.canGoBack} onClick={() => void invoke('nav:back')}><IconBack /></button>
        <button className="icon-btn" aria-label="Forward" title="Forward (Alt+Right)" disabled={!active?.canGoForward} onClick={() => void invoke('nav:forward')}><IconForward /></button>
        {active?.loading
          ? <button className="icon-btn" aria-label="Stop" title="Stop" onClick={() => void invoke('nav:stop')}><IconClose /></button>
          : <button className="icon-btn" aria-label="Reload" title="Reload (Ctrl+R)" onClick={() => void invoke('nav:reload')}><IconReload /></button>}
        <button className="icon-btn" aria-label="Home" title="Home" onClick={() => void invoke('nav:home')}><IconHome /></button>

        <div className={`omnibox ${editing ? 'editing' : ''}`}>
          <span className={`security ${active?.secure ?? 'none'}`} title={
            active?.secure === 'secure' ? 'Connection is secure (HTTPS)'
              : active?.secure === 'insecure' ? 'Not secure: this site does not use HTTPS'
                : active?.secure === 'internal' ? 'Focus Browser page' : ''}>
            {active?.secure === 'secure' && <IconLock size={13} />}
            {active?.secure === 'insecure' && <><IconWarn size={13} /><span className="not-secure">Not secure</span></>}
            {active?.secure === 'internal' && <IconTarget size={13} />}
            {(!active || active.secure === 'none') && <IconSearch size={13} />}
            {active?.secure === 'internal' && pageName && pageName !== 'New tab' && !editing && <span className="page-chip">{pageName}</span>}
          </span>
          <input
            ref={omnibox}
            aria-label="Address and search bar"
            placeholder={pageName && pageName !== 'New tab' && !editing ? '' : 'Search the web or type an address'}
            value={input}
            spellCheck={false}
            onChange={(e) => void onOmniboxChange(e.target.value)}
            onKeyDown={onOmniboxKey}
            onFocus={(e) => { setEditing(true); e.target.select(); }}
            onBlur={() => setTimeout(() => { setEditing(false); if (overlay === 'suggest') setOverlay(null); }, 150)}
          />
          {site && !editing && (
            <button type="button" className={`site-chip ${site.limit && site.limit.leftMs <= 10 * 60_000 ? 'warn' : ''} ${PRODUCTIVE.has(site.category) ? 'good' : DISTRACTING.has(site.category) ? 'bad' : ''}`}
              title={`${site.host} counts as ${site.categoryLabel}${site.reason ? ` (${site.reason})` : ''}. ${formatDuration(site.todayMs)} here today${site.limit ? ` · ${formatDuration(site.limit.leftMs)} left of your ${site.limit.period === 'day' ? 'daily' : 'weekly'} ${site.limit.label} limit` : ''}. Click to change.`}
              onClick={() => void invoke('site:menu')}>
              <span className="cat-dot" />
              <span>{site.categoryLabel}</span>
              {site.todayMs >= 60_000 && <span className="num site-time">· {formatDuration(site.todayMs)}</span>}
              {site.limit && <span className="num site-left">· {site.limit.leftMs > 0 ? `${formatDuration(site.limit.leftMs)} left` : 'limit reached'}</span>}
            </button>
          )}
          {active && active.zoom !== 100 && (
            <button className="zoom-chip" title="Reset zoom (Ctrl+0)" onClick={() => void invoke('zoom', 0)}>{active.zoom}%</button>
          )}
          {active && /^https?:/.test(active.url) && (
            <button className={`icon-btn star ${state?.bookmarked ? 'on' : ''}`} aria-label={state?.bookmarked ? 'Remove bookmark' : 'Bookmark this page'}
              title="Bookmark (Ctrl+D)" onClick={() => void invoke('bookmark:toggle')}>
              <IconStar size={15} filled={state?.bookmarked} />
            </button>
          )}
          {active && active.loading && <div className="progress" style={{ width: `${Math.round(active.progress * 100)}%` }} />}
        </div>

        {findOpen && (
          <div className="findbar" role="search">
            <input ref={findInput} aria-label="Find in page" placeholder="Find in page" value={findText}
              onChange={(e) => doFind(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') doFind(findText, !e.shiftKey, true);
                if (e.key === 'Escape') closeFind();
              }} />
            <span className="find-count num">{findResult && findText ? `${findResult.active}/${findResult.matches}` : ''}</span>
            <button className="icon-btn" aria-label="Previous match" onClick={() => doFind(findText, false, true)}><IconBack size={14} /></button>
            <button className="icon-btn" aria-label="Next match" onClick={() => doFind(findText, true, true)}><IconForward size={14} /></button>
            <button className="icon-btn" aria-label="Close find" onClick={closeFind}><IconClose size={14} /></button>
          </div>
        )}

        <div className="shortcuts">
          {/* Icon-only to keep the toolbar quiet; names via tooltip and aria-label. */}
          <button className={`icon-btn ${pageName === 'Today' ? 'on' : ''}`} aria-label="Today" title="Today: your time, limits and what’s blocked" onClick={() => void invoke('open:page', 'dashboard')}>
            <IconChart size={16} />
          </button>
          <button className={`icon-btn ${pageName === 'Blocking' ? 'on' : ''}`} aria-label="Block" title="Block sites and set time limits" onClick={() => void invoke('open:page', 'blocking')}>
            <IconBan size={16} />
          </button>
        </div>
        <button className={`focus-pill ${focus?.phase ?? 'idle'}`} onClick={() => void invoke('open:page', 'focus')}
          title={focus?.phase === 'running' ? `Focus: ${focus.profileName ?? 'session'} running` : 'Start a focus session'}>
          <IconTarget size={15} />
          {focus?.phase === 'running' && <span className="num">{formatClock(Math.max(0, liveRemaining))}</span>}
          {focus?.phase === 'paused' && <span>Paused</span>}
          {focus?.phase === 'break' && <span>Break</span>}
          {(!focus || focus.phase === 'idle') && <span>Focus</span>}
        </button>
        <button className="icon-btn" aria-label="Menu" title="Menu" onClick={() => void invoke('chrome:menu')}><IconMenu /></button>
      </div>

      {popupNotice && (
        <div className="notice" role="status">
          Pop-up blocked
          <button className="btn sm" onClick={() => { void invoke('nav:go', popupNotice); setPopupNotice(null); }}>Open here</button>
          <button className="icon-btn" aria-label="Dismiss" onClick={() => setPopupNotice(null)}><IconClose size={12} /></button>
        </div>
      )}

      {overlay && (
        <div className="overlay-backdrop" onMouseDown={() => setOverlay(null)}>
          {overlay === 'suggest' && input.trim() && (
            <div className="dropdown suggest" role="listbox" style={suggestPos()} onMouseDown={(e) => e.stopPropagation()}>
              <div role="option" aria-selected={selected === -1} className={`dd-item dd-primary ${selected === -1 ? 'sel' : ''}`}
                onMouseDown={(e) => { e.preventDefault(); go(input); }}>
                <span className="dd-icon">{looksLikeAddress(input.trim()) ? <IconForward size={14} /> : <IconSearch size={14} />}</span>
                <span className="dd-title grow">{looksLikeAddress(input.trim()) ? <>Go to <strong>{input.trim()}</strong></> : <>Search the web for <strong>{input.trim()}</strong></>}</span>
                <span className="dd-hint">Enter</span>
              </div>
              {suggestions.length > 0 && <div className="dd-section">From your history and bookmarks</div>}
              {suggestions.map((s, i) => (
                <div key={s.url} role="option" aria-selected={i === selected} className={`dd-item ${i === selected ? 'sel' : ''}`}
                  onMouseDown={(e) => { e.preventDefault(); go(s.url); }}>
                  <span className="dd-icon"><IconClock size={14} /></span>
                  <span className="dd-text"><span className="dd-title">{s.title || s.url}</span><span className="dd-url">{s.url.replace(/^https?:\/\/(www\.)?/, '')}</span></span>
                </div>
              ))}
            </div>
          )}
          {overlay === 'tabsearch' && (
            <div className="dropdown tabsearch" onMouseDown={(e) => e.stopPropagation()}>
              <input ref={tabSearchInput} className="input" placeholder="Search open tabs" value={tabQuery}
                aria-label="Search open tabs"
                onChange={(e) => setTabQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setOverlay(null);
                  if (e.key === 'Enter' && filteredTabs[0]) { void invoke('tab:activate', filteredTabs[0].id); setOverlay(null); }
                }} />
              <div className="tab-results">
                {filteredTabs.map((t) => (
                  <div key={t.id} className="dd-item" onMouseDown={() => { void invoke('tab:activate', t.id); setOverlay(null); }}>
                    <span className="dd-title">{t.title}</span>
                    <span className="dd-url">{t.url}</span>
                  </div>
                ))}
                {filteredTabs.length === 0 && <div className="dd-empty">No matching tabs</div>}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** The coloured label in front of a tab group: click to collapse/expand, double-click to rename, right-click for options. */
function GroupChip({ group, count, renaming, onRename, onRenamed }: {
  group: TabGroup; count: number; renaming: boolean; onRename: () => void; onRenamed: (title: string | null) => void;
}) {
  const [text, setText] = useState(group.title);
  useEffect(() => { if (renaming) setText(group.title); }, [renaming, group.title]);
  if (renaming) {
    return (
      <input className={`group-chip editing g-${group.color}`} autoFocus value={text} placeholder="Name this group" aria-label="Group name" maxLength={40}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.target.select()}
        onKeyDown={(e) => { if (e.key === 'Enter') onRenamed(text.trim()); if (e.key === 'Escape') onRenamed(null); }}
        onBlur={() => onRenamed(text.trim())} />
    );
  }
  return (
    <button className={`group-chip g-${group.color} ${group.collapsed ? 'collapsed' : ''}`}
      title={`${group.title || 'Unnamed group'} · ${count} tab${count === 1 ? '' : 's'} · click to ${group.collapsed ? 'expand' : 'collapse'}, right-click for options`}
      onClick={() => void invoke('group:update', { id: group.id, collapsed: !group.collapsed })}
      onDoubleClick={onRename}
      onContextMenu={(e) => { e.preventDefault(); void invoke('group:menu', group.id); }}>
      {group.title || <span className="group-dot" />}
      {group.collapsed && <span className="group-count">{count}</span>}
    </button>
  );
}

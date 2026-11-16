import { lazy, Suspense, useEffect, useState } from 'react';
import type { BlockRule, Bookmark, FocusState, GeneralSettings, UsageReport } from '../../../shared/model';
import { invoke, on } from '../../lib/api';
import { formatClock, formatDuration } from '../../lib/format';
import { IconArrowRight, IconBan, IconChart, IconSearch, IconTarget } from '../../lib/icons';
import { scheduleBlocksAt } from '../../../main/engine/schedule';
import { SiteAvatar, useLoad } from '../components';

// The setup card is only needed once, so it isn't in every new tab's bundle.
const WelcomeSetup = lazy(() => import('./Onboarding').then((m) => ({ default: m.WelcomeSetup })));

const ENGINES: Record<GeneralSettings['searchEngine'], { name: string; url: string }> = {
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
  google: { name: 'Google', url: 'https://www.google.com/search?q=' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=' },
  brave: { name: 'Brave Search', url: 'https://search.brave.com/search?q=' },
};

const open = (page: string) => void invoke('navigate:self', `focus://app/app.html#/${page}`);
const go = (url: string) => void invoke('navigate:self', url);

export function NewTabPage() {
  const [now, setNow] = useState(new Date());
  const [q, setQ] = useState('');
  const report = useLoad<UsageReport>('report:get', { preset: 'today' });
  const week = useLoad<UsageReport>('report:get', { preset: 'last7' });
  const bookmarks = useLoad<Bookmark[]>('bookmarks:list');
  const rules = useLoad<BlockRule[]>('rules:list');
  const settings = useLoad<{ general: GeneralSettings }>('settings:get');
  const [focus, setFocus] = useState<FocusState | null>(null);
  const [focusAt, setFocusAt] = useState(Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    void invoke<FocusState>('focus:state').then((s) => { setFocus(s); setFocusAt(Date.now()); }).catch(() => {});
    const off = on<FocusState>('focus', (s) => { setFocus(s); setFocusAt(Date.now()); });
    // Setup finished or dismissed in another tab: hide the card here too.
    const onVisible = () => { if (document.visibilityState === 'visible') void settings.reload(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(t); off(); document.removeEventListener('visibilitychange', onVisible); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Startup metric: the page has rendered real data.
  useEffect(() => {
    if (settings.data && report.data && week.data && bookmarks.data) requestAnimationFrame(() => void invoke('perf:mark', 'newtab-ready').catch(() => {}));
  }, [settings.data, report.data, week.data, bookmarks.data]);

  const hour = now.getHours();
  const greeting = hour < 5 ? 'Good night' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const engine = ENGINES[settings.data?.general.searchEngine ?? 'duckduckgo'];
  const r = report.data;
  const blockedNow = (rules.data ?? []).filter((x) => x.enabled && scheduleBlocksAt(x.schedule, now)).length;
  const showSetup = settings.data && !settings.data.general.onboarded;

  const bms = (bookmarks.data ?? []).filter((b) => b.url && b.parentId === null).slice(0, 8);
  const links = bms.length
    ? bms.map((b) => ({ key: `b${b.id}`, host: new URL(b.url!).hostname.replace(/^www\./, ''), label: b.title || new URL(b.url!).hostname, url: b.url! }))
    : (week.data?.sites ?? []).slice(0, 8).map((s) => ({ key: s.host, host: s.host, label: s.host, url: `https://${s.host}` }));

  const focusLeft = focus && (focus.phase === 'running' || focus.phase === 'paused')
    ? focus.plannedMs - focus.elapsedMs - (focus.phase === 'running' ? now.getTime() - focusAt : 0) : 0;

  return (
    <div className="newtab">
      <div className="newtab-head">
        <h1>{greeting}</h1>
        <div className="muted">{now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })} · {now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</div>
      </div>

      <form className="newtab-search" role="search" onSubmit={(e) => {
        e.preventDefault();
        const text = q.trim();
        if (!text) return;
        const looksLikeUrl = /^https?:\/\//i.test(text) || /^[^\s]+\.[a-z]{2,}(\/.*)?$/i.test(text);
        go(looksLikeUrl ? (/^https?:/i.test(text) ? text : `https://${text}`) : engine.url + encodeURIComponent(text));
      }}>
        <IconSearch size={18} />
        <input autoFocus placeholder={`Search ${engine.name} or type a web address`} aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        {q.trim() && <button type="submit" className="btn primary sm">Go<IconArrowRight size={13} /></button>}
      </form>

      {showSetup && (
        <Suspense fallback={null}>
          <div className="newtab-block"><WelcomeSetup onDone={() => { void settings.reload(); void rules.reload(); }} /></div>
        </Suspense>
      )}

      {links.length > 0 && (
        <div className="newtab-block">
          <div className="newtab-label">{bms.length ? 'Bookmarks' : 'Your most visited'}</div>
          <div className="quick-links">
            {links.map((l) => (
              <button key={l.key} className="quick-link" onClick={() => go(l.url)} title={l.url}>
                <SiteAvatar host={l.host} size={40} />
                <span>{l.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="newtab-block">
        <div className="newtab-label">Your day</div>
        <div className="day-strip">
          <button className="day-card" onClick={() => open('dashboard')} title="Open Today">
            <span className="day-icon"><IconChart size={16} /></span>
            <span><small>Browsing today</small><strong className="num">{r ? formatDuration(r.totalMs) : '—'}</strong></span>
            <span className="faint day-sub">{r && r.totalMs ? `${Math.round((r.productiveMs / r.totalMs) * 100)}% productive` : 'Nothing yet'}</span>
          </button>
          <button className="day-card" onClick={() => open('blocking')} title="Open Blocking">
            <span className="day-icon"><IconBan size={16} /></span>
            <span><small>Blocked right now</small><strong className="num">{rules.data ? blockedNow : '—'}</strong></span>
            <span className="faint day-sub">{rules.data?.length ? `${rules.data.filter((x) => x.enabled).length} active rules` : 'Set up blocking'}</span>
          </button>
          {focus && focus.phase !== 'idle' ? (
            <button className="day-card focus-on" onClick={() => open('focus')}>
              <span className="day-icon"><IconTarget size={16} /></span>
              <span><small>{focus.phase === 'break' ? 'On a break' : focus.phase === 'paused' ? 'Focus paused' : 'Focusing'}</small><strong className="num">{focus.phase === 'break' ? 'Break' : formatClock(Math.max(0, focusLeft))}</strong></span>
              <span className="day-sub">{focus.profileName ?? 'Timer'}</span>
            </button>
          ) : (
            <button className="day-card primary" onClick={() => open('focus')}>
              <span className="day-icon"><IconTarget size={16} /></span>
              <span><small>Focus today: {r ? formatDuration(r.focus.focusedMs) : '—'}</small><strong>Start a focus session</strong></span>
              <IconArrowRight size={16} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

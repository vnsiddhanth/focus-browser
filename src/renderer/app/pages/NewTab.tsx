import { useEffect, useState } from 'react';
import type { Bookmark, GeneralSettings, UsageReport } from '../../../shared/model';
import { invoke } from '../../lib/api';
import { formatDuration } from '../../lib/format';
import { SiteAvatar, useLoad } from '../components';
import { navigate } from '../router';

export function NewTabPage() {
  const [now, setNow] = useState(new Date());
  const [q, setQ] = useState('');
  const report = useLoad<UsageReport>('report:get', { preset: 'today' });
  const week = useLoad<UsageReport>('report:get', { preset: 'last7' });
  const bookmarks = useLoad<Bookmark[]>('bookmarks:list');
  const settings = useLoad<{ general: GeneralSettings }>('settings:get');

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 10_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (settings.data && !settings.data.general.onboarded) navigate('onboarding');
  }, [settings.data]);

  // Startup metric: the page has rendered real data (or is moving to onboarding).
  useEffect(() => {
    const ready = settings.data && (!settings.data.general.onboarded || (report.data && week.data && bookmarks.data));
    if (ready) requestAnimationFrame(() => void invoke('perf:mark', 'newtab-ready').catch(() => {}));
  }, [settings.data, report.data, week.data, bookmarks.data]);

  const hour = now.getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const top = (week.data?.sites ?? []).slice(0, 8);
  const bms = (bookmarks.data ?? []).filter((b) => b.url && b.parentId === null).slice(0, 8);
  const r = report.data;

  const go = (url: string) => void invoke('navigate:self', url);

  return (
    <div className="newtab">
      <div className="newtab-clock">{now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</div>
      <div className="muted">{greeting}</div>
      <form style={{ width: '100%', display: 'flex', justifyContent: 'center' }} onSubmit={(e) => {
        e.preventDefault();
        const text = q.trim();
        if (!text) return;
        const engines: Record<string, string> = {
          duckduckgo: 'https://duckduckgo.com/?q=', google: 'https://www.google.com/search?q=',
          bing: 'https://www.bing.com/search?q=', brave: 'https://search.brave.com/search?q=',
        };
        const looksLikeUrl = /^https?:\/\//i.test(text) || (/^[^\s]+\.[a-z]{2,}(\/.*)?$/i.test(text));
        go(looksLikeUrl ? (/^https?:/i.test(text) ? text : `https://${text}`) : engines[settings.data?.general.searchEngine ?? 'duckduckgo'] + encodeURIComponent(text));
      }}>
        <input className="input newtab-search" autoFocus placeholder="Search the web or type an address" aria-label="Search" value={q} onChange={(e) => setQ(e.target.value)} />
      </form>

      {(bms.length > 0 || top.length > 0) && (
        <div className="quick-links">
          {(bms.length ? bms.map((b) => ({ key: `b${b.id}`, host: new URL(b.url!).hostname.replace(/^www\./, ''), label: b.title, url: b.url! }))
            : top.map((s) => ({ key: s.host, host: s.host, label: s.host, url: `https://${s.host}` }))).map((l) => (
            <button key={l.key} className="quick-link" onClick={() => go(l.url)} title={l.url}>
              <SiteAvatar host={l.host} size={40} />
              <span>{l.label}</span>
            </button>
          ))}
        </div>
      )}

      <div className="card newtab-summary">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div>
            <div className="faint" style={{ fontSize: 12.5 }}>Today</div>
            <div style={{ fontSize: 20, fontWeight: 650 }} className="num">{r ? formatDuration(r.totalMs) : '—'}</div>
          </div>
          <div>
            <div className="faint" style={{ fontSize: 12.5 }}>Productive</div>
            <div style={{ fontSize: 20, fontWeight: 650 }} className="num">{r ? formatDuration(r.productiveMs) : '—'}</div>
          </div>
          <div>
            <div className="faint" style={{ fontSize: 12.5 }}>Focus</div>
            <div style={{ fontSize: 20, fontWeight: 650 }} className="num">{r ? formatDuration(r.focus.focusedMs) : '—'}</div>
          </div>
          <div className="row">
            <button className="btn" onClick={() => go('focus://app/app.html#/dashboard')}>Dashboard</button>
            <button className="btn primary" onClick={() => go('focus://app/app.html#/focus')}>Focus</button>
          </div>
        </div>
      </div>
    </div>
  );
}

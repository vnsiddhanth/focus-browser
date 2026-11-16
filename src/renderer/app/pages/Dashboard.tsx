import { useState } from 'react';
import type { BlockRule, UsageLimit, UsageReport } from '../../../shared/model';
import { CATEGORY_LABELS } from '../../../shared/model';
import { formatDay, formatDuration, percentChange, todayLocal } from '../../lib/format';
import { IconArrowRight, IconBan, IconCheck, IconClock, IconShield, IconTarget } from '../../lib/icons';
import { scheduleStatus, statusText } from '../../lib/scheduleText';
import { CategoryDonut, HourlyChart, SiteTable } from '../charts';
import { ErrorBanner, Kpi, PageHead, SiteAvatar, useInterval, useLoad } from '../components';
import { navigate } from '../router';

interface SessionRow { completed: number }

const CHECKLIST_KEY = 'focus.dashboard.checklistHidden';
function readHidden(): boolean {
  try { return localStorage.getItem(CHECKLIST_KEY) === '1'; } catch { return false; }
}

/** A plain-language read of the day, so the numbers don't need decoding. */
function headline(r: UsageReport): string {
  if (r.totalMs < 60_000) return 'Nothing much tracked yet today. Browse as usual and your time per site will show up here.';
  const pct = Math.round((r.productiveMs / r.totalMs) * 100);
  const top = r.sites[0];
  const parts = [`You’ve spent ${formatDuration(r.totalMs)} browsing today`];
  if (pct >= 1) parts.push(`${pct}% of it productive`);
  return `${parts.join(', ')}.${top ? ` Most of it on ${top.host}.` : ''}`;
}

function SplitBar({ r }: { r: UsageReport }) {
  const total = Math.max(1, r.totalMs);
  const neutral = Math.max(0, r.totalMs - r.productiveMs - r.distractingMs);
  const segs = [
    { k: 'good', label: 'Productive', ms: r.productiveMs },
    { k: 'neutral', label: 'Neutral', ms: neutral },
    { k: 'bad', label: 'Distracting', ms: r.distractingMs },
  ];
  return (
    <div>
      <div className="split-bar" role="img" aria-label="Productive, neutral and distracting time today">
        {r.totalMs > 0 && segs.map((s) => s.ms > 0 && <span key={s.k} className={s.k} style={{ width: `${(s.ms / total) * 100}%` }} />)}
      </div>
      <div className="split-legend">
        {segs.map((s) => (
          <span key={s.k}><i className={s.k} />{s.label} <strong className="num">{formatDuration(s.ms)}</strong></span>
        ))}
      </div>
    </div>
  );
}

function Checklist({ hasRule, hasLimit, hasFocus, onHide }: { hasRule: boolean; hasLimit: boolean; hasFocus: boolean; onHide: () => void }) {
  const items = [
    { done: hasRule, title: 'Block a distracting site', detail: 'Choose a site and when it should be off-limits.', go: 'blocking?tab=sites', cta: 'Block a site' },
    { done: hasLimit, title: 'Set a daily time limit', detail: 'e.g. 30 minutes of social media a day.', go: 'blocking?tab=limits', cta: 'Add a limit' },
    { done: hasFocus, title: 'Finish a focus session', detail: '25 minutes with distractions blocked.', go: 'focus', cta: 'Start focus' },
  ];
  const done = items.filter((i) => i.done).length;
  return (
    <section className="card checklist">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h2 className="section" style={{ margin: 0 }}>Get set up</h2>
          <span className="faint" style={{ fontSize: 12.5 }}>{done} of {items.length} done</span>
        </div>
        <button className="btn ghost sm" onClick={onHide}>Hide</button>
      </div>
      <div className="checklist-items">
        {items.map((i) => (
          <div key={i.title} className={`check-item ${i.done ? 'done' : ''}`}>
            <span className="check-dot">{i.done && <IconCheck size={13} />}</span>
            <div className="grow">
              <strong>{i.title}</strong>
              <div className="faint" style={{ fontSize: 12.5 }}>{i.detail}</div>
            </div>
            {!i.done && <button className="btn sm" onClick={() => navigate(i.go)}>{i.cta}<IconArrowRight size={13} /></button>}
          </div>
        ))}
      </div>
    </section>
  );
}

export function DashboardPage() {
  const report = useLoad<UsageReport>('report:get', { preset: 'today' });
  const limits = useLoad<UsageLimit[]>('limits:list');
  const status = useLoad<{ id: number; usedMs: number }[]>('usage:limitsStatus');
  const rules = useLoad<BlockRule[]>('rules:list');
  const sessions = useLoad<SessionRow[]>('focus:history');
  const [hidden, setHidden] = useState(readHidden);
  useInterval(() => { void report.reload(); void status.reload(); }, 15_000);

  const r = report.data;
  const change = r?.previous ? percentChange(r.totalMs, r.previous.totalMs) : null;
  const activeRules = (rules.data ?? []).filter((x) => x.enabled);
  const blockedNow = activeRules.map((x) => ({ rule: x, s: scheduleStatus(x.schedule) })).filter((x) => x.s.blocked);
  const enabledLimits = (limits.data ?? []).filter((l) => l.enabled);
  const setupLoaded = rules.data && limits.data && sessions.data;
  const hasRule = (rules.data?.length ?? 0) > 0;
  const hasLimit = (limits.data?.length ?? 0) > 0;
  const hasFocus = (sessions.data ?? []).some((x) => x.completed);
  const showChecklist = setupLoaded && !hidden && !(hasRule && hasLimit && hasFocus);

  return (
    <>
      <PageHead title="Today" subtitle={formatDay(r?.from ?? todayLocal(), 'long')} />
      <ErrorBanner error={report.error} />
      {r && (
        <div className="stack" style={{ gap: 16 }}>
          <section className="card hero">
            <div className="hero-main">
              <div className="hero-total num">{formatDuration(r.totalMs)}</div>
              <div className="hero-sub">
                active browsing
                {change !== null && <span className={`delta ${change > 0 ? 'up' : 'down'}`}> · {change > 0 ? '+' : ''}{change}% vs yesterday</span>}
              </div>
              <p className="hero-text">{headline(r)}</p>
              <SplitBar r={r} />
            </div>
            <div className="hero-actions">
              <span className="faint" style={{ fontSize: 12.5 }}>Quick actions</span>
              <button className="action primary" onClick={() => navigate('focus')}>
                <IconTarget size={18} /><span><strong>Start a focus session</strong><small>Block distractions for 25 min</small></span>
              </button>
              <button className="action" onClick={() => navigate('blocking?tab=sites')}>
                <IconBan size={18} /><span><strong>Block a website</strong><small>Always, or on a schedule</small></span>
              </button>
              <button className="action" onClick={() => navigate('blocking?tab=limits')}>
                <IconClock size={18} /><span><strong>Set a time limit</strong><small>Cap a site or category per day</small></span>
              </button>
            </div>
          </section>

          {showChecklist && (
            <Checklist hasRule={hasRule} hasLimit={hasLimit} hasFocus={hasFocus}
              onHide={() => { setHidden(true); try { localStorage.setItem(CHECKLIST_KEY, '1'); } catch { /* storage unavailable */ } }} />
          )}

          <div className="grid kpis">
            <Kpi icon={<IconTarget size={14} />} label="Focus time" value={formatDuration(r.focus.focusedMs)}
              sub={r.focus.sessions ? `${r.focus.completed} of ${r.focus.sessions} sessions finished` : 'No sessions yet'} />
            <Kpi label="Sites visited" value={r.sites.length} sub={`${r.visits} visits`} />
            <Kpi icon={<IconBan size={14} />} label="Blocked attempts" value={r.blockedAttempts} sub={r.limitViolations ? `${r.limitViolations} limits reached` : 'No limits reached'} />
            <Kpi icon={<IconShield size={14} />} label="Content blocked" value={r.safetyBlocks} sub="Adult & restricted sites" />
          </div>

          <div className="grid two">
            <section className="card">
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
                <h2 className="section" style={{ margin: 0 }}>Blocked right now</h2>
                <button className="btn sm" onClick={() => navigate('blocking')}>Manage</button>
              </div>
              {blockedNow.length ? (
                <div className="stack" style={{ gap: 8 }}>
                  {blockedNow.slice(0, 6).map(({ rule, s }) => (
                    <div key={rule.id} className="row" style={{ justifyContent: 'space-between' }}>
                      <span className="row" style={{ gap: 10, minWidth: 0 }}>
                        {rule.target.type === 'domain' ? <SiteAvatar host={rule.target.value} /> : <span className="cat-icon" style={{ width: 26, height: 26 }}><IconBan size={13} /></span>}
                        <span className="site-name">{rule.target.type === 'domain' ? rule.target.value : CATEGORY_LABELS[rule.target.value]}</span>
                      </span>
                      <span className="faint" style={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>{statusText(s).replace('Blocked ', '')}</span>
                    </div>
                  ))}
                  {blockedNow.length > 6 && <span className="faint" style={{ fontSize: 12.5 }}>and {blockedNow.length - 6} more</span>}
                </div>
              ) : (
                <div className="empty" style={{ padding: '18px 8px' }}>
                  <strong>{activeRules.length ? 'Nothing is blocked at the moment' : 'You haven’t blocked anything yet'}</strong>
                  {activeRules.length ? `${activeRules.length} schedule${activeRules.length === 1 ? '' : 's'} active; none apply right now.` : 'Blocks you set up show here while they’re in effect.'}
                </div>
              )}
            </section>
            <section className="card">
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
                <h2 className="section" style={{ margin: 0 }}>Time limits</h2>
                <button className="btn sm" onClick={() => navigate('blocking?tab=limits')}>Manage</button>
              </div>
              {enabledLimits.length ? (
                <div className="stack" style={{ gap: 10 }}>
                  {enabledLimits.map((l) => {
                    const used = status.data?.find((s) => s.id === l.id)?.usedMs ?? 0;
                    const max = l.limitMinutes * 60_000;
                    const pct = Math.min(100, (used / max) * 100);
                    const name = l.target.type === 'total' ? 'All browsing' : l.target.type === 'category' ? CATEGORY_LABELS[l.target.value] : l.target.value;
                    return (
                      <div key={l.id}>
                        <div className="row" style={{ justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
                          <span>{name} <span className="faint">· {l.period === 'day' ? 'daily' : 'weekly'}</span></span>
                          <span className={`num ${pct >= 100 ? 'bad-text' : 'muted'}`}>{pct >= 100 ? 'Limit reached' : `${formatDuration(max - used)} left`}</span>
                        </div>
                        <div className="bar-track"><div className={`bar-fill ${pct >= 100 ? 'bad' : pct >= 80 ? 'warn' : ''}`} style={{ width: `${pct}%` }} /></div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="empty" style={{ padding: '18px 8px' }}>
                  <strong>No limits set</strong>
                  Cap how long you spend on a site or category each day.
                </div>
              )}
            </section>
          </div>

          <div className="grid two">
            <section className="card">
              <h2 className="section">When you browsed</h2>
              <HourlyChart hourly={r.hourly} />
            </section>
            <section className="card">
              <h2 className="section">Where your time went</h2>
              <CategoryDonut categories={r.categories} total={r.totalMs} />
            </section>
          </div>

          <section className="card">
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
              <h2 className="section" style={{ margin: 0 }}>Most visited today</h2>
              <button className="btn sm" onClick={() => navigate('screentime')}>Full report<IconArrowRight size={13} /></button>
            </div>
            <SiteTable sites={r.sites} total={r.totalMs} limit={8} detailed={false} />
          </section>
        </div>
      )}
      {!r && !report.error && <div className="faint">Loading…</div>}
      <p className="faint" style={{ fontSize: 12, marginTop: 20 }}>
        Only the tab you’re looking at counts; idle time and background tabs are left out. <button className="btn ghost sm" onClick={() => navigate('settings')}>Tracking settings</button>
      </p>
    </>
  );
}

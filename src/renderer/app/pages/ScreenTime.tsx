import { useState } from 'react';
import type { UsageReport } from '../../../shared/model';
import { CATEGORY_PRODUCTIVITY } from '../../../shared/model';
import { formatDay, formatDuration, percentChange, todayLocal } from '../../lib/format';
import { CategoryDonut, DailyChart, HourlyChart, SiteTable } from '../charts';
import { Empty, ErrorBanner, Kpi, PageHead, Site, useLoad } from '../components';

const PRESETS = [
  ['today', 'Today'], ['yesterday', 'Yesterday'], ['thisWeek', 'This week'], ['lastWeek', 'Last week'],
  ['last7', 'Last 7 days'], ['thisMonth', 'This month'], ['lastMonth', 'Last month'], ['last30', 'Last 30 days'], ['custom', 'Custom'],
] as const;

function Delta({ cur, prev, goodWhenUp = false }: { cur: number; prev: number; goodWhenUp?: boolean }) {
  const pc = percentChange(cur, prev);
  if (pc === null) return <span className="faint">No earlier data</span>;
  const up = pc > 0;
  const cls = goodWhenUp ? (up ? 'good-up' : 'bad-down') : (up ? 'up' : 'down');
  return <span className={`delta ${cls}`}>{up ? '+' : ''}{pc}% vs previous period</span>;
}

export function ScreenTimePage() {
  const today = todayLocal();
  const [preset, setPreset] = useState<(typeof PRESETS)[number][0]>('last7');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const payload = preset === 'custom' ? { from, to } : { preset };
  const { data: r, error } = useLoad<UsageReport>('report:get', payload);

  const days = r?.daily.length ?? 1;
  const activeDays = r?.daily.filter((d) => d.activeMs > 0).length ?? 0;
  const peakHour = r ? r.hourly.indexOf(Math.max(...r.hourly)) : -1;
  const distracting = r?.sites.filter((s) => CATEGORY_PRODUCTIVITY[s.category] < 0).slice(0, 5) ?? [];
  const productive = r?.sites.filter((s) => CATEGORY_PRODUCTIVITY[s.category] > 0).slice(0, 5) ?? [];

  return (
    <>
      <PageHead title="Screen time" subtitle={r ? (r.from === r.to ? formatDay(r.from, 'long') : `${formatDay(r.from)} – ${formatDay(r.to)}`) : ' '} />
      <div className="row wrap" style={{ marginBottom: 18 }}>
        <div className="segmented" role="tablist" aria-label="Date range">
          {PRESETS.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={preset === k} className={preset === k ? 'on' : ''} onClick={() => setPreset(k)}>{label}</button>
          ))}
        </div>
        {preset === 'custom' && (
          <div className="row">
            <input className="input" type="date" aria-label="From" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
            <span className="faint">to</span>
            <input className="input" type="date" aria-label="To" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} />
          </div>
        )}
      </div>
      <ErrorBanner error={error} />
      {r && (
        <div className="stack" style={{ gap: 16 }}>
          <div className="grid kpis">
            <Kpi label="Total active time" value={formatDuration(r.totalMs)} sub={r.previous && <Delta cur={r.totalMs} prev={r.previous.totalMs} />} />
            <Kpi label="Daily average" value={formatDuration(r.totalMs / Math.max(1, days))} sub={`${activeDays} of ${days} days with browsing`} />
            <Kpi label="Productive" value={formatDuration(r.productiveMs)} sub={r.previous && <Delta cur={r.productiveMs} prev={r.previous.productiveMs} goodWhenUp />} />
            <Kpi label="Distracting" value={formatDuration(r.distractingMs)} sub={r.previous && <Delta cur={r.distractingMs} prev={r.previous.distractingMs} />} />
            <Kpi label="Focus sessions" value={`${r.focus.completed}/${r.focus.sessions}`} sub={`${formatDuration(r.focus.focusedMs)} focused · ${r.focus.interruptions} interruptions`} />
            <Kpi label="Blocked attempts" value={r.blockedAttempts} sub={`${r.limitViolations} limit violations · ${r.safetyBlocks} safety`} />
          </div>

          {days > 1 && (
            <section className="card">
              <h2 className="section">Daily usage</h2>
              <DailyChart daily={r.daily} />
              <div className="row faint" style={{ fontSize: 12, gap: 14, marginTop: 6 }}>
                <span className="row" style={{ gap: 5 }}><span className="legend-dot" style={{ background: 'var(--chart-2)' }} />Productive</span>
                <span className="row" style={{ gap: 5 }}><span className="legend-dot" style={{ background: 'var(--chart-8)' }} />Neutral</span>
                <span className="row" style={{ gap: 5 }}><span className="legend-dot" style={{ background: 'var(--chart-3)' }} />Distracting</span>
              </div>
            </section>
          )}

          <div className="grid two">
            <section className="card">
              <h2 className="section">Time by category</h2>
              <CategoryDonut categories={r.categories} total={r.totalMs} />
            </section>
            <section className="card">
              <h2 className="section">When you browse{peakHour >= 0 && r.totalMs > 0 && <span className="faint" style={{ fontWeight: 400 }}> · peak {peakHour % 12 === 0 ? 12 : peakHour % 12} {peakHour < 12 ? 'AM' : 'PM'}</span>}</h2>
              <HourlyChart hourly={r.hourly} />
            </section>
          </div>

          <div className="grid two">
            <section className="card">
              <h2 className="section">Most distracting</h2>
              {distracting.length ? distracting.map((s) => (
                <div key={s.host} className="row" style={{ justifyContent: 'space-between', padding: '6px 0' }}>
                  <Site host={s.host} /><span className="num muted">{formatDuration(s.activeMs)}</span>
                </div>
              )) : <Empty title="Nothing distracting recorded" />}
            </section>
            <section className="card">
              <h2 className="section">Most productive</h2>
              {productive.length ? productive.map((s) => (
                <div key={s.host} className="row" style={{ justifyContent: 'space-between', padding: '6px 0' }}>
                  <Site host={s.host} /><span className="num muted">{formatDuration(s.activeMs)}</span>
                </div>
              )) : <Empty title="No productive sites recorded" />}
            </section>
          </div>

          <section className="card">
            <h2 className="section">All websites</h2>
            <SiteTable sites={r.sites} total={r.totalMs} limit={200} />
          </section>
        </div>
      )}
    </>
  );
}

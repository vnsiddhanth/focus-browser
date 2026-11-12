import type { UsageLimit, UsageReport } from '../../../shared/model';
import { CATEGORY_LABELS } from '../../../shared/model';
import { formatDay, formatDuration, percentChange, todayLocal } from '../../lib/format';
import { IconBan, IconClock, IconShield, IconTarget } from '../../lib/icons';
import { CategoryDonut, HourlyChart, SiteTable } from '../charts';
import { Empty, ErrorBanner, Kpi, PageHead, useInterval, useLoad } from '../components';
import { navigate } from '../router';

export function DashboardPage() {
  const report = useLoad<UsageReport>('report:get', { preset: 'today' });
  const limits = useLoad<UsageLimit[]>('limits:list');
  const status = useLoad<{ id: number; usedMs: number }[]>('usage:limitsStatus');
  useInterval(() => { void report.reload(); void status.reload(); }, 15_000);

  const r = report.data;
  const change = r?.previous ? percentChange(r.totalMs, r.previous.totalMs) : null;

  return (
    <>
      <PageHead
        title="Today"
        subtitle={formatDay(r?.from ?? todayLocal(), 'long')}
        actions={<button className="btn primary" onClick={() => navigate('focus')}><IconTarget size={15} />Start focus</button>}
      />
      <ErrorBanner error={report.error} />
      {r && (
        <div className="stack" style={{ gap: 16 }}>
          <div className="grid kpis">
            <Kpi icon={<IconClock size={14} />} label="Active browsing" value={formatDuration(r.totalMs)}
              sub={change === null ? 'No data yesterday' : <span className={`delta ${change > 0 ? 'up' : 'down'}`}>{change > 0 ? '+' : ''}{change}% vs yesterday</span>} />
            <Kpi label="Productive" value={formatDuration(r.productiveMs)} sub={r.totalMs ? `${Math.round((r.productiveMs / r.totalMs) * 100)}% of today` : '—'} />
            <Kpi label="Distracting" value={formatDuration(r.distractingMs)} sub={r.totalMs ? `${Math.round((r.distractingMs / r.totalMs) * 100)}% of today` : '—'} />
            <Kpi icon={<IconTarget size={14} />} label="Focus time" value={formatDuration(r.focus.focusedMs)} sub={`${r.focus.completed} of ${r.focus.sessions} sessions completed`} />
            <Kpi label="Website visits" value={r.visits} sub={`${r.sites.length} websites`} />
            <Kpi icon={<IconBan size={14} />} label="Blocked attempts" value={r.blockedAttempts} sub={r.limitViolations ? `${r.limitViolations} limits reached` : 'No limits reached'} />
            <Kpi icon={<IconShield size={14} />} label="Content-safety blocks" value={r.safetyBlocks} sub="Adult & restricted content" />
          </div>

          <div className="grid two">
            <section className="card">
              <h2 className="section">Activity by hour</h2>
              <HourlyChart hourly={r.hourly} />
            </section>
            <section className="card">
              <h2 className="section">Categories</h2>
              <CategoryDonut categories={r.categories} total={r.totalMs} />
            </section>
          </div>

          <section className="card">
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
              <h2 className="section" style={{ margin: 0 }}>Limits</h2>
              <button className="btn sm" onClick={() => navigate('blocking?tab=limits')}>Manage</button>
            </div>
            {limits.data?.filter((l) => l.enabled).length ? (
              <div className="stack" style={{ gap: 10 }}>
                {limits.data.filter((l) => l.enabled).map((l) => {
                  const used = status.data?.find((s) => s.id === l.id)?.usedMs ?? 0;
                  const pct = Math.min(100, (used / (l.limitMinutes * 60_000)) * 100);
                  const name = l.target.type === 'total' ? 'Total browsing' : l.target.type === 'category' ? CATEGORY_LABELS[l.target.value] : l.target.value;
                  return (
                    <div key={l.id}>
                      <div className="row" style={{ justifyContent: 'space-between', fontSize: 13, marginBottom: 4 }}>
                        <span>{name} <span className="faint">· {l.period === 'day' ? 'daily' : 'weekly'}</span></span>
                        <span className="num muted">{formatDuration(used)} / {formatDuration(l.limitMinutes * 60_000)}</span>
                      </div>
                      <div className="bar-track"><div className={`bar-fill ${pct >= 100 ? 'bad' : pct >= 80 ? 'warn' : ''}`} style={{ width: `${pct}%` }} /></div>
                    </div>
                  );
                })}
              </div>
            ) : <Empty title="No limits set"><button className="btn sm" style={{ marginTop: 8 }} onClick={() => navigate('blocking?tab=limits')}>Add a limit</button></Empty>}
          </section>

          <section className="card">
            <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
              <h2 className="section" style={{ margin: 0 }}>Most visited today</h2>
              <button className="btn sm" onClick={() => navigate('screentime')}>Full report</button>
            </div>
            <SiteTable sites={r.sites} total={r.totalMs} limit={10} detailed={false} />
          </section>
        </div>
      )}
      {!r && !report.error && <div className="faint">Loading…</div>}
      <p className="faint" style={{ fontSize: 12, marginTop: 20 }}>
        Counts the active tab of the focused window only; idle time and background tabs are excluded. <button className="btn ghost sm" onClick={() => navigate('settings')}>Tracking settings</button>
      </p>
    </>
  );
}

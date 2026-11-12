import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { CATEGORY_LABELS, type CategoryKey, type SiteUsage, type UsageReport } from '../../shared/model';
import { formatDay, formatDuration, formatTime } from '../lib/format';
import { CategoryTag, CHART_COLORS, Empty, Site } from './components';

const tooltipStyle = {
  background: 'var(--surface)', border: '1px solid var(--border-strong)', borderRadius: 8, fontSize: 12, color: 'var(--text)',
};
const axis = { fontSize: 11, fill: 'var(--text-3)' };
const minutes = (ms: number) => Math.round(ms / 60_000);

export function HourlyChart({ hourly }: { hourly: number[] }) {
  const data = hourly.map((ms, h) => ({ h, label: h % 3 === 0 ? `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? 'a' : 'p'}` : '', min: minutes(ms) }));
  if (hourly.every((x) => x === 0)) return <Empty title="No activity yet" />;
  return (
    <ResponsiveContainer width="100%" height={180}>
      <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -18 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey="label" tick={axis} tickLine={false} axisLine={false} interval={0} />
        <YAxis tick={axis} tickLine={false} axisLine={false} allowDecimals={false} unit="m" />
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--surface-2)' }}
          labelFormatter={(_l, p) => { const h = (p?.[0]?.payload as { h: number } | undefined)?.h ?? 0; return `${h % 12 === 0 ? 12 : h % 12}:00 ${h < 12 ? 'AM' : 'PM'}`; }}
          formatter={(v) => [`${v} min`, 'Active']} />
        <Bar dataKey="min" fill="var(--chart-1)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function DailyChart({ daily }: { daily: UsageReport['daily'] }) {
  const data = daily.map((d) => ({
    day: d.day,
    label: daily.length > 14 ? d.day.slice(8) : formatDay(d.day).split(',')[0],
    productive: minutes(d.productiveMs),
    distracting: minutes(d.distractingMs),
    other: minutes(d.activeMs - d.productiveMs - d.distractingMs),
  }));
  if (daily.every((d) => d.activeMs === 0)) return <Empty title="No browsing recorded in this period" />;
  return (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -12 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey="label" tick={axis} tickLine={false} axisLine={false} />
        <YAxis tick={axis} tickLine={false} axisLine={false} allowDecimals={false} unit="m" />
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: 'var(--surface-2)' }}
          labelFormatter={(_l, p) => formatDay((p?.[0]?.payload as { day: string } | undefined)?.day ?? '', 'long')}
          formatter={(v, name) => [`${v} min`, String(name)[0]!.toUpperCase() + String(name).slice(1)]} />
        <Bar dataKey="productive" stackId="a" fill="var(--chart-2)" isAnimationActive={false} />
        <Bar dataKey="other" stackId="a" fill="var(--chart-8)" isAnimationActive={false} />
        <Bar dataKey="distracting" stackId="a" fill="var(--chart-3)" radius={[3, 3, 0, 0]} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function CategoryDonut({ categories, total }: { categories: { category: CategoryKey; activeMs: number }[]; total: number }) {
  if (!categories.length || total === 0) return <Empty title="No categories yet" />;
  const top = categories.slice(0, 7);
  const rest = categories.slice(7).reduce((n, c) => n + c.activeMs, 0);
  const data = [...top.map((c) => ({ name: CATEGORY_LABELS[c.category], value: c.activeMs })), ...(rest ? [{ name: 'More', value: rest }] : [])];
  return (
    <div className="row" style={{ alignItems: 'center', gap: 18 }}>
      <div style={{ width: 160, height: 160, flex: 'none' }}>
        <ResponsiveContainer>
          <PieChart>
            <Pie data={data} dataKey="value" innerRadius={50} outerRadius={76} paddingAngle={1.5} stroke="none" isAnimationActive={false}>
              {data.map((_d, i) => <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />)}
            </Pie>
            <Tooltip contentStyle={tooltipStyle} formatter={(v) => formatDuration(Number(v))} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className="legend grow">
        {data.map((d, i) => (
          <div key={d.name} className="legend-row">
            <span className="legend-dot" style={{ background: CHART_COLORS[i % CHART_COLORS.length] }} />
            <span className="grow">{d.name}</span>
            <span className="num muted">{formatDuration(d.value)}</span>
            <span className="num faint" style={{ width: 38, textAlign: 'right' }}>{Math.round((d.value / total) * 100)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SiteTable({ sites, total, limit = 50, detailed = true }: { sites: SiteUsage[]; total: number; limit?: number; detailed?: boolean }) {
  if (!sites.length) return <Empty title="No websites yet">Time on websites appears here as you browse.</Empty>;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="table">
        <thead>
          <tr>
            <th>Website</th><th>Category</th><th>Time</th><th style={{ width: 120 }}>Share</th>
            {detailed && <><th>Visits</th><th>Avg. session</th><th>First visit</th><th>Last visit</th></>}
          </tr>
        </thead>
        <tbody>
          {sites.slice(0, limit).map((s) => {
            const pct = total ? (s.activeMs / total) * 100 : 0;
            return (
              <tr key={s.host}>
                <td><Site host={s.host} /></td>
                <td><CategoryTag category={s.category} /></td>
                <td className="num">{formatDuration(s.activeMs)}</td>
                <td>
                  <div className="row" style={{ gap: 8 }}>
                    <div className="bar-track grow"><div className="bar-fill" style={{ width: `${pct}%` }} /></div>
                    <span className="num faint" style={{ width: 34, fontSize: 12 }}>{Math.round(pct)}%</span>
                  </div>
                </td>
                {detailed && (
                  <>
                    <td className="num">{s.visits}</td>
                    <td className="num">{formatDuration(s.visits ? s.activeMs / s.visits : s.activeMs, { seconds: true })}</td>
                    <td className="num faint">{new Date(s.firstSeen).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} {formatTime(s.firstSeen)}</td>
                    <td className="num faint">{new Date(s.lastSeen).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} {formatTime(s.lastSeen)}</td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

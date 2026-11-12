import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { CATEGORY_LABELS, type CategoryKey } from '../../shared/model';
import { errorMessage, invoke } from '../lib/api';

export function PageHead({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="row wrap">{actions}</div>}
    </header>
  );
}

export function Kpi({ label, value, sub, icon }: { label: string; value: ReactNode; sub?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="card kpi">
      <div className="kpi-label">{icon}{label}</div>
      <div className="kpi-value">{value}</div>
      {sub && <div className="kpi-sub muted">{sub}</div>}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty"><strong>{title}</strong>{children}</div>;
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="switch" title={label}>
      <input type="checkbox" role="switch" aria-label={label} checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span />
    </label>
  );
}

const AVATAR_COLORS = ['#4f46e5', '#0d9488', '#d97706', '#db2777', '#2563eb', '#65a30d', '#9333ea', '#dc2626', '#0891b2', '#7c3aed'];
export function avatarColor(s: string): string {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length]!;
}

/** Local letter avatar: no third-party favicon service is contacted. */
export function SiteAvatar({ host, size = 26 }: { host: string; size?: number }) {
  return (
    <span className="avatar" style={{ background: avatarColor(host), width: size, height: size, fontSize: size * 0.45 }} aria-hidden>
      {(host.replace(/^www\./, '')[0] ?? '?').toUpperCase()}
    </span>
  );
}

export function Site({ host }: { host: string }) {
  return <span className="site"><SiteAvatar host={host} /><span className="site-name">{host}</span></span>;
}

const CATEGORY_TAG: Partial<Record<CategoryKey, string>> = {
  productivity: 'good', development: 'good', education: 'good',
  social: 'warn', entertainment: 'warn', video: 'warn', gaming: 'warn', shopping: 'warn',
  adult: 'bad', gambling: 'bad', dating: 'bad', drugs: 'bad', violence: 'bad',
};

export function CategoryTag({ category }: { category: CategoryKey }) {
  return <span className={`tag ${CATEGORY_TAG[category] ?? ''}`}>{CATEGORY_LABELS[category]}</span>;
}

export const CHART_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)', 'var(--chart-7)', 'var(--chart-8)'];

/** Loads data from IPC with loading/error state and a reload function. */
export function useLoad<T>(channel: string, payload?: unknown, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const key = JSON.stringify(payload ?? null);
  const reload = useCallback(async () => {
    const my = ++seq.current;
    setLoading(true);
    try {
      const r = await invoke<T>(channel, payload);
      if (my === seq.current) { setData(r); setError(null); }
    } catch (e) {
      if (my === seq.current) setError(errorMessage(e));
    } finally {
      if (my === seq.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel, key, ...deps]);
  useEffect(() => { void reload(); }, [reload]);
  return { data, error, loading, reload, setData };
}

/** Re-runs `fn` every `ms` while the page is visible. */
export function useInterval(fn: () => void, ms: number) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const id = setInterval(() => { if (document.visibilityState === 'visible') ref.current(); }, ms);
    return () => clearInterval(id);
  }, [ms]);
}

export function ErrorBanner({ error }: { error: string | null }) {
  return error ? <div className="error-banner" role="alert">{error}</div> : null;
}

/** A button that asks for confirmation inline before running a destructive action. */
export function ConfirmButton({ label, confirmLabel = 'Confirm', onConfirm, className = 'btn danger' }: {
  label: string; confirmLabel?: string; onConfirm: () => void | Promise<void>; className?: string;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return armed
    ? <button className={className} onClick={() => { setArmed(false); void onConfirm(); }}>{confirmLabel}</button>
    : <button className={className.replace('danger', '')} onClick={() => setArmed(true)}>{label}</button>;
}

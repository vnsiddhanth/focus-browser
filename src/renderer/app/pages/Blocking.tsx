import { useState } from 'react';
import {
  CATEGORY_KEYS, CATEGORY_LABELS, SAFETY_CATEGORIES, type BlockRule, type CategoryKey, type LimitTarget,
  type ScheduleTemplate, type TemporaryAllowance, type UsageLimit, type WeeklySchedule,
} from '../../../shared/model';
import { errorMessage, invoke } from '../../lib/api';
import { formatDuration, formatTime } from '../../lib/format';
import { IconPlus } from '../../lib/icons';
import { CategoryTag, ConfirmButton, Empty, ErrorBanner, PageHead, Site, Toggle, useInterval, useLoad } from '../components';
import { navigate } from '../router';
import { PRESET_SCHEDULES, ScheduleEditor, WeekGrid } from '../ScheduleEditor';

type Tab = 'sites' | 'categories' | 'limits' | 'access';
const SCHEDULABLE = CATEGORY_KEYS.filter((c) => !(SAFETY_CATEGORIES as readonly string[]).includes(c) && c !== 'other');

interface Draft {
  id?: number;
  name: string;
  target: { type: 'domain'; value: string } | { type: 'category'; value: CategoryKey };
  schedule: WeeklySchedule;
  enabled: boolean;
}

function RuleForm({ draft, onDone, templates, reloadTemplates }: {
  draft: Draft; onDone: () => void; templates: ScheduleTemplate[]; reloadTemplates: () => void;
}) {
  const [d, setD] = useState<Draft>(draft);
  const [error, setError] = useState<string | null>(null);
  const [templateName, setTemplateName] = useState('');

  const save = async () => {
    try {
      const name = d.name.trim() || (d.target.type === 'domain' ? d.target.value : CATEGORY_LABELS[d.target.value]);
      await invoke('rules:save', { ...d, name });
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="card stack">
      <h2 className="section">{d.id ? 'Edit schedule' : 'New schedule'}</h2>
      <ErrorBanner error={error} />
      <div className="row wrap" style={{ alignItems: 'flex-end' }}>
        <div className="field">
          <label htmlFor="rule-type">Applies to</label>
          <select id="rule-type" className="input" value={d.target.type}
            onChange={(e) => setD({ ...d, target: e.target.value === 'domain' ? { type: 'domain', value: '' } : { type: 'category', value: 'social' } })}>
            <option value="domain">A website</option>
            <option value="category">A category</option>
          </select>
        </div>
        {d.target.type === 'domain' ? (
          <div className="field grow">
            <label htmlFor="rule-domain">Website</label>
            <input id="rule-domain" className="input" placeholder="instagram.com" value={d.target.value}
              onChange={(e) => setD({ ...d, target: { type: 'domain', value: e.target.value } })} />
          </div>
        ) : (
          <div className="field grow">
            <label htmlFor="rule-cat">Category</label>
            <select id="rule-cat" className="input" value={d.target.value}
              onChange={(e) => setD({ ...d, target: { type: 'category', value: e.target.value as CategoryKey } })}>
              {SCHEDULABLE.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
            </select>
          </div>
        )}
        <div className="field grow">
          <label htmlFor="rule-name">Name (optional)</label>
          <input id="rule-name" className="input" placeholder="e.g. Study weekdays" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />
        </div>
      </div>
      {d.target.type === 'domain' && <span className="faint" style={{ fontSize: 12.5 }}>Subdomains are included (blocking reddit.com also blocks old.reddit.com).</span>}

      <div className="row wrap" style={{ gap: 6 }}>
        <span className="faint" style={{ fontSize: 12.5 }}>Start from:</span>
        {PRESET_SCHEDULES.map((p) => <button key={p.name} className="btn sm" onClick={() => setD({ ...d, schedule: structuredClone(p.schedule) })}>{p.name}</button>)}
        {templates.map((t) => <button key={t.id} className="btn sm" onClick={() => setD({ ...d, schedule: structuredClone(t.schedule) })}>★ {t.name}</button>)}
      </div>

      <ScheduleEditor value={d.schedule} onChange={(schedule) => setD({ ...d, schedule })} />

      <div className="row wrap" style={{ justifyContent: 'space-between' }}>
        <div className="row">
          <input className="input" placeholder="Template name" value={templateName} onChange={(e) => setTemplateName(e.target.value)} aria-label="Template name" />
          <button className="btn" disabled={!templateName.trim()} onClick={async () => {
            await invoke('templates:save', { name: templateName.trim(), schedule: d.schedule });
            setTemplateName('');
            reloadTemplates();
          }}>Save as template</button>
        </div>
        <div className="row">
          <button className="btn" onClick={onDone}>Cancel</button>
          <button className="btn primary" onClick={() => void save()}>Save schedule</button>
        </div>
      </div>
    </div>
  );
}

function RuleList({ rules, onEdit, reload, type }: { rules: BlockRule[]; onEdit: (r: BlockRule) => void; reload: () => void; type: 'domain' | 'category' }) {
  const list = rules.filter((r) => r.target.type === type);
  if (!list.length) return <Empty title={type === 'domain' ? 'No website schedules yet' : 'No category schedules yet'}>Create one to block distractions at the times you choose.</Empty>;
  return (
    <div className="stack">
      {list.map((r) => (
        <div key={r.id} className="card stack" style={{ gap: 10 }}>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div className="row">
              {r.target.type === 'domain' ? <Site host={r.target.value} /> : <CategoryTag category={r.target.value} />}
              <strong>{r.name}</strong>
            </div>
            <div className="row">
              <Toggle label={r.enabled ? 'Enabled' : 'Disabled'} checked={r.enabled}
                onChange={async (enabled) => { await invoke('rules:save', { ...r, enabled }); reload(); }} />
              <button className="btn sm" onClick={() => onEdit(r)}>Edit</button>
              <ConfirmButton label="Delete" confirmLabel="Delete?" className="btn sm danger" onConfirm={async () => { await invoke('rules:delete', r.id); reload(); }} />
            </div>
          </div>
          <WeekGrid schedule={r.schedule} />
        </div>
      ))}
    </div>
  );
}

function LimitsTab() {
  const limits = useLoad<UsageLimit[]>('limits:list');
  const status = useLoad<{ id: number; usedMs: number }[]>('usage:limitsStatus');
  useInterval(() => void status.reload(), 15_000);
  const [type, setType] = useState<LimitTarget['type']>('category');
  const [value, setValue] = useState<string>('social');
  const [minutes, setMinutes] = useState(60);
  const [period, setPeriod] = useState<'day' | 'week'>('day');
  const [error, setError] = useState<string | null>(null);

  const add = async () => {
    try {
      await invoke('limits:save', { target: { type, value: type === 'total' ? '' : value }, period, limitMinutes: minutes, enabled: true });
      setError(null);
      void limits.reload();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="stack">
      <div className="card stack">
        <h2 className="section">Add a time limit</h2>
        <ErrorBanner error={error} />
        <div className="row wrap" style={{ alignItems: 'flex-end' }}>
          <div className="field">
            <label htmlFor="lim-type">Limit</label>
            <select id="lim-type" className="input" value={type} onChange={(e) => { const t = e.target.value as LimitTarget['type']; setType(t); setValue(t === 'category' ? 'social' : ''); }}>
              <option value="category">A category</option>
              <option value="domain">A website</option>
              <option value="total">Total browsing</option>
            </select>
          </div>
          {type === 'category' && (
            <div className="field">
              <label htmlFor="lim-cat">Category</label>
              <select id="lim-cat" className="input" value={value} onChange={(e) => setValue(e.target.value)}>
                {SCHEDULABLE.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
              </select>
            </div>
          )}
          {type === 'domain' && (
            <div className="field grow">
              <label htmlFor="lim-domain">Website</label>
              <input id="lim-domain" className="input" placeholder="youtube.com" value={value} onChange={(e) => setValue(e.target.value)} />
            </div>
          )}
          <div className="field">
            <label htmlFor="lim-min">Minutes</label>
            <input id="lim-min" className="input" type="number" min={1} max={10080} value={minutes} style={{ width: 100 }}
              onChange={(e) => setMinutes(Math.max(1, Number(e.target.value) || 1))} />
          </div>
          <div className="field">
            <label htmlFor="lim-period">Per</label>
            <select id="lim-period" className="input" value={period} onChange={(e) => setPeriod(e.target.value as 'day' | 'week')}>
              <option value="day">Day</option>
              <option value="week">Week</option>
            </select>
          </div>
          <button className="btn primary" onClick={() => void add()}><IconPlus size={14} />Add limit</button>
        </div>
        <span className="faint" style={{ fontSize: 12.5 }}>You'll be notified as you approach a limit. When it's reached, the site is blocked until the day (or week) resets.</span>
      </div>
      <div className="card">
        {limits.data?.length ? (
          <table className="table">
            <thead><tr><th>Limit</th><th>Period</th><th>Used</th><th style={{ width: 200 }}>Progress</th><th /></tr></thead>
            <tbody>
              {limits.data.map((l) => {
                const used = status.data?.find((s) => s.id === l.id)?.usedMs ?? 0;
                const pct = Math.min(100, (used / (l.limitMinutes * 60_000)) * 100);
                return (
                  <tr key={l.id}>
                    <td>{l.target.type === 'total' ? 'Total browsing' : l.target.type === 'category' ? <CategoryTag category={l.target.value} /> : <Site host={l.target.value} />}</td>
                    <td>{l.limitMinutes} min / {l.period}</td>
                    <td className="num">{formatDuration(used)}</td>
                    <td><div className="bar-track"><div className={`bar-fill ${pct >= 100 ? 'bad' : pct >= 80 ? 'warn' : ''}`} style={{ width: `${pct}%` }} /></div></td>
                    <td>
                      <div className="row" style={{ justifyContent: 'flex-end' }}>
                        <Toggle label="Enabled" checked={l.enabled} onChange={async (enabled) => { await invoke('limits:save', { ...l, enabled }); void limits.reload(); }} />
                        <ConfirmButton label="Delete" confirmLabel="Delete?" className="btn sm danger" onConfirm={async () => { await invoke('limits:delete', l.id); void limits.reload(); }} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : <Empty title="No limits yet" />}
      </div>
    </div>
  );
}

function AccessTab() {
  const allowances = useLoad<TemporaryAllowance[]>('allowances:list');
  useInterval(() => void allowances.reload(), 10_000);
  return (
    <div className="card">
      <h2 className="section">Temporary access</h2>
      <p className="muted" style={{ marginTop: 0 }}>Temporary access is granted from a blocked page and expires automatically.</p>
      {allowances.data?.length ? (
        <table className="table">
          <thead><tr><th>Website</th><th>Expires</th><th>Remaining</th><th /></tr></thead>
          <tbody>
            {allowances.data.map((a) => (
              <tr key={a.id}>
                <td>{a.target.type === 'domain' ? <Site host={a.target.value} /> : <CategoryTag category={a.target.value} />}</td>
                <td>{formatTime(a.expiresAt)}</td>
                <td className="num">{formatDuration(a.expiresAt - Date.now(), { seconds: true })}</td>
                <td style={{ textAlign: 'right' }}><button className="btn sm" onClick={async () => { await invoke('allowance:revoke', a.id); void allowances.reload(); }}>End now</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <Empty title="No temporary access active" />}
    </div>
  );
}

export function BlockingPage({ initialTab }: { initialTab: string | null }) {
  const [tab, setTab] = useState<Tab>((['sites', 'categories', 'limits', 'access'] as Tab[]).includes(initialTab as Tab) ? initialTab as Tab : 'sites');
  const rules = useLoad<BlockRule[]>('rules:list');
  const templates = useLoad<ScheduleTemplate[]>('templates:list');
  const [draft, setDraft] = useState<Draft | null>(null);

  const newDraft = (type: 'domain' | 'category'): Draft => ({
    name: '',
    target: type === 'domain' ? { type: 'domain', value: '' } : { type: 'category', value: 'social' },
    schedule: structuredClone(PRESET_SCHEDULES[1]!.schedule),
    enabled: true,
  });

  const switchTab = (t: Tab) => { setTab(t); setDraft(null); navigate(`blocking?tab=${t}`); };

  return (
    <>
      <PageHead title="Website blocking" subtitle="Choose which sites and categories you can use, and when."
        actions={(tab === 'sites' || tab === 'categories') && !draft && (
          <button className="btn primary" onClick={() => setDraft(newDraft(tab === 'sites' ? 'domain' : 'category'))}>
            <IconPlus size={14} />{tab === 'sites' ? 'Schedule a website' : 'Schedule a category'}
          </button>
        )} />
      <div className="tabs-nav" role="tablist">
        {([['sites', 'Website schedules'], ['categories', 'Category schedules'], ['limits', 'Time limits'], ['access', 'Temporary access']] as [Tab, string][]).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => switchTab(k)}>{l}</button>
        ))}
      </div>
      <ErrorBanner error={rules.error} />
      {draft && (
        <RuleForm draft={draft} templates={templates.data ?? []} reloadTemplates={() => void templates.reload()}
          onDone={() => { setDraft(null); void rules.reload(); }} />
      )}
      {!draft && tab === 'sites' && rules.data && (
        <RuleList type="domain" rules={rules.data} reload={() => void rules.reload()}
          onEdit={(r) => setDraft({ id: r.id, name: r.name, target: r.target, schedule: r.schedule, enabled: r.enabled })} />
      )}
      {!draft && tab === 'categories' && rules.data && (
        <>
          <div className="info-banner" style={{ marginBottom: 14 }}>
            Adult, gambling, dating, drug and violent content are controlled in <a href="#/safety">Content safety</a>.
          </div>
          <RuleList type="category" rules={rules.data} reload={() => void rules.reload()}
            onEdit={(r) => setDraft({ id: r.id, name: r.name, target: r.target, schedule: r.schedule, enabled: r.enabled })} />
        </>
      )}
      {!draft && tab === 'limits' && <LimitsTab />}
      {!draft && tab === 'access' && <AccessTab />}
      {!draft && (tab === 'sites' || tab === 'categories') && templates.data && templates.data.length > 0 && (
        <div className="card" style={{ marginTop: 16 }}>
          <h2 className="section">Saved templates</h2>
          {templates.data.map((t) => (
            <div key={t.id} className="row" style={{ justifyContent: 'space-between', padding: '6px 0' }}>
              <span>{t.name}</span>
              <ConfirmButton label="Delete" confirmLabel="Delete?" className="btn sm danger" onConfirm={async () => { await invoke('templates:delete', t.id); void templates.reload(); }} />
            </div>
          ))}
        </div>
      )}
    </>
  );
}

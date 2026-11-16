import { useEffect, useState, type ReactNode } from 'react';
import {
  CATEGORY_KEYS, CATEGORY_LABELS, SAFETY_CATEGORIES, type BlockRule, type CategoryKey, type LimitTarget,
  type ScheduleTemplate, type TemporaryAllowance, type UsageLimit, type WeeklySchedule,
} from '../../../shared/model';
import { errorMessage, invoke } from '../../lib/api';
import { formatDuration, formatTime } from '../../lib/format';
import { IconBan, IconClock, IconPlus } from '../../lib/icons';
import { describeWeek, describeWeekSentence, scheduleStatus, statusText } from '../../lib/scheduleText';
import { CategoryTag, ConfirmButton, ErrorBanner, PageHead, Site, SiteAvatar, Toggle, useInterval, useLoad } from '../components';
import { navigate } from '../router';
import { PRESET_SCHEDULES, ScheduleEditor, WeekGrid } from '../ScheduleEditor';

type Tab = 'sites' | 'categories' | 'limits' | 'access';
const TABS: Tab[] = ['sites', 'categories', 'limits', 'access'];
const SCHEDULABLE = CATEGORY_KEYS.filter((c) => !(SAFETY_CATEGORIES as readonly string[]).includes(c) && c !== 'other');
const POPULAR_SITES = ['instagram.com', 'youtube.com', 'reddit.com', 'x.com', 'tiktok.com', 'facebook.com', 'netflix.com', 'twitch.tv'];

interface Draft {
  id?: number;
  name: string;
  target: { type: 'domain'; value: string } | { type: 'category'; value: CategoryKey };
  schedule: WeeklySchedule;
  enabled: boolean;
}

const same = (a: WeeklySchedule, b: WeeklySchedule) => JSON.stringify(a) === JSON.stringify(b);
const targetLabel = (t: Draft['target']) => (t.type === 'domain' ? t.value.trim() || 'This website' : CATEGORY_LABELS[t.value]);

/** A numbered step heading inside the block form. */
function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="step">
      <div className="step-head"><span className="step-num">{n}</span><h3>{title}</h3></div>
      <div className="step-body">{children}</div>
    </section>
  );
}

function BlockForm({ draft, onDone, templates, reloadTemplates, taken }: {
  draft: Draft; onDone: () => void; templates: ScheduleTemplate[]; reloadTemplates: () => void; taken: Set<string>;
}) {
  const [d, setD] = useState<Draft>(draft);
  const [error, setError] = useState<string | null>(null);
  const [templateName, setTemplateName] = useState('');
  const presets = [...PRESET_SCHEDULES, ...templates.map((t) => ({ name: t.name, detail: 'Your saved template', schedule: t.schedule }))];
  const matching = presets.find((p) => same(p.schedule, d.schedule));
  const [custom, setCustom] = useState(!matching);

  const save = async () => {
    try {
      if (d.target.type === 'domain' && !d.target.value.trim()) throw new Error('Enter a website, for example instagram.com.');
      const name = d.name.trim() || (d.target.type === 'domain' ? d.target.value.trim() : CATEGORY_LABELS[d.target.value]);
      await invoke('rules:save', { ...d, name, target: d.target.type === 'domain' ? { type: 'domain', value: d.target.value.trim() } : d.target });
      onDone();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const subject = targetLabel(d.target);
  const isEdit = d.id !== undefined;

  return (
    <div className="card stack block-form">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 className="section" style={{ margin: 0 }}>{isEdit ? `Edit ${subject}` : d.target.type === 'domain' ? 'Block a website' : 'Block a category'}</h2>
        <button className="btn ghost sm" onClick={onDone}>Cancel</button>
      </div>
      <ErrorBanner error={error} />

      <Step n={1} title="What do you want to block?">
        <div className="segmented" role="radiogroup" aria-label="Block a website or a category">
          <button role="radio" aria-checked={d.target.type === 'domain'} className={d.target.type === 'domain' ? 'on' : ''}
            onClick={() => d.target.type !== 'domain' && setD({ ...d, target: { type: 'domain', value: '' } })}>A website</button>
          <button role="radio" aria-checked={d.target.type === 'category'} className={d.target.type === 'category' ? 'on' : ''}
            onClick={() => d.target.type !== 'category' && setD({ ...d, target: { type: 'category', value: 'social' } })}>A whole category</button>
        </div>
        {d.target.type === 'domain' ? (
          <div className="stack" style={{ gap: 8 }}>
            <input className="input lg" autoFocus={!isEdit} placeholder="Type a website, e.g. instagram.com" aria-label="Website"
              value={d.target.value} onChange={(e) => setD({ ...d, target: { type: 'domain', value: e.target.value } })} />
            <div className="row wrap" style={{ gap: 6 }}>
              <span className="faint" style={{ fontSize: 12.5 }}>Common picks:</span>
              {POPULAR_SITES.filter((s) => !taken.has(s) || s === draft.target.value).map((s) => (
                <button key={s} type="button" className={`chip ${d.target.value === s ? 'on' : ''}`}
                  onClick={() => setD({ ...d, target: { type: 'domain', value: s } })}>
                  <SiteAvatar host={s} size={16} />{s}
                </button>
              ))}
            </div>
            <span className="faint" style={{ fontSize: 12.5 }}>Covers the whole site, including subdomains (reddit.com also blocks old.reddit.com).</span>
          </div>
        ) : (
          <div className="stack" style={{ gap: 8 }}>
            <div className="row wrap" style={{ gap: 6 }}>
              {SCHEDULABLE.map((c) => (
                <button key={c} type="button" className={`chip ${d.target.value === c ? 'on' : ''}`} aria-pressed={d.target.value === c}
                  onClick={() => setD({ ...d, target: { type: 'category', value: c } })}>{CATEGORY_LABELS[c]}</button>
              ))}
            </div>
            <span className="faint" style={{ fontSize: 12.5 }}>
              Applies to every site in the category. Adult, gambling and similar content is handled in <a href="#/safety">Content safety</a>.
            </span>
          </div>
        )}
      </Step>

      <Step n={2} title="When should it be blocked?">
        <div className="option-grid" role="radiogroup" aria-label="When to block">
          {presets.map((p) => {
            const on = !custom && same(p.schedule, d.schedule);
            return (
              <button key={p.name} type="button" role="radio" aria-checked={on} className={`option ${on ? 'on' : ''}`}
                onClick={() => { setCustom(false); setD({ ...d, schedule: structuredClone(p.schedule) }); }}>
                <strong>{p.name}</strong><span>{p.detail}</span>
              </button>
            );
          })}
          <button type="button" role="radio" aria-checked={custom} className={`option ${custom ? 'on' : ''}`} onClick={() => setCustom(true)}>
            <strong>Custom</strong><span>Choose days and times yourself</span>
          </button>
        </div>
        {custom && <div style={{ marginTop: 12 }}><ScheduleEditor value={d.schedule} onChange={(schedule) => setD({ ...d, schedule })} /></div>}
      </Step>

      <div className="summary-banner" role="status">
        <IconBan size={16} />
        <span>{describeWeekSentence(subject, d.schedule)}</span>
      </div>

      <details className="more">
        <summary>More options</summary>
        <div className="row wrap" style={{ alignItems: 'flex-end', marginTop: 10 }}>
          <div className="field grow">
            <label htmlFor="rule-name">Name (optional)</label>
            <input id="rule-name" className="input" placeholder={`e.g. ${subject} during study`} value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />
          </div>
          <div className="field grow">
            <label htmlFor="tpl-name">Save this timing as a template</label>
            <div className="row">
              <input id="tpl-name" className="input grow" placeholder="Template name" value={templateName} onChange={(e) => setTemplateName(e.target.value)} />
              <button className="btn" disabled={!templateName.trim()} onClick={async () => {
                await invoke('templates:save', { name: templateName.trim(), schedule: d.schedule });
                setTemplateName('');
                reloadTemplates();
              }}>Save template</button>
            </div>
          </div>
        </div>
      </details>

      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn" onClick={onDone}>Cancel</button>
        <button className="btn primary" onClick={() => void save()}>{isEdit ? 'Save changes' : `Block ${subject}`}</button>
      </div>
    </div>
  );
}

function StatusPill({ rule }: { rule: BlockRule }) {
  if (!rule.enabled) return <span className="pill off">Paused</span>;
  const s = scheduleStatus(rule.schedule);
  return <span className={`pill ${s.blocked ? 'bad' : 'good'}`}><i />{statusText(s)}</span>;
}

function RuleCard({ r, onEdit, reload }: { r: BlockRule; onEdit: () => void; reload: () => void }) {
  const label = r.target.type === 'domain' ? r.target.value : CATEGORY_LABELS[r.target.value];
  return (
    <div className={`card rule-card ${r.enabled ? '' : 'disabled'}`}>
      <div className="rule-main">
        <div className="rule-title">
          {r.target.type === 'domain' ? <SiteAvatar host={r.target.value} size={30} /> : <span className="cat-icon"><IconBan size={16} /></span>}
          <div style={{ minWidth: 0 }}>
            <div className="row" style={{ gap: 8 }}>
              <strong className="site-name">{label}</strong>
              {r.target.type === 'category' && <span className="tag">Category</span>}
              {r.name && r.name !== label && <span className="faint" style={{ fontSize: 12.5 }}>· {r.name}</span>}
            </div>
            <div className="rule-when">{describeWeek(r.schedule).join(' · ')}</div>
          </div>
        </div>
        <div className="row rule-actions">
          <StatusPill rule={r} />
          <Toggle label={r.enabled ? 'On — click to pause' : 'Paused — click to turn on'} checked={r.enabled}
            onChange={async (enabled) => { await invoke('rules:save', { ...r, enabled }); reload(); }} />
          <button className="btn sm" onClick={onEdit}>Edit</button>
          <ConfirmButton label="Remove" confirmLabel="Remove?" className="btn sm danger" onConfirm={async () => { await invoke('rules:delete', r.id); reload(); }} />
        </div>
      </div>
      <details className="more">
        <summary>Week view</summary>
        <div style={{ marginTop: 10 }}><WeekGrid schedule={r.schedule} /></div>
      </details>
    </div>
  );
}

function RuleList({ rules, onEdit, onNew, reload, type, taken }: {
  rules: BlockRule[]; onEdit: (r: BlockRule) => void; onNew: (target?: Draft['target']) => void; reload: () => void; type: 'domain' | 'category'; taken: Set<string>;
}) {
  // Re-render every 30 s so "Blocked until …" stays current.
  const [, setTick] = useState(0);
  useInterval(() => setTick((t) => t + 1), 30_000);
  const list = rules.filter((r) => r.target.type === type);
  if (!list.length) {
    return (
      <div className="card empty-hero">
        <div className="empty-icon"><IconBan size={26} /></div>
        <h2>{type === 'domain' ? 'No websites blocked yet' : 'No categories blocked yet'}</h2>
        <p className="muted">
          {type === 'domain'
            ? 'Pick a site that eats your time. You choose when it’s blocked: always, during work hours, or on your own schedule.'
            : 'Block every site in a category at once, like all social media during work hours.'}
        </p>
        {type === 'domain' ? (
          <div className="row wrap" style={{ justifyContent: 'center', gap: 6 }}>
            {POPULAR_SITES.filter((s) => !taken.has(s)).slice(0, 5).map((s) => (
              <button key={s} className="chip" onClick={() => onNew({ type: 'domain', value: s })}><SiteAvatar host={s} size={16} />Block {s}</button>
            ))}
          </div>
        ) : (
          <div className="row wrap" style={{ justifyContent: 'center', gap: 6 }}>
            {(['social', 'entertainment', 'video', 'gaming', 'shopping'] as CategoryKey[]).map((c) => (
              <button key={c} className="chip" onClick={() => onNew({ type: 'category', value: c })}>Block {CATEGORY_LABELS[c]}</button>
            ))}
          </div>
        )}
        <button className="btn primary" style={{ marginTop: 6 }} onClick={() => onNew()}>
          <IconPlus size={14} />{type === 'domain' ? 'Block a website' : 'Block a category'}
        </button>
      </div>
    );
  }
  return (
    <div className="stack">
      {list.map((r) => <RuleCard key={r.id} r={r} onEdit={() => onEdit(r)} reload={reload} />)}
    </div>
  );
}

type LimitChoice = 'total' | 'domain' | CategoryKey;

function LimitsTab() {
  const limits = useLoad<UsageLimit[]>('limits:list');
  const status = useLoad<{ id: number; usedMs: number }[]>('usage:limitsStatus');
  useInterval(() => void status.reload(), 15_000);
  const [choice, setChoice] = useState<LimitChoice>('social');
  const [domain, setDomain] = useState('');
  const [minutes, setMinutes] = useState(60);
  const [period, setPeriod] = useState<'day' | 'week'>('day');
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);

  const add = async () => {
    try {
      const target: LimitTarget = choice === 'total' ? { type: 'total', value: '' }
        : choice === 'domain' ? { type: 'domain', value: domain.trim() }
          : { type: 'category', value: choice };
      if (target.type === 'domain' && !target.value) throw new Error('Enter a website, for example youtube.com.');
      await invoke('limits:save', { target, period, limitMinutes: minutes, enabled: true });
      setError(null);
      setAdded(`Limit added: ${target.type === 'total' ? 'all browsing' : target.type === 'domain' ? target.value : CATEGORY_LABELS[target.value]}, ${formatDuration(minutes * 60_000)} a ${period}.`);
      setDomain('');
      void limits.reload();
      void status.reload();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  useEffect(() => { if (!added) return; const t = setTimeout(() => setAdded(null), 5000); return () => clearTimeout(t); }, [added]);

  return (
    <div className="stack">
      <div className="card stack">
        <h2 className="section" style={{ margin: 0 }}>Add a time limit</h2>
        <ErrorBanner error={error} />
        {added && <div className="ok-banner" role="status">{added}</div>}
        <div className="sentence-form">
          <span>Limit</span>
          <select className="input" aria-label="What to limit" value={choice} onChange={(e) => setChoice(e.target.value as LimitChoice)}>
            <optgroup label="Categories">
              {SCHEDULABLE.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
            </optgroup>
            <optgroup label="Other">
              <option value="domain">A specific website…</option>
              <option value="total">All browsing</option>
            </optgroup>
          </select>
          {choice === 'domain' && (
            <input className="input" style={{ width: 180 }} placeholder="youtube.com" aria-label="Website" value={domain} onChange={(e) => setDomain(e.target.value)} />
          )}
          <span>to</span>
          <input className="input" type="number" min={1} max={10080} value={minutes} style={{ width: 80 }} aria-label="Minutes"
            onChange={(e) => setMinutes(Math.max(1, Number(e.target.value) || 1))} />
          <span>minutes a</span>
          <select className="input" aria-label="Period" value={period} onChange={(e) => setPeriod(e.target.value as 'day' | 'week')}>
            <option value="day">day</option>
            <option value="week">week</option>
          </select>
          <button className="btn primary" onClick={() => void add()}><IconPlus size={14} />Add limit</button>
        </div>
        <span className="faint" style={{ fontSize: 12.5 }}>
          You’ll get a heads-up at 80%. Once the time is used up, it’s blocked until the next {period === 'day' ? 'day' : 'week'} starts.
        </span>
      </div>

      <div className="card">
        <h2 className="section">Your limits</h2>
        {limits.data?.length ? (
          <div className="stack" style={{ gap: 0 }}>
            {limits.data.map((l) => {
              const used = status.data?.find((s) => s.id === l.id)?.usedMs ?? 0;
              const max = l.limitMinutes * 60_000;
              const pct = Math.min(100, (used / max) * 100);
              const name = l.target.type === 'total' ? 'All browsing' : l.target.type === 'category' ? CATEGORY_LABELS[l.target.value] : l.target.value;
              const left = max - used;
              return (
                <div key={l.id} className={`limit-row ${l.enabled ? '' : 'disabled'}`}>
                  <div className="limit-name">
                    {l.target.type === 'domain' ? <SiteAvatar host={l.target.value} size={26} /> : <span className="cat-icon"><IconClock size={14} /></span>}
                    <div>
                      <strong>{name}</strong>
                      <div className="faint" style={{ fontSize: 12.5 }}>{formatDuration(max)} a {l.period}</div>
                    </div>
                  </div>
                  <div className="limit-progress">
                    <div className="row" style={{ justifyContent: 'space-between', fontSize: 12.5, marginBottom: 4 }}>
                      <span className="num">{formatDuration(used)} used {l.period === 'day' ? 'today' : 'this week'}</span>
                      <span className={`num ${pct >= 100 ? 'bad-text' : 'faint'}`}>{left > 0 ? `${formatDuration(left)} left` : 'Limit reached'}</span>
                    </div>
                    <div className="bar-track"><div className={`bar-fill ${pct >= 100 ? 'bad' : pct >= 80 ? 'warn' : ''}`} style={{ width: `${pct}%` }} /></div>
                  </div>
                  <div className="row" style={{ justifyContent: 'flex-end' }}>
                    <Toggle label={l.enabled ? 'On — click to pause' : 'Paused — click to turn on'} checked={l.enabled}
                      onChange={async (enabled) => { await invoke('limits:save', { ...l, enabled }); void limits.reload(); }} />
                    <ConfirmButton label="Remove" confirmLabel="Remove?" className="btn sm danger" onConfirm={async () => { await invoke('limits:delete', l.id); void limits.reload(); }} />
                  </div>
                </div>
              );
            })}
          </div>
        ) : <div className="empty"><strong>No limits yet</strong>Limits cap how long you can spend, e.g. 30 minutes of social media a day.</div>}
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
      <p className="muted" style={{ marginTop: 0 }}>When a site is blocked, its blocked page lets you allow it for a few minutes. Those passes show here and end on their own.</p>
      {allowances.data?.length ? (
        <table className="table">
          <thead><tr><th>Website</th><th>Ends at</th><th>Time left</th><th /></tr></thead>
          <tbody>
            {allowances.data.map((a) => (
              <tr key={a.id}>
                <td>{a.target.type === 'domain' ? <Site host={a.target.value} /> : <CategoryTag category={a.target.value} />}</td>
                <td>{formatTime(a.expiresAt)}</td>
                <td className="num">{formatDuration(a.expiresAt - Date.now(), { seconds: true })}</td>
                <td style={{ textAlign: 'right' }}><button className="btn sm" onClick={async () => { await invoke('allowance:revoke', a.id); void allowances.reload(); }}>Block again now</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <div className="empty"><strong>No temporary passes right now</strong></div>}
    </div>
  );
}

export function BlockingPage({ initialTab }: { initialTab: string | null }) {
  const [tab, setTab] = useState<Tab>(TABS.includes(initialTab as Tab) ? initialTab as Tab : 'sites');
  const rules = useLoad<BlockRule[]>('rules:list');
  const templates = useLoad<ScheduleTemplate[]>('templates:list');
  const limits = useLoad<UsageLimit[]>('limits:list');
  const allowances = useLoad<TemporaryAllowance[]>('allowances:list');
  const [draft, setDraft] = useState<Draft | null>(null);

  // Links like "Manage limits" change the tab via the URL; close any open form when that happens.
  useEffect(() => { if (TABS.includes(initialTab as Tab)) setTab(initialTab as Tab); setDraft(null); }, [initialTab]);

  const newDraft = (target?: Draft['target']): Draft => ({
    name: '',
    target: target ?? (tab === 'categories' ? { type: 'category', value: 'social' } : { type: 'domain', value: '' }),
    schedule: structuredClone(PRESET_SCHEDULES[1]!.schedule),
    enabled: true,
  });

  const switchTab = (t: Tab) => { setTab(t); setDraft(null); navigate(`blocking?tab=${t}`); };
  const count = (type: 'domain' | 'category') => rules.data?.filter((r) => r.target.type === type).length ?? 0;
  const taken = new Set(rules.data?.filter((r) => r.target.type === 'domain').map((r) => r.target.value) ?? []);
  const labels: Record<Tab, [string, number]> = {
    sites: ['Websites', count('domain')],
    categories: ['Categories', count('category')],
    limits: ['Time limits', limits.data?.length ?? 0],
    access: ['Temporary access', allowances.data?.length ?? 0],
  };

  return (
    <>
      <PageHead title="Blocking" subtitle="Decide which sites you can use, when, and for how long."
        actions={(tab === 'sites' || tab === 'categories') && !draft && (rules.data?.length ?? 0) > 0 && (
          <button className="btn primary" onClick={() => setDraft(newDraft())}>
            <IconPlus size={14} />{tab === 'sites' ? 'Block a website' : 'Block a category'}
          </button>
        )} />
      <div className="tabs-nav" role="tablist">
        {TABS.map((k) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => switchTab(k)}>
            {labels[k][0]}{labels[k][1] > 0 && <span className="count">{labels[k][1]}</span>}
          </button>
        ))}
      </div>
      <ErrorBanner error={rules.error} />
      {draft && (
        <BlockForm draft={draft} templates={templates.data ?? []} reloadTemplates={() => void templates.reload()} taken={taken}
          onDone={() => { setDraft(null); void rules.reload(); }} />
      )}
      {!draft && (tab === 'sites' || tab === 'categories') && rules.data && (
        <RuleList type={tab === 'sites' ? 'domain' : 'category'} rules={rules.data} reload={() => void rules.reload()} taken={taken}
          onNew={(target) => setDraft(newDraft(target))}
          onEdit={(r) => setDraft({ id: r.id, name: r.name, target: r.target, schedule: r.schedule, enabled: r.enabled })} />
      )}
      {!draft && tab === 'limits' && <LimitsTab />}
      {!draft && tab === 'access' && <AccessTab />}
      {!draft && (tab === 'sites' || tab === 'categories') && templates.data && templates.data.length > 0 && (
        <details className="card more" style={{ marginTop: 16 }}>
          <summary>Saved timing templates ({templates.data.length})</summary>
          {templates.data.map((t) => (
            <div key={t.id} className="row" style={{ justifyContent: 'space-between', padding: '8px 0' }}>
              <span><strong>{t.name}</strong> <span className="faint">· {describeWeek(t.schedule).join(' · ')}</span></span>
              <ConfirmButton label="Remove" confirmLabel="Remove?" className="btn sm danger" onConfirm={async () => { await invoke('templates:delete', t.id); void templates.reload(); }} />
            </div>
          ))}
        </details>
      )}
    </>
  );
}

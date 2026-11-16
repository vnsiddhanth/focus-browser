import { useEffect, useState } from 'react';
import { CATEGORY_KEYS, CATEGORY_LABELS, WEEKDAY_LABELS, type CategoryKey, type FocusProfile, type FocusSchedule, type FocusState } from '../../../shared/model';
import { errorMessage, invoke, on } from '../../lib/api';
import { formatClock, formatDateTime, formatDuration, formatMinute, inputToMinute, minuteToInput } from '../../lib/format';
import { IconPause, IconPlay, IconPlus, IconStop } from '../../lib/icons';
import { ConfirmButton, Empty, ErrorBanner, PageHead, Toggle, useLoad } from '../components';

interface SessionRow { id: number; profile_name: string | null; planned_ms: number; focused_ms: number; interruptions: number; started_at: number; completed: number }

const DURATIONS = [25, 45, 60, 90];

function profileSummary(p: FocusProfile): string {
  const items = [...p.categories.map((c) => CATEGORY_LABELS[c]), ...p.domains];
  const list = items.slice(0, 4).join(', ') + (items.length > 4 ? ` and ${items.length - 4} more` : '');
  if (!items.length) return p.mode === 'allowlist' ? 'Blocks every site.' : 'Blocks nothing yet — edit the profile to add sites.';
  return p.mode === 'allowlist' ? `Only ${list} will work.` : `Blocks ${list}.`;
}

function Ring({ fraction }: { fraction: number }) {
  const r = 96;
  const c = 2 * Math.PI * r;
  return (
    <svg width="220" height="220" viewBox="0 0 220 220" aria-hidden>
      <circle cx="110" cy="110" r={r} fill="none" stroke="var(--surface-2)" strokeWidth="12" />
      <circle cx="110" cy="110" r={r} fill="none" stroke="var(--accent)" strokeWidth="12" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(1, Math.max(0, fraction)))} transform="rotate(-90 110 110)"
        style={{ transition: 'stroke-dashoffset 0.9s linear' }} />
    </svg>
  );
}

function ProfileEditor({ profile, onDone }: { profile: Partial<FocusProfile>; onDone: () => void }) {
  const [p, setP] = useState({
    id: profile.id, name: profile.name ?? '', mode: profile.mode ?? 'blocklist',
    domains: (profile.domains ?? []).join('\n'), categories: profile.categories ?? ['social', 'entertainment', 'video', 'gaming'] as CategoryKey[],
  });
  const [error, setError] = useState<string | null>(null);
  const toggleCat = (c: CategoryKey) => setP({ ...p, categories: p.categories.includes(c) ? p.categories.filter((x) => x !== c) : [...p.categories, c] });
  return (
    <div className="card stack">
      <h2 className="section">{p.id ? 'Edit focus profile' : 'New focus profile'}</h2>
      <ErrorBanner error={error} />
      <div className="row wrap" style={{ alignItems: 'flex-end' }}>
        <div className="field grow">
          <label htmlFor="fp-name">Name</label>
          <input id="fp-name" className="input" placeholder="Study" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="fp-mode">During focus</label>
          <select id="fp-mode" className="input" value={p.mode} onChange={(e) => setP({ ...p, mode: e.target.value as 'blocklist' | 'allowlist' })}>
            <option value="blocklist">Block what I select</option>
            <option value="allowlist">Allow only what I select</option>
          </select>
        </div>
      </div>
      <div className="field">
        <span className="field-label">{p.mode === 'blocklist' ? 'Blocked categories' : 'Allowed categories'}</span>
        <div className="row wrap" style={{ gap: 6 }}>
          {CATEGORY_KEYS.filter((c) => c !== 'other').map((c) => (
            <button key={c} type="button" className={`tag ${p.categories.includes(c) ? 'accent' : ''}`} style={{ border: 'none', cursor: 'pointer' }}
              aria-pressed={p.categories.includes(c)} onClick={() => toggleCat(c)}>{CATEGORY_LABELS[c]}</button>
          ))}
        </div>
      </div>
      <div className="field">
        <label htmlFor="fp-domains">{p.mode === 'blocklist' ? 'Blocked websites' : 'Allowed websites'} (one per line)</label>
        <textarea id="fp-domains" className="input" rows={5} placeholder={p.mode === 'blocklist' ? 'instagram.com\nreddit.com' : 'docs.google.com\ngithub.com'}
          value={p.domains} onChange={(e) => setP({ ...p, domains: e.target.value })} />
      </div>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn" onClick={onDone}>Cancel</button>
        <button className="btn primary" onClick={async () => {
          try {
            await invoke('profiles:save', { ...p, domains: p.domains.split(/[\n,]/).map((s) => s.trim()).filter(Boolean) });
            onDone();
          } catch (e) { setError(errorMessage(e)); }
        }}>Save profile</button>
      </div>
    </div>
  );
}

function SchedulesCard({ profiles }: { profiles: FocusProfile[] }) {
  const schedules = useLoad<FocusSchedule[]>('focusSchedules:list');
  const [mask, setMask] = useState(0b0011111);
  const [start, setStart] = useState(9 * 60);
  const [duration, setDuration] = useState(50);
  const [profileId, setProfileId] = useState<number | undefined>(profiles[0]?.id);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (profileId === undefined && profiles[0]) setProfileId(profiles[0].id); }, [profiles, profileId]);

  return (
    <section className="card stack">
      <h2 className="section">Recurring focus sessions</h2>
      {profiles.length === 0 ? <Empty title="Create a focus profile first" /> : (
        <>
          <ErrorBanner error={error} />
          <div className="row wrap" style={{ alignItems: 'flex-end' }}>
            <div className="field">
              <span className="field-label">Days</span>
              <div className="row" style={{ gap: 4 }}>
                {WEEKDAY_LABELS.map((d, i) => (
                  <button key={d} type="button" className={`tag ${mask & (1 << i) ? 'accent' : ''}`} style={{ border: 'none', cursor: 'pointer' }}
                    aria-pressed={!!(mask & (1 << i))} onClick={() => setMask(mask ^ (1 << i))}>{d.slice(0, 2)}</button>
                ))}
              </div>
            </div>
            <div className="field">
              <label htmlFor="fs-start">Starts</label>
              <input id="fs-start" className="input" type="time" value={minuteToInput(start)} onChange={(e) => setStart(inputToMinute(e.target.value))} />
            </div>
            <div className="field">
              <label htmlFor="fs-dur">Minutes</label>
              <input id="fs-dur" className="input" type="number" min={1} max={600} style={{ width: 90 }} value={duration} onChange={(e) => setDuration(Number(e.target.value) || 1)} />
            </div>
            <div className="field">
              <label htmlFor="fs-profile">Profile</label>
              <select id="fs-profile" className="input" value={profileId} onChange={(e) => setProfileId(Number(e.target.value))}>
                {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <button className="btn" disabled={!mask || !profileId} onClick={async () => {
              try {
                await invoke('focusSchedules:save', { profileId, weekdayMask: mask, startMinute: start, durationMinutes: duration, enabled: true });
                setError(null);
                void schedules.reload();
              } catch (e) { setError(errorMessage(e)); }
            }}><IconPlus size={14} />Add</button>
          </div>
          {schedules.data?.map((s) => (
            <div key={s.id} className="row" style={{ justifyContent: 'space-between', padding: '4px 0' }}>
              <span>
                <strong>{formatMinute(s.startMinute)}</strong> · {s.durationMinutes} min · {profiles.find((p) => p.id === s.profileId)?.name}
                <span className="faint"> · {WEEKDAY_LABELS.filter((_d, i) => s.weekdayMask & (1 << i)).map((d) => d.slice(0, 3)).join(', ')}</span>
              </span>
              <div className="row">
                <Toggle label="Enabled" checked={s.enabled} onChange={async (enabled) => { await invoke('focusSchedules:save', { ...s, enabled }); void schedules.reload(); }} />
                <ConfirmButton label="Delete" confirmLabel="Delete?" className="btn sm danger" onConfirm={async () => { await invoke('focusSchedules:delete', s.id); void schedules.reload(); }} />
              </div>
            </div>
          ))}
          <span className="faint" style={{ fontSize: 12.5 }}>You'll get a reminder 10 minutes before each scheduled session.</span>
        </>
      )}
    </section>
  );
}

export function FocusPage() {
  const focus = useLoad<FocusState>('focus:state');
  const profiles = useLoad<FocusProfile[]>('profiles:list');
  const history = useLoad<SessionRow[]>('focus:history');
  const [minutes, setMinutes] = useState(25);
  const [custom, setCustom] = useState('');
  const [breakMin, setBreakMin] = useState(5);
  const [profileId, setProfileId] = useState<number | null>(null);
  const [editing, setEditing] = useState<Partial<FocusProfile> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(Date.now());
  const [snapAt, setSnapAt] = useState(Date.now());

  useEffect(() => {
    const off = on<FocusState>('focus', (s) => { focus.setData(s); setSnapAt(Date.now()); void history.reload(); });
    const t = setInterval(() => setTick(Date.now()), 1000);
    return () => { off(); clearInterval(t); };
  }, []);
  useEffect(() => setSnapAt(Date.now()), [focus.data]);

  const s = focus.data;
  const elapsed = s ? s.elapsedMs + (s.phase === 'running' ? tick - snapAt : 0) : 0;
  const remaining = s ? Math.max(0, s.plannedMs - elapsed) : 0;
  const breakLeft = s?.phase === 'break' && s.phaseStartedAt ? Math.max(0, s.breakMs - (tick - s.phaseStartedAt)) : 0;
  const act = async (channel: string, payload?: unknown) => {
    try { focus.setData(await invoke<FocusState>(channel, payload)); setSnapAt(Date.now()); setError(null); void history.reload(); }
    catch (e) { setError(errorMessage(e)); }
  };

  const selected = profiles.data?.find((p) => p.id === profileId) ?? null;
  const today = history.data?.filter((h) => new Date(h.started_at).toDateString() === new Date().toDateString()) ?? [];

  return (
    <>
      <PageHead title="Focus" subtitle="Pick a length, choose what to block, and start. Paused time doesn’t count." />
      <ErrorBanner error={error} />
      <div className="grid two" style={{ alignItems: 'start' }}>
        <section className="card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, padding: 28 }}>
          <div className="ring-wrap">
            <Ring fraction={s && s.plannedMs ? elapsed / s.plannedMs : s?.phase === 'break' && s.breakMs ? 1 - breakLeft / s.breakMs : 0} />
            <div className="ring-center">
              <div className="ring-time">{s?.phase === 'break' ? formatClock(breakLeft) : s && s.phase !== 'idle' ? formatClock(remaining) : formatClock(minutes * 60_000)}</div>
              <div className="muted">{s?.phase === 'running' ? (s.profileName ?? 'Focusing') : s?.phase === 'paused' ? 'Paused' : s?.phase === 'break' ? 'Break' : 'Ready'}</div>
            </div>
          </div>
          {s && (s.phase === 'running' || s.phase === 'paused') ? (
            <div className="row">
              {s.phase === 'running'
                ? <button className="btn" onClick={() => void act('focus:pause')}><IconPause size={14} />Pause</button>
                : <button className="btn primary" onClick={() => void act('focus:resume')}><IconPlay size={14} />Resume</button>}
              <button className="btn danger" onClick={() => void act('focus:end')}><IconStop size={14} />End session</button>
            </div>
          ) : (
            <div className="focus-setup">
              <div className="field">
                <span className="field-label">How long?</span>
                <div className="choice" role="radiogroup" aria-label="Duration">
                  {DURATIONS.map((d) => (
                    <button key={d} role="radio" aria-checked={minutes === d && !custom} className={minutes === d && !custom ? 'on' : ''} onClick={() => { setMinutes(d); setCustom(''); }}>{d} min</button>
                  ))}
                  <input className={`input choice-input ${custom ? 'on' : ''}`} placeholder="Other" aria-label="Custom minutes" inputMode="numeric"
                    value={custom} onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); setCustom(v); if (Number(v) > 0) setMinutes(Math.min(600, Number(v))); }} />
                </div>
              </div>
              <div className="field">
                <label htmlFor="focus-profile" className="field-label">What should be blocked?</label>
                <select id="focus-profile" className="input" value={profileId ?? ''} onChange={(e) => setProfileId(e.target.value ? Number(e.target.value) : null)}>
                  <option value="">Nothing — just a timer</option>
                  {profiles.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                <span className="faint" style={{ fontSize: 12.5 }}>
                  {selected ? profileSummary(selected)
                    : profiles.data?.length ? 'Pick a profile to block distractions while you focus.'
                      : <>To block sites while focusing, <button className="link" onClick={() => setEditing({})}>create a focus profile</button>.</>}
                </span>
              </div>
              <div className="field">
                <label htmlFor="focus-break" className="field-label">Break afterwards</label>
                <select id="focus-break" className="input" value={breakMin} onChange={(e) => setBreakMin(Number(e.target.value))}>
                  {[0, 5, 10, 15, 20].map((b) => <option key={b} value={b}>{b ? `${b} minutes` : 'No break'}</option>)}
                </select>
              </div>
              <button className="btn primary lg" onClick={() => void act('focus:start', { profileId, minutes, breakMinutes: breakMin })}>
                <IconPlay size={15} />Start {minutes}-minute focus
              </button>
            </div>
          )}
          {s?.phase === 'running' && s.interruptions > 0 && <span className="faint">{s.interruptions} blocked attempts this session</span>}
        </section>

        <section className="card stack">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2 className="section" style={{ margin: 0 }}>Focus profiles</h2>
            <button className="btn sm" onClick={() => setEditing({})}><IconPlus size={12} />New profile</button>
          </div>
          {profiles.data?.length ? profiles.data.map((p) => (
            <div key={p.id} className="row" style={{ justifyContent: 'space-between' }}>
              <div>
                <strong>{p.name}</strong>
                <div className="faint" style={{ fontSize: 12.5 }}>{profileSummary(p)}</div>
              </div>
              <div className="row">
                <button className="btn sm" onClick={() => setEditing(p)}>Edit</button>
                <ConfirmButton label="Delete" confirmLabel="Delete?" className="btn sm danger" onConfirm={async () => { await invoke('profiles:delete', p.id); void profiles.reload(); }} />
              </div>
            </div>
          )) : <Empty title="No profiles yet">A profile says what to block while you focus, e.g. “Study”: block social media and video.</Empty>}
        </section>
      </div>

      {editing && <div style={{ marginTop: 16 }}><ProfileEditor profile={editing} onDone={() => { setEditing(null); void profiles.reload(); }} /></div>}

      <div className="grid two" style={{ marginTop: 16, alignItems: 'start' }}>
        <SchedulesCard profiles={profiles.data ?? []} />
        <section className="card">
          <h2 className="section">Session history</h2>
          <p className="muted" style={{ marginTop: 0 }}>
            Today: {today.filter((h) => h.completed).length} completed · {formatDuration(today.reduce((n, h) => n + h.focused_ms, 0))} focused
          </p>
          {history.data?.length ? (
            <table className="table">
              <thead><tr><th>Started</th><th>Profile</th><th>Focused</th><th>Result</th></tr></thead>
              <tbody>
                {history.data.slice(0, 30).map((h) => (
                  <tr key={h.id}>
                    <td>{formatDateTime(h.started_at)}</td>
                    <td>{h.profile_name ?? '—'}</td>
                    <td className="num">{formatDuration(h.focused_ms)} / {formatDuration(h.planned_ms)}</td>
                    <td>{h.completed ? <span className="tag good">Completed</span> : <span className="tag">Ended early</span>}{h.interruptions > 0 && <span className="faint"> · {h.interruptions} interruptions</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <Empty title="No sessions yet" />}
        </section>
      </div>
    </>
  );
}

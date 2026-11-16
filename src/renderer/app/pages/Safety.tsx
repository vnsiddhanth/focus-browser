import { useState } from 'react';
import { CATEGORY_KEYS, CATEGORY_LABELS, SAFETY_CATEGORIES, type CategoryKey, type SafetyCategory, type SafetyMode, type SafetySettings } from '../../../shared/model';
import { errorMessage, invoke } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { IconShield } from '../../lib/icons';
import { CategoryTag, Empty, ErrorBanner, PageHead, Toggle, useLoad } from '../components';

const MODES: { mode: SafetyMode; title: string; desc: string; badge?: string }[] = [
  { mode: 'standard', title: 'Standard', desc: 'Blocks adult sites. You can allow a site briefly if it’s blocked by mistake.', badge: 'Recommended' },
  { mode: 'strict', title: 'Strict', desc: 'Also blocks gambling, dating, drugs and violence, forces SafeSearch, and allows no exceptions.' },
  { mode: 'off', title: 'Off', desc: 'No filtering at all.' },
];

interface Classified { host: string; category: CategoryKey; source: string }

export function SafetyPage() {
  const settings = useLoad<SafetySettings>('safety:get');
  const events = useLoad<{ id: number; at: number; host: string; signal: string; action: string }[]>('safety:events');
  const overrides = useLoad<{ host: string; category: CategoryKey }[]>('overrides:list');
  const info = useLoad<{ domains: number; version: number; list: { available: boolean } }>('classify:info');
  const [error, setError] = useState<string | null>(null);
  const [allowInput, setAllowInput] = useState('');
  const [check, setCheck] = useState('');
  const [result, setResult] = useState<Classified | null>(null);
  const [reportCat, setReportCat] = useState<CategoryKey>('other');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const s = settings.data;
  const update = async (patch: Partial<SafetySettings>) => {
    try { settings.setData(await invoke<SafetySettings>('safety:set', patch)); setError(null); }
    catch (e) { setError(errorMessage(e)); }
  };

  return (
    <>
      <PageHead title="Content safety" subtitle="Keep adult and other unwanted content out. Everything is checked on this computer." />
      <ErrorBanner error={error ?? settings.error} />
      {s && (
        <div className="stack" style={{ gap: 16 }}>
          <section className="card stack">
            <div className="row"><IconShield size={18} /><h2 className="section" style={{ margin: 0 }}>Protection level</h2>
              <span className={`pill ${s.mode === 'off' ? 'bad' : 'good'}`}><i />{s.mode === 'off' ? 'Off' : s.mode === 'custom' ? 'On · custom' : 'On'}</span></div>
            <div className="option-grid" role="radiogroup" aria-label="Protection level">
              {MODES.map((m) => (
                <button key={m.mode} type="button" role="radio" aria-checked={s.mode === m.mode} className={`option ${s.mode === m.mode ? 'on' : ''}`}
                  onClick={() => void update({ mode: m.mode })}>
                  <strong>{m.title}{m.badge && <span className="tag good" style={{ marginLeft: 8 }}>{m.badge}</span>}</strong><span>{m.desc}</span>
                </button>
              ))}
            </div>
            <div className="setting-row">
              <div><div>Enforce SafeSearch</div><div className="desc">Hides explicit results on Google, Bing, DuckDuckGo and Brave, and turns on YouTube Restricted Mode.</div></div>
              <Toggle label="Enforce SafeSearch" checked={s.safeSearch} onChange={(v) => void update({ safeSearch: v })} />
            </div>
            <details className="more" open={s.mode === 'custom'}>
              <summary>Advanced: choose the blocked categories yourself</summary>
              <div className="field" style={{ marginTop: 10 }}>
                {s.mode !== 'custom' && <div><button className="btn sm" onClick={() => void update({ mode: 'custom' })}>Switch to custom</button></div>}
                <span className="field-label">Restricted categories</span>
                <div className="row wrap" style={{ gap: 6 }}>
                  {SAFETY_CATEGORIES.map((c) => {
                    const on = s.blockedCategories.includes(c);
                    return (
                      <button key={c} type="button" className={`tag ${on ? 'bad' : ''}`} style={{ border: 'none', cursor: s.mode === 'custom' ? 'pointer' : 'default' }}
                        aria-pressed={on} disabled={s.mode !== 'custom'}
                        onClick={() => void update({ blockedCategories: on ? s.blockedCategories.filter((x) => x !== c) : [...s.blockedCategories, c as SafetyCategory] })}>
                        {CATEGORY_LABELS[c]}
                      </button>
                    );
                  })}
                </div>
                {s.mode !== 'custom' && <span className="faint" style={{ fontSize: 12 }}>Categories can be changed in custom mode.</span>}
              </div>
            </details>
            <p className="faint" style={{ margin: 0, fontSize: 12.5 }}>
              How it works: sites are checked against a local list of {info.data?.domains.toLocaleString() ?? '…'} known domains{info.data?.list.available ? ' (including the UT1 lists, CC BY-SA 4.0)' : ''}, plus signals on the page itself.
              Images aren’t scanned in this version, so no filter catches everything.
            </p>
          </section>

          <div className="grid two" style={{ alignItems: 'start' }}>
            <section className="card stack">
              <h2 className="section">Allowed websites</h2>
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>Sites here are never blocked by content safety (for example, a health site that was misclassified).</p>
              <div className="row">
                <input className="input grow" placeholder="example.com" value={allowInput} aria-label="Website to allow" onChange={(e) => setAllowInput(e.target.value)} />
                <button className="btn" disabled={!allowInput.trim()} onClick={async () => { await update({ allowlist: [...s.allowlist, allowInput.trim()] }); setAllowInput(''); }}>Allow</button>
              </div>
              {s.allowlist.length ? s.allowlist.map((d) => (
                <div key={d} className="row" style={{ justifyContent: 'space-between' }}>
                  <span>{d}</span>
                  <button className="btn sm" onClick={() => void update({ allowlist: s.allowlist.filter((x) => x !== d) })}>Remove</button>
                </div>
              )) : <span className="faint">No exceptions.</span>}
            </section>

            <section className="card stack">
              <h2 className="section">Blocked by mistake?</h2>
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>Check how a site is classified and fix it. Fixes apply on this computer only.</p>
              <div className="row">
                <input className="input grow" placeholder="Website, e.g. reddit.com" value={check} aria-label="Website to check" onChange={(e) => setCheck(e.target.value)} />
                <button className="btn" disabled={!check.trim()} onClick={async () => {
                  const r = await invoke<Classified | null>('classify:get', check.trim());
                  setResult(r);
                  setMsg(r ? null : 'That doesn’t look like a website address.');
                  if (r) setReportCat(r.category);
                }}>Check</button>
              </div>
              {result && (
                <div className="stack" style={{ gap: 8 }}>
                  <div className="row"><strong>{result.host}</strong><CategoryTag category={result.category} /><span className="faint" style={{ fontSize: 12 }}>via {result.source}</span></div>
                  <div className="row wrap">
                    <select className="input" aria-label="Correct category" value={reportCat} onChange={(e) => setReportCat(e.target.value as CategoryKey)}>
                      {CATEGORY_KEYS.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
                    </select>
                    <input className="input grow" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
                    <button className="btn primary" onClick={async () => {
                      try {
                        await invoke('safety:report', { host: result.host, category: reportCat, note, applyLocally: true });
                        setMsg(`Saved: ${result.host} is now classified as ${CATEGORY_LABELS[reportCat]} on this device.`);
                        setResult(null); setNote(''); void overrides.reload();
                      } catch (e) { setError(errorMessage(e)); }
                    }}>Reclassify</button>
                  </div>
                  <span className="faint" style={{ fontSize: 12 }}>Corrections apply on this device only and are kept in your local report log. Nothing is sent.</span>
                </div>
              )}
              {msg && <div className="ok-banner">{msg}</div>}
              {overrides.data && overrides.data.length > 0 && (
                <>
                  <h3 style={{ marginTop: 6 }}>Your corrections</h3>
                  {overrides.data.map((o) => (
                    <div key={o.host} className="row" style={{ justifyContent: 'space-between' }}>
                      <span>{o.host} <CategoryTag category={o.category} /></span>
                      <button className="btn sm" onClick={async () => { await invoke('override:set', { host: o.host, category: null }); void overrides.reload(); }}>Undo</button>
                    </div>
                  ))}
                </>
              )}
            </section>
          </div>

          <details className="card more">
            <summary>Blocked-content log ({events.data?.length ?? 0})</summary>
            <div style={{ height: 10 }} />
            <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>Only the website, time and type of detection are stored. No page content, images or full URLs.</p>
            {events.data?.length ? (
              <table className="table">
                <thead><tr><th>When</th><th>Website</th><th>Detected by</th><th>Action</th></tr></thead>
                <tbody>
                  {events.data.map((e) => (
                    <tr key={e.id}><td>{formatDateTime(e.at)}</td><td>{e.host}</td><td>{e.signal === 'domain' ? 'Domain database' : e.signal === 'page' ? 'Page signals' : e.signal}</td><td>{e.action}</td></tr>
                  ))}
                </tbody>
              </table>
            ) : <Empty title="Nothing blocked yet" />}
          </details>
        </div>
      )}
    </>
  );
}

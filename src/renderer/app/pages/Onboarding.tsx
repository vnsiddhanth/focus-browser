import { useState, type ReactNode } from 'react';
import type { SafetyMode } from '../../../shared/model';
import { errorMessage, invoke } from '../../lib/api';
import { IconBan, IconChart, IconClock, IconShield, IconTarget } from '../../lib/icons';
import { PRESET_SCHEDULES } from '../ScheduleEditor';
import { BASICS } from './Help';

const SAFETY: [SafetyMode, string, string][] = [
  ['standard', 'Standard', 'Blocks known adult sites'],
  ['strict', 'Strict', 'Also gambling, dating, drugs and violence; SafeSearch forced'],
  ['off', 'Off', 'No filtering'],
];

/** One tickable setup option. Defined at module level so the slider inside keeps its state while dragging. */
function Choice({ on, set, icon, title, children }: { on: boolean; set: (v: boolean) => void; icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <label className={`setup-choice ${on ? 'on' : ''}`}>
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
      <span className="setup-icon">{icon}</span>
      <span className="grow"><strong>{title}</strong>{children}</span>
    </label>
  );
}

/**
 * First-run setup, shown as a card on the new tab page (never as its own tab).
 * Every choice creates a real rule the user can see and edit later; nothing
 * is set up behind their back. "Not now" just dismisses it.
 */
export function WelcomeSetup({ onDone }: { onDone: () => void }) {
  const [workBlock, setWorkBlock] = useState(true);
  const [limitOn, setLimitOn] = useState(true);
  const [socialLimit, setSocialLimit] = useState(60);
  const [profile, setProfile] = useState(true);
  const [safety, setSafety] = useState<SafetyMode>('standard');
  const [stage, setStage] = useState<'tour' | 'setup'>('tour');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const finish = async (apply: boolean) => {
    setBusy(true);
    try {
      if (apply) {
        if (workBlock) {
          await invoke('rules:save', { name: 'Social media at work', target: { type: 'category', value: 'social' }, schedule: PRESET_SCHEDULES[1]!.schedule, enabled: true });
        }
        if (limitOn) await invoke('limits:save', { target: { type: 'category', value: 'social' }, period: 'day', limitMinutes: socialLimit, enabled: true });
        await invoke('safety:set', { mode: safety });
        if (profile) {
          await invoke('profiles:save', { name: 'Deep work', mode: 'blocklist', domains: [], categories: ['social', 'entertainment', 'video', 'gaming', 'shopping'] });
        }
      }
      await invoke('settings:set', { general: { onboarded: true } });
      onDone();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };

  if (stage === 'tour') {
    return (
      <section className="card welcome" aria-label="How Focus Browser works">
        <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <div className="welcome-kicker">Welcome to Focus Browser · Step 1 of 2</div>
            <h2>How it works</h2>
            <p className="muted">It’s a normal web browser with three extra controls at the right of the toolbar:</p>
          </div>
          <button className="btn ghost sm" disabled={busy} onClick={() => void finish(false)}>Skip</button>
        </div>
        <div className="toolbar-demo" aria-hidden>
          <span className="demo-omni"><IconClock size={12} /> 12m today</span>
          <span className="demo-btn" title="Today"><IconChart size={14} /> Today</span>
          <span className="demo-btn" title="Block"><IconBan size={14} /> Block</span>
          <span className="demo-btn focus"><IconTarget size={14} /> Focus</span>
        </div>
        <div className="tour-grid">
          {BASICS.map((b, i) => (
            <div key={b.title} className="tour-item">
              <span className="tour-num">{i + 1}</span>
              <div><strong>{b.title}</strong><p className="muted">{b.text}</p></div>
            </div>
          ))}
        </div>
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span className="faint" style={{ fontSize: 12.5 }}>You can read this again any time: ⋮ menu → How to use (or press F1).</span>
          <button className="btn primary lg" onClick={() => setStage('setup')}>Next: choose your setup</button>
        </div>
      </section>
    );
  }

  return (
    <section className="card welcome" aria-label="Set up Focus Browser">
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <div className="welcome-kicker">Welcome to Focus Browser · Step 2 of 2</div>
          <h2>Choose your setup</h2>
          <p className="muted">Tick what you want. Everything stays on this computer, and you can change it all later.</p>
        </div>
        <button className="btn ghost sm" disabled={busy} onClick={() => void finish(false)}>Not now</button>
      </div>

      <div className="setup-grid">
        <Choice on={workBlock} set={setWorkBlock} icon={<IconBan size={16} />} title="Block social media during work hours">
          <small>Mon–Fri, 9 AM–6 PM</small>
        </Choice>
        <Choice on={limitOn} set={setLimitOn} icon={<IconClock size={16} />} title={`Limit social media to ${socialLimit} min a day`}>
          <input type="range" min={15} max={180} step={15} value={socialLimit} aria-label="Daily social media minutes"
            onClick={(e) => e.stopPropagation()} onChange={(e) => { setSocialLimit(Number(e.target.value)); setLimitOn(true); }} />
        </Choice>
        <Choice on={profile} set={setProfile} icon={<IconTarget size={16} />} title="Add a “Deep work” focus profile">
          <small>Blocks social, video, entertainment, games and shopping while you focus</small>
        </Choice>
        <div className="setup-choice static">
          <span className="setup-icon"><IconShield size={16} /></span>
          <span className="grow">
            <strong>Adult-content protection</strong>
            <span className="segmented" role="radiogroup" aria-label="Adult-content protection" style={{ marginTop: 6 }}>
              {SAFETY.map(([m, label, hint]) => (
                <button key={m} type="button" role="radio" aria-checked={safety === m} className={safety === m ? 'on' : ''} title={hint} onClick={() => setSafety(m)}>{label}</button>
              ))}
            </span>
            <small>{SAFETY.find(([m]) => m === safety)![2]}</small>
          </span>
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <button className="btn" onClick={() => setStage('tour')}>Back</button>
        <button className="btn primary lg" disabled={busy} onClick={() => void finish(true)}>Save and start browsing</button>
      </div>
    </section>
  );
}

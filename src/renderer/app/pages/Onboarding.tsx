import { useState } from 'react';
import type { SafetyMode } from '../../../shared/model';
import { errorMessage, invoke } from '../../lib/api';
import { PRESET_SCHEDULES } from '../ScheduleEditor';

/** First-run setup. Every choice creates real rules; nothing is pre-filled behind the user's back. */
export function OnboardingPage() {
  const [step, setStep] = useState(0);
  const [workBlock, setWorkBlock] = useState(true);
  const [socialLimit, setSocialLimit] = useState(60);
  const [limitOn, setLimitOn] = useState(true);
  const [safety, setSafety] = useState<SafetyMode>('standard');
  const [studyProfile, setStudyProfile] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const finish = async (skip = false) => {
    try {
      if (!skip) {
        if (workBlock) {
          await invoke('rules:save', { name: 'Work hours', target: { type: 'category', value: 'social' }, schedule: PRESET_SCHEDULES[1]!.schedule, enabled: true });
        }
        if (limitOn) await invoke('limits:save', { target: { type: 'category', value: 'social' }, period: 'day', limitMinutes: socialLimit, enabled: true });
        await invoke('safety:set', { mode: safety });
        if (studyProfile) {
          await invoke('profiles:save', { name: 'Deep work', mode: 'blocklist', domains: [], categories: ['social', 'entertainment', 'video', 'gaming', 'shopping'] });
        }
      }
      await invoke('settings:set', { general: { onboarded: true } });
      location.hash = '#/newtab';
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <div className="center-page">
      <div className="card onboarding stack" style={{ padding: 32, gap: 18 }}>
        {step === 0 && (
          <>
            <div className="brand" style={{ padding: 0 }}><span className="brand-mark" />Focus Browser</div>
            <h1 style={{ margin: 0, fontSize: 26, letterSpacing: '-0.02em' }}>Browse with intention.</h1>
            <p className="muted" style={{ margin: 0 }}>
              Focus Browser shows you where your time online goes and helps you decide which sites you use, when, and for how long.
              Everything it records stays on this computer: no account, no cloud.
            </p>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <button className="btn ghost" onClick={() => void finish(true)}>Skip setup</button>
              <button className="btn primary" onClick={() => setStep(1)}>Get started</button>
            </div>
          </>
        )}
        {step === 1 && (
          <>
            <h2 style={{ margin: 0 }}>Distractions</h2>
            <label className={`option-card ${workBlock ? 'on' : ''}`}>
              <input type="checkbox" checked={workBlock} onChange={(e) => setWorkBlock(e.target.checked)} />
              <div><strong>Block social media during work hours</strong><div className="muted" style={{ fontSize: 13 }}>Monday–Friday, 9 AM–6 PM. You can edit the schedule anytime.</div></div>
            </label>
            <label className={`option-card ${limitOn ? 'on' : ''}`}>
              <input type="checkbox" checked={limitOn} onChange={(e) => setLimitOn(e.target.checked)} />
              <div className="grow">
                <strong>Daily social media limit</strong>
                <div className="row" style={{ marginTop: 6 }}>
                  <input className="input" type="range" min={15} max={180} step={15} value={socialLimit} onChange={(e) => setSocialLimit(Number(e.target.value))} aria-label="Daily limit minutes" style={{ padding: 0, border: 'none' }} />
                  <span className="num">{socialLimit} min</span>
                </div>
              </div>
            </label>
            <label className={`option-card ${studyProfile ? 'on' : ''}`}>
              <input type="checkbox" checked={studyProfile} onChange={(e) => setStudyProfile(e.target.checked)} />
              <div><strong>Create a “Deep work” focus profile</strong><div className="muted" style={{ fontSize: 13 }}>Blocks social, entertainment, video, gaming and shopping during focus sessions.</div></div>
            </label>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <button className="btn" onClick={() => setStep(0)}>Back</button>
              <button className="btn primary" onClick={() => setStep(2)}>Next</button>
            </div>
          </>
        )}
        {step === 2 && (
          <>
            <h2 style={{ margin: 0 }}>Content safety</h2>
            {([['standard', 'Standard', 'Block known adult websites. Recommended.'], ['strict', 'Strict', 'Also block gambling, dating, drugs and violent content; force SafeSearch; no temporary exceptions.'], ['off', 'Off', 'No filtering.']] as const).map(([m, t, d]) => (
              <label key={m} className={`option-card ${safety === m ? 'on' : ''}`}>
                <input type="radio" name="safety" checked={safety === m} onChange={() => setSafety(m)} />
                <div><strong>{t}</strong><div className="muted" style={{ fontSize: 13 }}>{d}</div></div>
              </label>
            ))}
            {error && <div className="error-banner">{error}</div>}
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <button className="btn" onClick={() => setStep(1)}>Back</button>
              <button className="btn primary" onClick={() => void finish()}>Finish</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

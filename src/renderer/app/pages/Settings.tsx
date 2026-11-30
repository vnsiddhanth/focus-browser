import { useState } from 'react';
import type { GeneralSettings, NotificationSettings } from '../../../shared/model';
import { errorMessage, invoke } from '../../lib/api';
import { inputToMinute, minuteToInput } from '../../lib/format';
import { ErrorBanner, PageHead, Toggle, useInterval, useLoad } from '../components';

interface AllSettings {
  general: GeneralSettings;
  notifications: NotificationSettings;
  browser: {
    blockPopups: boolean;
    blockAds: boolean;
    dataSaver: 'auto' | 'on' | 'off';
    permissions: { origin: string; permission: string; allow: boolean }[];
  };
}

interface SpeedStats { adsBlocked: number; fontsSkipped: number; adHosts: number; slowConnection: boolean; dataSaverActive: boolean }

const PERMISSION_LABELS: Record<string, string> = {
  'media:audio': 'Microphone', 'media:video': 'Camera', 'media:audio+video': 'Camera & microphone', 'media:any': 'Camera/microphone',
  geolocation: 'Location', notifications: 'Notifications', 'clipboard-read': 'Clipboard', midi: 'MIDI', midiSysex: 'MIDI',
  'display-capture': 'Screen capture', openExternal: 'Open external apps',
};

export function SettingsPage() {
  const { data, setData } = useLoad<AllSettings>('settings:get');
  const speed = useLoad<SpeedStats>('speed:stats');
  useInterval(() => void speed.reload(), 5000);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const save = async (patch: Partial<{ general: Partial<GeneralSettings>; notifications: Partial<NotificationSettings>; browser: Partial<AllSettings['browser']> }>) => {
    try {
      setData(await invoke<AllSettings>('settings:set', patch));
      setError(null);
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
      if (patch.general?.theme) {
        if (patch.general.theme === 'system') delete document.documentElement.dataset.theme;
        else document.documentElement.dataset.theme = patch.general.theme;
      }
    } catch (e) { setError(errorMessage(e)); }
  };

  if (!data) return <PageHead title="Settings" />;
  const g = data.general;
  const n = data.notifications;

  return (
    <>
      <PageHead title="Settings" actions={saved && <span className="tag good">Saved</span>} />
      <ErrorBanner error={error} />
      <div className="stack" style={{ gap: 16 }}>
        <section className="card">
          <h2 className="section">Browsing</h2>
          <div className="setting-row">
            <div><div>Search engine</div><div className="desc">Used for searches from the address bar and new tab.</div></div>
            <select className="input" aria-label="Search engine" value={g.searchEngine} onChange={(e) => void save({ general: { searchEngine: e.target.value as GeneralSettings['searchEngine'] } })}>
              <option value="duckduckgo">DuckDuckGo</option><option value="google">Google</option><option value="bing">Bing</option><option value="brave">Brave Search</option>
            </select>
          </div>
          <div className="setting-row">
            <div><div>Home page</div><div className="desc">Opened by the Home button and in new windows.</div></div>
            <select className="input" aria-label="Home page" value={g.homePage.startsWith('focus://') ? 'newtab' : 'custom'}
              onChange={(e) => void save({ general: { homePage: e.target.value === 'newtab' ? 'focus://app/app.html#/newtab' : 'https://duckduckgo.com' } })}>
              <option value="newtab">New tab page</option><option value="custom">A website</option>
            </select>
          </div>
          {!g.homePage.startsWith('focus://') && (
            <div className="setting-row">
              <div>Home page address</div>
              <input className="input" style={{ width: 320 }} defaultValue={g.homePage} aria-label="Home page address"
                onBlur={(e) => void save({ general: { homePage: /^https?:\/\//.test(e.target.value) ? e.target.value : `https://${e.target.value}` } })} />
            </div>
          )}
          <div className="setting-row">
            <div><div>Block pop-ups</div><div className="desc">Blocks windows opened by scripts. Links opened in new tabs still work.</div></div>
            <Toggle label="Block pop-ups" checked={data.browser.blockPopups} onChange={(v) => void save({ browser: { blockPopups: v } })} />
          </div>
          <div className="setting-row">
            <div>Theme</div>
            <div className="segmented">
              {(['system', 'light', 'dark'] as const).map((t) => (
                <button key={t} className={g.theme === t ? 'on' : ''} onClick={() => void save({ general: { theme: t } })}>{t[0]!.toUpperCase() + t.slice(1)}</button>
              ))}
            </div>
          </div>
        </section>

        <section className="card">
          <h2 className="section">Speed &amp; data</h2>
          <div className="setting-row">
            <div>
              <div>Block ads and trackers</div>
              <div className="desc">Pages load faster and use less data by skipping {speed.data?.adHosts ?? 'known'} ad and tracking networks. Websites still work.</div>
            </div>
            <Toggle label="Block ads and trackers" checked={data.browser.blockAds} onChange={(v) => void save({ browser: { blockAds: v } })} />
          </div>
          <div className="setting-row">
            <div>
              <div>Data Saver {speed.data?.dataSaverActive && <span className="tag good">On now</span>}</div>
              <div className="desc">
                Asks sites for lighter pages and skips web fonts. “Automatic” turns it on when your connection is slow (2G or 3G).
                {speed.data?.slowConnection ? ' Your connection looks slow right now.' : ''}
              </div>
            </div>
            <select className="input" aria-label="Data Saver" value={data.browser.dataSaver}
              onChange={(e) => void save({ browser: { dataSaver: e.target.value as 'auto' | 'on' | 'off' } })}>
              <option value="auto">Automatic</option>
              <option value="on">Always on</option>
              <option value="off">Off</option>
            </select>
          </div>
          <p className="faint" style={{ fontSize: 12.5, margin: '8px 0 0' }}>
            Since Focus Browser started: {speed.data?.adsBlocked.toLocaleString() ?? 0} ad and tracker requests blocked
            {speed.data?.fontsSkipped ? `, ${speed.data.fontsSkipped.toLocaleString()} web fonts skipped` : ''}.
            A slow connection can’t be made as fast as a fast one, but fewer downloads make pages usable much sooner.
          </p>
        </section>

        <section className="card">
          <h2 className="section">Help</h2>
          <div className="setting-row">
            <div><div>Welcome guide</div><div className="desc">Show the “How it works” guide and setup again on the next new tab.</div></div>
            <button className="btn" onClick={() => void save({ general: { onboarded: false } })}>Show it again</button>
          </div>
          <div className="setting-row">
            <div><div>How to use Focus Browser</div><div className="desc">Step-by-step instructions and keyboard shortcuts. Also F1.</div></div>
            <button className="btn" onClick={() => { location.hash = '#/help'; }}>Open</button>
          </div>
        </section>

        <section className="card">
          <h2 className="section">Screen-time tracking</h2>
          <div className="setting-row">
            <div><div>Idle after</div><div className="desc">Time without keyboard or mouse input before time stops counting.</div></div>
            <select className="input" aria-label="Idle threshold" value={g.idleThresholdSeconds} onChange={(e) => void save({ general: { idleThresholdSeconds: Number(e.target.value) } })}>
              {[30, 60, 120, 300, 600, 900].map((s) => <option key={s} value={s}>{s < 60 ? `${s} seconds` : `${s / 60} minute${s > 60 ? 's' : ''}`}</option>)}
            </select>
          </div>
          <div className="setting-row">
            <div><div>While audio or video plays</div><div className="desc">Keep counting without input for up to this long.</div></div>
            <select className="input" aria-label="Media idle cap" value={g.mediaIdleCapMinutes} onChange={(e) => void save({ general: { mediaIdleCapMinutes: Number(e.target.value) } })}>
              {[5, 15, 30, 60, 120].map((m) => <option key={m} value={m}>{m} minutes</option>)}
            </select>
          </div>
          <div className="setting-row">
            <div><div>Keep detailed records for</div><div className="desc">Older per-visit records are deleted automatically.</div></div>
            <select className="input" aria-label="Retention" value={g.retentionDays} onChange={(e) => void save({ general: { retentionDays: Number(e.target.value) } })}>
              {[30, 90, 180, 365, 730].map((d) => <option key={d} value={d}>{d} days</option>)}
            </select>
          </div>
        </section>

        <section className="card">
          <h2 className="section">Notifications</h2>
          <div className="setting-row">
            <div><div>Show notifications</div><div className="desc">Shown by Windows on this device. Nothing is sent to an external service.</div></div>
            <Toggle label="Show notifications" checked={n.enabled} onChange={(v) => void save({ notifications: { enabled: v } })} />
          </div>
          {n.enabled && (
            <>
              <div className="setting-row">
                <div>Warn me when I've used</div>
                <select className="input" aria-label="Limit warning" value={n.limitWarningPercent} onChange={(e) => void save({ notifications: { limitWarningPercent: Number(e.target.value) } })}>
                  {[50, 75, 80, 90, 95].map((p) => <option key={p} value={p}>{p}% of a limit</option>)}
                </select>
              </div>
              {([['limits', 'Limits and usage'], ['focus', 'Focus sessions'], ['safety', 'Content safety'], ['summaries', 'Summaries']] as const).map(([k, label]) => (
                <div key={k} className="setting-row">
                  <div>{label}</div>
                  <Toggle label={label} checked={n.categories[k]} onChange={(v) => void save({ notifications: { categories: { ...n.categories, [k]: v } } })} />
                </div>
              ))}
              <div className="setting-row">
                <div><div>Quiet hours</div><div className="desc">No notifications during these hours.</div></div>
                <div className="row">
                  {n.quietHours.enabled && (
                    <>
                      <input className="input" type="time" aria-label="Quiet from" value={minuteToInput(n.quietHours.start)}
                        onChange={(e) => void save({ notifications: { quietHours: { ...n.quietHours, start: inputToMinute(e.target.value) } } })} />
                      <span className="faint">to</span>
                      <input className="input" type="time" aria-label="Quiet until" value={minuteToInput(n.quietHours.end)}
                        onChange={(e) => void save({ notifications: { quietHours: { ...n.quietHours, end: inputToMinute(e.target.value) } } })} />
                    </>
                  )}
                  <Toggle label="Quiet hours" checked={n.quietHours.enabled} onChange={(v) => void save({ notifications: { quietHours: { ...n.quietHours, enabled: v } } })} />
                </div>
              </div>
            </>
          )}
        </section>

        <section className="card">
          <h2 className="section">Site permissions</h2>
          <p className="muted" style={{ marginTop: 0, fontSize: 13 }}>Camera, microphone, location and notification decisions you've saved.</p>
          {data.browser.permissions.length ? (
            <table className="table">
              <thead><tr><th>Site</th><th>Permission</th><th>Decision</th><th /></tr></thead>
              <tbody>
                {data.browser.permissions.map((p) => (
                  <tr key={`${p.origin}|${p.permission}`}>
                    <td>{p.origin}</td>
                    <td>{PERMISSION_LABELS[p.permission] ?? p.permission}</td>
                    <td>{p.allow ? <span className="tag good">Allowed</span> : <span className="tag bad">Blocked</span>}</td>
                    <td style={{ textAlign: 'right' }}>
                      <button className="btn sm" onClick={async () => { await invoke('permissions:revoke', { origin: p.origin, permission: p.permission }); setData(await invoke<AllSettings>('settings:get')); }}>Reset</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <span className="faint">No saved permissions. Sites will ask when they need access.</span>}
        </section>
      </div>
    </>
  );
}

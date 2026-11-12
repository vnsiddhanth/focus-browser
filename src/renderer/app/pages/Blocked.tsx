import { useState } from 'react';
import { CATEGORY_LABELS, isCategoryKey } from '../../../shared/model';
import { errorMessage, invoke } from '../../lib/api';
import { formatTime } from '../../lib/format';
import { IconBan, IconShield, IconTarget } from '../../lib/icons';

const TITLES: Record<string, string> = {
  site_schedule: 'This site is blocked right now',
  category_schedule: 'This category is blocked right now',
  limit: 'Time limit reached',
  focus: 'Stay focused',
  safety: 'Restricted content',
};

/**
 * Shown in place of a blocked page. It never loads anything from the blocked
 * site (no thumbnails, favicons or images).
 */
export function BlockedPage({ params }: { params: URLSearchParams }) {
  const url = params.get('url') ?? '';
  const host = params.get('host') ?? '';
  const reason = params.get('reason') ?? '';
  const detail = params.get('detail') ?? '';
  const until = Number(params.get('until') ?? 0);
  const strict = params.get('strict') === 'true';
  const category = params.get('category') ?? '';
  const [custom, setCustom] = useState('');
  const [error, setError] = useState<string | null>(null);

  const grant = async (minutes: number) => {
    try { await invoke('allowance:grant', { url, minutes }); }
    catch (e) { setError(errorMessage(e)); }
  };

  const icon = reason === 'safety' ? <IconShield size={30} /> : reason === 'focus' ? <IconTarget size={30} /> : <IconBan size={30} />;
  const reopen = until && until - Date.now() < 7 * 86_400_000
    ? `Available again ${new Date(until).toDateString() === new Date().toDateString() ? 'at' : new Date(until).toLocaleDateString(undefined, { weekday: 'long' }) + ' at'} ${formatTime(until)}.`
    : null;

  return (
    <div className="center-page">
      <div className="card blocked-card" style={{ padding: 36 }}>
        <div className="blocked-icon">{icon}</div>
        <h1>{TITLES[reason] ?? 'Blocked'}</h1>
        <p className="muted" style={{ margin: '0 0 6px' }}><strong>{host}</strong>{isCategoryKey(category) && category !== 'other' && <> · {CATEGORY_LABELS[category]}</>}</p>
        <p className="muted">{detail}</p>
        {reopen && <p><span className="tag accent">{reopen}</span></p>}
        {error && <div className="error-banner" style={{ margin: '12px 0' }}>{error}</div>}

        {!strict && reason !== 'safety' && (
          <div className="stack" style={{ alignItems: 'center', marginTop: 18 }}>
            <span className="faint" style={{ fontSize: 12.5 }}>Need it briefly? Temporary access ends automatically.</span>
            <div className="row wrap" style={{ justifyContent: 'center' }}>
              {[5, 10, 15, 30].map((m) => <button key={m} className="btn" onClick={() => void grant(m)}>{m} min</button>)}
              <input className="input" style={{ width: 80 }} placeholder="min" inputMode="numeric" aria-label="Custom minutes"
                value={custom} onChange={(e) => setCustom(e.target.value.replace(/\D/g, ''))} />
              <button className="btn" disabled={!custom || Number(custom) < 1 || Number(custom) > 240} onClick={() => void grant(Number(custom))}>Allow</button>
            </div>
          </div>
        )}
        {!strict && reason === 'safety' && (
          <div className="stack" style={{ alignItems: 'center', marginTop: 18 }}>
            <span className="faint" style={{ fontSize: 12.5 }}>If this site was blocked by mistake, you can allow it in Content safety.</span>
            <button className="btn" onClick={() => void grant(10)}>Allow for 10 minutes</button>
          </div>
        )}

        <div className="row" style={{ justifyContent: 'center', marginTop: 24 }}>
          <button className="btn" onClick={() => history.length > 1 ? history.back() : void invoke('navigate:self', 'focus://app/app.html#/newtab')}>Go back</button>
          <button className="btn" onClick={() => void invoke('open:url', reason === 'safety' ? 'focus://app/app.html#/safety' : 'focus://app/app.html#/blocking')}>
            {reason === 'safety' ? 'Safety settings' : 'Manage schedules'}
          </button>
        </div>
      </div>
    </div>
  );
}

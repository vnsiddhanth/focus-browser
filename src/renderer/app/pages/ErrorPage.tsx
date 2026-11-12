import { invoke } from '../../lib/api';
import { IconWarn } from '../../lib/icons';

const FRIENDLY: Record<string, string> = {
  '-105': 'The site’s address could not be found (DNS error).',
  '-106': 'You appear to be offline.',
  '-102': 'The site refused the connection.',
  '-118': 'The connection timed out.',
  '-109': 'The site could not be reached.',
  '-200': 'The site’s security certificate is not valid. Your connection was stopped to protect you.',
  '-201': 'The site’s security certificate has expired or is not yet valid.',
  '-202': 'The site’s security certificate is not trusted.',
  '-501': 'The connection is not secure.',
};

export function ErrorPage({ params }: { params: URLSearchParams }) {
  const url = params.get('url') ?? '';
  const code = params.get('code') ?? '';
  const description = params.get('description') ?? '';
  let host = url;
  try { host = new URL(url).hostname; } catch { /* keep raw */ }
  return (
    <div className="center-page">
      <div className="card blocked-card" style={{ padding: 36 }}>
        <div className="blocked-icon" style={{ background: 'var(--warn-soft)', color: 'var(--warn)' }}><IconWarn size={30} /></div>
        <h1>This page can’t be reached</h1>
        <p className="muted"><strong>{host}</strong></p>
        <p className="muted">{FRIENDLY[code] ?? 'Something went wrong while loading this page.'}</p>
        <p className="faint" style={{ fontSize: 12, fontFamily: 'var(--mono)' }}>{description} ({code})</p>
        <div className="row" style={{ justifyContent: 'center', marginTop: 18 }}>
          {/^https?:/.test(url) && <button className="btn primary" onClick={() => void invoke('navigate:self', url)}>Try again</button>}
          <button className="btn" onClick={() => history.back()}>Go back</button>
        </div>
      </div>
    </div>
  );
}

import { useState } from 'react';
import { errorMessage, invoke } from '../../lib/api';
import { ConfirmButton, ErrorBanner, PageHead, useLoad } from '../components';

const TABLE_LABELS: Record<string, string> = {
  usage_segment: 'Screen-time records', blocked_attempt: 'Blocked attempts', safety_event: 'Content-safety events',
  limit_violation: 'Limit violations', history: 'Browsing history', bookmark: 'Bookmarks', block_rule: 'Website & category schedules',
  schedule_template: 'Schedule templates', usage_limit: 'Time limits', temporary_allowance: 'Temporary access grants',
  focus_profile: 'Focus profiles', focus_schedule: 'Focus schedules', focus_session: 'Focus sessions', domain_override: 'Your classifications',
  false_positive_report: 'Classification reports', setting: 'Settings', notification_log: 'Notification log',
};

const DELETIONS: [string, string, string][] = [
  ['history', 'Browsing history', 'Pages you visited.'],
  ['analytics', 'Screen-time analytics', 'All usage records, blocked attempts and limit history.'],
  ['focus', 'Focus history', 'Past focus sessions (profiles and schedules are kept).'],
  ['safety', 'Content-safety events', 'The log of restricted-content detections.'],
  ['classifications', 'Your classifications', 'Websites you reclassified and your reports.'],
  ['cookies', 'Cookies and site data', 'Signs you out of websites.'],
];

export function PrivacyPage() {
  const summary = useLoad<{ tables: { table: string; rows: number }[]; dataPath: string }>('privacy:summary');
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const del = async (kind: string, label: string) => {
    try {
      const n = await invoke<number>('privacy:delete', kind);
      setMsg(kind === 'cookies' ? 'Cookies and site data cleared.' : `${label}: ${n} records deleted.`);
      void summary.reload();
    } catch (e) { setError(errorMessage(e)); }
  };

  return (
    <>
      <PageHead title="Privacy & data" subtitle="Everything Focus Browser records stays on this device. You can see it, export it, or delete it." />
      <ErrorBanner error={error} />
      {msg && <div className="ok-banner" style={{ marginBottom: 14 }}>{msg}</div>}
      <div className="grid two" style={{ alignItems: 'start' }}>
        <section className="card">
          <h2 className="section">What's stored</h2>
          <table className="table">
            <tbody>
              {summary.data?.tables.filter((t) => TABLE_LABELS[t.table]).map((t) => (
                <tr key={t.table}><td>{TABLE_LABELS[t.table]}</td><td className="num" style={{ textAlign: 'right' }}>{t.rows.toLocaleString()}</td></tr>
              ))}
            </tbody>
          </table>
          {summary.data && <p className="faint" style={{ fontSize: 12, wordBreak: 'break-all' }}>Location: {summary.data.dataPath}</p>}
          <button className="btn" onClick={async () => {
            try { const p = await invoke<string | null>('privacy:export'); if (p) setMsg(`Exported to ${p}`); } catch (e) { setError(errorMessage(e)); }
          }}>Export all data (JSON)</button>
        </section>

        <section className="card">
          <h2 className="section">Delete data</h2>
          {DELETIONS.map(([kind, label, desc]) => (
            <div key={kind} className="setting-row">
              <div><div>{label}</div><div className="desc">{desc}</div></div>
              <ConfirmButton label="Delete" confirmLabel="Delete permanently?" className="btn sm danger" onConfirm={() => del(kind, label)} />
            </div>
          ))}
          <div className="setting-row">
            <div><div><strong>Everything</strong></div><div className="desc">All records, schedules, limits, profiles, bookmarks and settings. This can't be undone.</div></div>
            <ConfirmButton label="Delete all" confirmLabel="Really delete everything?" className="btn sm danger" onConfirm={() => del('all', 'All data')} />
          </div>
        </section>
      </div>

      <section className="card" style={{ marginTop: 16 }}>
        <h2 className="section">Our commitments</h2>
        <ul className="muted" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.8 }}>
          <li>No account and no cloud sync. Your browsing history and screen time never leave this device.</li>
          <li>Website classification happens locally. Full URLs are never sent anywhere for classification.</li>
          <li>Content-safety events store only the website, time and detection type. No images or page content.</li>
          <li>Private windows don't save history or per-site screen time. Their time only counts toward your limits until you close the browser.</li>
          <li>No ads, no trackers, and no selling of data.</li>
        </ul>
      </section>
    </>
  );
}

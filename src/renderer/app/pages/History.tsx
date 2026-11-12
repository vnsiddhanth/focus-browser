import { useMemo, useState } from 'react';
import type { HistoryEntry } from '../../../shared/model';
import { invoke } from '../../lib/api';
import { formatTime, hostOf } from '../../lib/format';
import { ConfirmButton, Empty, PageHead, SiteAvatar, useLoad } from '../components';

export function HistoryPage() {
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const { data, reload } = useLoad<HistoryEntry[]>('history:search', q);

  const groups = useMemo(() => {
    const m = new Map<string, HistoryEntry[]>();
    for (const h of data ?? []) {
      const key = new Date(h.visitedAt).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
      m.set(key, [...(m.get(key) ?? []), h]);
    }
    return [...m.entries()];
  }, [data]);

  const toggle = (id: number) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <>
      <PageHead title="History" subtitle="Pages you visited in normal windows. Private windows are never recorded."
        actions={<>
          {selected.size > 0 && <button className="btn danger" onClick={async () => { await invoke('history:delete', [...selected]); setSelected(new Set()); void reload(); }}>Delete {selected.size} selected</button>}
          <ConfirmButton label="Clear all history" confirmLabel="Clear everything?" onConfirm={async () => { await invoke('history:clear'); void reload(); }} />
        </>} />
      <input className="input" style={{ width: '100%', marginBottom: 16, height: 38 }} placeholder="Search history" aria-label="Search history" value={q} onChange={(e) => setQ(e.target.value)} />
      {groups.length === 0 && <Empty title={q ? 'No matches' : 'No history yet'} />}
      {groups.map(([day, items]) => (
        <section key={day} className="card" style={{ marginBottom: 12, padding: '10px 14px' }}>
          <h2 className="section" style={{ margin: '4px 0 6px' }}>{day}</h2>
          {items.map((h) => (
            <div key={h.id} className="row" style={{ padding: '5px 0' }}>
              <input type="checkbox" aria-label={`Select ${h.title}`} checked={selected.has(h.id)} onChange={() => toggle(h.id)} />
              <span className="faint num" style={{ width: 70, fontSize: 12.5 }}>{formatTime(h.visitedAt)}</span>
              <SiteAvatar host={hostOf(h.url)} size={20} />
              <a className="grow" style={{ overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis', color: 'var(--text)' }}
                href={h.url} onClick={(e) => { e.preventDefault(); void invoke('open:url', h.url); }}>{h.title || h.url}</a>
              <span className="faint" style={{ fontSize: 12.5 }}>{hostOf(h.url)}</span>
            </div>
          ))}
        </section>
      ))}
    </>
  );
}

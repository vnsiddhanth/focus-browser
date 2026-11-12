import { useEffect, useState } from 'react';
import type { Bookmark } from '../../../shared/model';
import { errorMessage, invoke, on } from '../../lib/api';
import { hostOf } from '../../lib/format';
import { IconFolder, IconPlus } from '../../lib/icons';
import { ConfirmButton, Empty, ErrorBanner, PageHead, SiteAvatar, useLoad } from '../components';

export function BookmarksPage() {
  const { data, reload } = useLoad<Bookmark[]>('bookmarks:list');
  const [folder, setFolder] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [newFolder, setNewFolder] = useState('');
  const [editing, setEditing] = useState<Bookmark | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => on('bookmarks', () => void reload()), [reload]);

  const all = data ?? [];
  const folders = all.filter((b) => b.url === null);
  const items = all.filter((b) => b.parentId === folder);
  const path: Bookmark[] = [];
  for (let f = folders.find((x) => x.id === folder); f; f = folders.find((x) => x.id === f!.parentId)) path.unshift(f);

  const run = async (fn: () => Promise<unknown>) => {
    try { await fn(); setError(null); void reload(); } catch (e) { setError(errorMessage(e)); }
  };

  return (
    <>
      <PageHead title="Bookmarks" subtitle={<span className="row" style={{ gap: 4 }}>
        <button className="btn ghost sm" onClick={() => setFolder(null)}>All bookmarks</button>
        {path.map((f) => <span key={f.id} className="row" style={{ gap: 4 }}>/ <button className="btn ghost sm" onClick={() => setFolder(f.id)}>{f.title}</button></span>)}
      </span>} />
      <ErrorBanner error={error} />
      <div className="card stack" style={{ marginBottom: 16 }}>
        <div className="row wrap">
          <input className="input" placeholder="Title" aria-label="Bookmark title" value={title} onChange={(e) => setTitle(e.target.value)} />
          <input className="input grow" placeholder="https://example.com" aria-label="Bookmark URL" value={url} onChange={(e) => setUrl(e.target.value)} />
          <button className="btn primary" disabled={!url.trim()} onClick={() => void run(async () => {
            const u = /^https?:\/\//.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
            await invoke('bookmarks:add', { parentId: folder, title: title.trim() || u, url: u });
            setTitle(''); setUrl('');
          })}><IconPlus size={14} />Add bookmark</button>
        </div>
        <div className="row">
          <input className="input" placeholder="New folder name" aria-label="New folder name" value={newFolder} onChange={(e) => setNewFolder(e.target.value)} />
          <button className="btn" disabled={!newFolder.trim()} onClick={() => void run(async () => { await invoke('bookmarks:add', { parentId: folder, title: newFolder.trim(), url: null }); setNewFolder(''); })}>
            <IconFolder size={14} />Add folder
          </button>
        </div>
      </div>
      <div className="card">
        {items.length === 0 && <Empty title="This folder is empty">Press Ctrl+D on any page to bookmark it.</Empty>}
        {items.map((b) => editing?.id === b.id ? (
          <div key={b.id} className="row wrap" style={{ padding: '6px 0' }}>
            <input className="input" value={editing.title} aria-label="Title" onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
            {b.url !== null && <input className="input grow" value={editing.url ?? ''} aria-label="URL" onChange={(e) => setEditing({ ...editing, url: e.target.value })} />}
            <select className="input" aria-label="Folder" value={editing.parentId ?? ''} onChange={(e) => setEditing({ ...editing, parentId: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Top level</option>
              {folders.filter((f) => f.id !== b.id).map((f) => <option key={f.id} value={f.id}>{f.title}</option>)}
            </select>
            <button className="btn primary sm" onClick={() => void run(async () => { await invoke('bookmarks:update', editing); setEditing(null); })}>Save</button>
            <button className="btn sm" onClick={() => setEditing(null)}>Cancel</button>
          </div>
        ) : (
          <div key={b.id} className="row" style={{ padding: '7px 0', borderBottom: '1px solid var(--border)' }}>
            {b.url === null ? <IconFolder size={20} /> : <SiteAvatar host={hostOf(b.url)} size={22} />}
            {b.url === null
              ? <button className="btn ghost grow" style={{ justifyContent: 'flex-start' }} onClick={() => setFolder(b.id)}>{b.title}</button>
              : <a className="grow" href={b.url} style={{ color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                  onClick={(e) => { e.preventDefault(); void invoke('open:url', b.url); }}>{b.title}<span className="faint" style={{ marginLeft: 8, fontSize: 12.5 }}>{hostOf(b.url)}</span></a>}
            <button className="btn sm" onClick={() => setEditing(b)}>Edit</button>
            <ConfirmButton label="Delete" confirmLabel={b.url === null ? 'Delete folder?' : 'Delete?'} className="btn sm danger"
              onConfirm={() => run(() => invoke('bookmarks:delete', b.id))} />
          </div>
        ))}
      </div>
    </>
  );
}

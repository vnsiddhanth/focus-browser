import { useEffect } from 'react';
import type { DownloadItem } from '../../../shared/model';
import { invoke, on } from '../../lib/api';
import { formatBytes, formatDateTime } from '../../lib/format';
import { IconDownload } from '../../lib/icons';
import { Empty, PageHead, useLoad } from '../components';

export function DownloadsPage() {
  const { data, setData } = useLoad<DownloadItem[]>('downloads:list');
  useEffect(() => on<DownloadItem[]>('downloads', setData), [setData]);
  const act = (id: string, action: string) => void invoke('download:action', { id, action });

  return (
    <>
      <PageHead title="Downloads" subtitle="Files are saved to your Downloads folder." />
      <div className="card">
        {!data?.length && <Empty title="No downloads this session" />}
        {data?.map((d) => {
          const pct = d.totalBytes > 0 ? Math.min(100, (d.receivedBytes / d.totalBytes) * 100) : 0;
          return (
            <div key={d.id} className="row" style={{ padding: '10px 0', borderBottom: '1px solid var(--border)', alignItems: 'flex-start' }}>
              <IconDownload size={20} />
              <div className="grow stack" style={{ gap: 4 }}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.filename}</strong>
                  <span className="faint" style={{ fontSize: 12 }}>{formatDateTime(d.startedAt)}</span>
                </div>
                {d.url && <span className="faint" style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.url}</span>}
                {(d.state === 'progressing' || d.state === 'paused') && (
                  <>
                    <div className="bar-track"><div className="bar-fill" style={{ width: `${pct}%` }} /></div>
                    <span className="faint num" style={{ fontSize: 12 }}>
                      {formatBytes(d.receivedBytes)}{d.totalBytes > 0 && ` of ${formatBytes(d.totalBytes)}`}{d.state === 'paused' && ' · Paused'}
                    </span>
                  </>
                )}
                {d.state === 'completed' && <span className="faint" style={{ fontSize: 12 }}>{formatBytes(d.receivedBytes)} · Completed</span>}
                {d.state === 'cancelled' && <span className="tag">Cancelled</span>}
                {d.state === 'interrupted' && <span className="tag bad">Failed</span>}
              </div>
              <div className="row">
                {d.state === 'progressing' && <button className="btn sm" onClick={() => act(d.id, 'pause')}>Pause</button>}
                {d.state === 'paused' && <button className="btn sm" onClick={() => act(d.id, 'resume')}>Resume</button>}
                {(d.state === 'progressing' || d.state === 'paused') && <button className="btn sm danger" onClick={() => act(d.id, 'cancel')}>Cancel</button>}
                {d.state === 'completed' && <button className="btn sm" onClick={() => act(d.id, 'open')}>Open</button>}
                {d.state === 'completed' && <button className="btn sm" onClick={() => act(d.id, 'show')}>Show in folder</button>}
                {d.state !== 'progressing' && d.state !== 'paused' && <button className="btn sm ghost" onClick={() => act(d.id, 'remove')}>Remove</button>}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

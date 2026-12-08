import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CloudUpload, TriangleAlert, WifiOff, RefreshCw, X } from 'lucide-react';
import { useQueue, flush } from '../lib/offline';
import { useOnline } from '../lib/hooks';
import { Modal, Button, cx } from './ui';

const show = (v: unknown) => (v === null || v === undefined || v === '' ? 'empty' : Array.isArray(v) ? v.join(', ') || 'none' : String(v).slice(0, 60));

/** Header indicator for connectivity and for task changes that have not reached the server (or could not be applied). */
export default function SyncStatus() {
  const online = useOnline();
  const { ops, problems, flushing, dismiss } = useQueue();
  const [open, setOpen] = useState(false);
  return (
    <>
      {(!online || ops.length > 0) && (
        <button
          onClick={() => setOpen(true)}
          className={cx('chip !h-7 gap-1.5 !px-2.5 transition-colors animate-pop', online ? '!bg-accent/10 !text-accent' : '!bg-warn/10 !text-warn')}
          data-testid="task-sync"
        >
          {!online ? (
            <WifiOff className="h-3.5 w-3.5" aria-hidden />
          ) : flushing ? (
            <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden />
          ) : (
            <CloudUpload className="h-3.5 w-3.5" aria-hidden />
          )}
          {!online ? 'Offline' : 'Syncing'}
          {ops.length > 0 && <span aria-label={`${ops.length} changes waiting`}>· {ops.length}</span>}
        </button>
      )}
      {problems.length > 0 && (
        <button onClick={() => setOpen(true)} className="chip !h-7 gap-1.5 !px-2.5 !bg-danger/10 !text-danger animate-pop">
          <TriangleAlert className="h-3.5 w-3.5" aria-hidden />
          {problems.length} to review
        </button>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="Task sync">
        {!ops.length && !problems.length && (
          <p className="text-muted">
            {online ? 'Everything is saved on the server.' : 'You are offline. Task changes you make now are stored on this device and sent when you reconnect.'}
          </p>
        )}
        {ops.length > 0 && (
          <>
            <p className="label">Waiting to be sent</p>
            <ul className="mb-3 divide-y divide-border">
              {ops.map((o) => (
                <li key={o.id} className="py-1.5 flex justify-between gap-2">
                  <span className="truncate">{o.label}</span>
                  <span className="chip">{o.kind === 'create' ? 'new task' : Object.keys(o.patch).join(', ')}</span>
                </li>
              ))}
            </ul>
            <Button disabled={!online} loading={flushing} onClick={() => void flush()}>
              Send now
            </Button>
          </>
        )}
        {problems.length > 0 && (
          <ul className="mt-3 space-y-2" aria-label="Changes to review">
            {problems.map((p) => (
              <li key={p.id} className="card p-3">
                <div className="flex justify-between gap-2">
                  <p className="font-medium">{p.label}</p>
                  <button className="btn-ghost h-6 w-6 px-0" aria-label="Dismiss" onClick={() => dismiss(p.id)}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                {p.error && <p className="text-sm text-danger">Could not be applied: {p.error}</p>}
                {p.conflicts?.map((c) => (
                  <p key={c.field} className="text-sm text-muted">
                    Someone else changed <b className="text-fg">{c.field}</b> to “{show(c.theirs)}”, so your value “{show(c.mine)}” was not applied.
                  </p>
                ))}
                {p.taskId && (
                  <Link className="text-sm text-accent underline" to={`/w/${p.wid}`} onClick={() => setOpen(false)}>
                    Open workspace
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </>
  );
}

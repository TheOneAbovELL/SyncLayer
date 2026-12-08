import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Paperclip, Download, Trash2, FileText, Image as ImageIcon } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { errMsg, toast, useAuth } from '../lib/store';
import { downloadFile, formatBytes, useBlobUrl } from '../lib/media';
import { can, type WorkspaceRole } from '@synclayer/shared';
import { Button, Confirm } from './ui';

interface FileRow {
  _id: string;
  name: string;
  mime: string;
  size: number;
  uploader?: { _id: string; name: string };
  createdAt: string;
}
const ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,application/pdf,text/plain';
// Matches the server's MAX_UPLOAD_BYTES; hosted builds set it lower (see scripts/vercel-build.mjs).
const MAX_MB = Number(import.meta.env.VITE_MAX_UPLOAD_MB ?? 10);

/** Uploads one file with the real multipart API and surfaces the server's validation errors (type, size, quota). */
export async function uploadFile(wid: string, file: File, target?: { type: 'task' | 'document'; id: string }) {
  // checked here too: some hosts reject an oversized request before the server can explain why
  if (file.size > MAX_MB * 1024 * 1024) throw new ApiError(413, 'too_large', `Files can be at most ${MAX_MB} MB`);
  const form = new FormData();
  if (target) {
    form.set('targetType', target.type);
    form.set('targetId', target.id);
  }
  form.set('file', file);
  return (await api(`/workspaces/${wid}/files`, { method: 'POST', form })).file as { id: string; name: string; mime: string; size: number };
}

function Thumb({ wid, f }: { wid: string; f: FileRow }) {
  const img = useBlobUrl(f.mime.startsWith('image/') ? `/workspaces/${wid}/files/${f._id}` : null);
  return img.url ? (
    <img src={img.url} alt="" className="h-9 w-9 rounded object-cover" />
  ) : (
    <span className="h-9 w-9 grid place-items-center rounded bg-subtle text-muted">
      {f.mime.startsWith('image/') ? <ImageIcon className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
    </span>
  );
}

export function Attachments({ wid, taskId, role }: { wid: string; taskId: string; role: WorkspaceRole }) {
  const me = useAuth((s) => s.user)!;
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState<FileRow | null>(null);
  const key = ['files', taskId];
  const canUpload = can(role, 'file.upload');
  const q = useQuery({ queryKey: key, queryFn: async () => (await api(`/workspaces/${wid}/files?targetType=task&targetId=${taskId}`)).files as FileRow[] });
  const onPick = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      for (const f of Array.from(files)) await uploadFile(wid, f, { type: 'task', id: taskId });
      qc.invalidateQueries({ queryKey: key });
      toast('File uploaded');
    } catch (e) {
      toast(e instanceof ApiError && e.status === 413 ? `${errMsg(e)}` : errMsg(e), 'err');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  return (
    <section aria-label="Attachments">
      <div className="flex items-center justify-between">
        <h3 className="label !mb-0">Attachments{q.data?.length ? ` (${q.data.length})` : ''}</h3>
        {canUpload && (
          <>
            <input ref={input} type="file" accept={ACCEPT} multiple hidden aria-label="Upload attachment" onChange={(e) => onPick(e.target.files)} />
            <Button loading={busy} onClick={() => input.current?.click()}>
              <Paperclip className="h-4 w-4" />
              Attach
            </Button>
          </>
        )}
      </div>
      {q.isLoading ? (
        <p className="text-sm text-muted mt-2">Loading…</p>
      ) : q.error ? (
        <p role="alert" className="text-sm text-danger mt-2">
          {errMsg(q.error)}
        </p>
      ) : q.data?.length ? (
        <ul className="mt-2 space-y-1">
          {q.data.map((f) => (
            <li key={f._id} className="flex items-center gap-2 text-sm">
              <Thumb wid={wid} f={f} />
              <div className="min-w-0 flex-1">
                <p className="truncate">{f.name}</p>
                <p className="text-xs text-muted">
                  {formatBytes(f.size)}
                  {f.uploader ? ` · ${f.uploader.name}` : ''}
                </p>
              </div>
              <button
                className="btn-ghost px-2"
                aria-label={`Download ${f.name}`}
                onClick={() => downloadFile(`/workspaces/${wid}/files/${f._id}?download=true`, f.name).catch((e) => toast(errMsg(e), 'err'))}
              >
                <Download className="h-4 w-4" />
              </button>
              {(f.uploader?._id === me.id || can(role, 'members.manage')) && (
                <button className="btn-ghost px-2 hover:text-danger" aria-label={`Delete ${f.name}`} onClick={() => setDel(f)}>
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted mt-2">No attachments. PNG, JPEG, GIF, WebP, PDF or plain text, up to {MAX_MB} MB.</p>
      )}
      <Confirm
        open={!!del}
        danger
        onClose={() => setDel(null)}
        title="Delete attachment"
        message={`"${del?.name}" will be permanently deleted.`}
        confirmLabel="Delete"
        onConfirm={async () => {
          await api(`/workspaces/${wid}/files/${del!._id}`, { method: 'DELETE' });
          qc.invalidateQueries({ queryKey: key });
          toast('Attachment deleted');
        }}
      />
    </section>
  );
}

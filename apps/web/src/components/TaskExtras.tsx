// Task drawer sections: labels, subtasks and linked documents.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAutoAnimate } from '@formkit/auto-animate/react';
import { FileText, Plus, X } from 'lucide-react';
import { api } from '../lib/api';
import { errMsg, toast } from '../lib/store';
import { createTask } from '../lib/offline';
import { Button, cx } from './ui';

const HUES = ['262 70% 55%', '205 80% 40%', '160 70% 28%', '25 85% 38%', '335 70% 48%', '45 90% 30%'];
const hue = (s: string) => HUES[[...s].reduce((a, c) => a + c.charCodeAt(0), 0) % HUES.length];

export function LabelChip({ name, onRemove }: { name: string; onRemove?: () => void }) {
  return (
    <span className="chip gap-1" style={{ background: `hsl(${hue(name)} / .14)`, color: 'rgb(var(--fg))' }}>
      <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: `hsl(${hue(name)})` }} />
      {name}
      {onRemove && (
        <button type="button" aria-label={`Remove label ${name}`} onClick={onRemove} className="opacity-70 hover:opacity-100">
          <X className="h-3 w-3" />
        </button>
      )}
    </span>
  );
}

export function Labels({ value, canWrite, onChange }: { value: string[]; canWrite: boolean; onChange: (labels: string[]) => void }) {
  const [draft, setDraft] = useState('');
  const [ref] = useAutoAnimate();
  const add = () => {
    const name = draft.trim().toLowerCase().slice(0, 30);
    if (name && !value.includes(name) && value.length < 20) onChange([...value, name]);
    setDraft('');
  };
  return (
    <section>
      <h3 className="label">Labels</h3>
      <div ref={ref} className="flex flex-wrap gap-1.5 items-center">
        {value.map((l) => (
          <LabelChip key={l} name={l} onRemove={canWrite ? () => onChange(value.filter((x) => x !== l)) : undefined} />
        ))}
        {canWrite && (
          <input
            aria-label="Add label"
            className="input !h-7 !w-32 !text-xs"
            placeholder="Add label…"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                add();
              }
            }}
            onBlur={add}
          />
        )}
        {!canWrite && !value.length && <span className="text-sm text-muted">None</span>}
      </div>
    </section>
  );
}

export interface SubtaskRow {
  _id: string;
  title: string;
  status: string;
  version: number;
}
export function Subtasks({
  wid,
  pid,
  parentId,
  items,
  canWrite,
  toggle,
  onAdded,
}: {
  wid: string;
  pid: string;
  parentId: string;
  items: SubtaskRow[];
  canWrite: boolean;
  toggle: (t: SubtaskRow, done: boolean) => void;
  onAdded: () => void;
}) {
  const [title, setTitle] = useState('');
  const [ref] = useAutoAnimate();
  const done = items.filter((i) => i.status === 'done').length;
  const add = async () => {
    if (!title.trim()) return;
    try {
      await createTask(wid, pid, { title: title.trim(), parent: parentId });
      setTitle('');
      onAdded();
    } catch (e) {
      toast(errMsg(e), 'err');
    }
  };
  return (
    <section>
      <h3 className="label">Subtasks {items.length > 0 && `· ${done}/${items.length}`}</h3>
      {items.length > 0 && (
        <div className="h-1.5 rounded-full bg-subtle overflow-hidden mb-2" aria-hidden>
          <div className="h-full bg-success transition-all duration-500 ease-out" style={{ width: `${(done / items.length) * 100}%` }} />
        </div>
      )}
      <ul ref={ref}>
        {items.map((s) => (
          <li key={s._id}>
            <label className="flex items-center gap-2 py-1 text-sm cursor-pointer">
              <input
                type="checkbox"
                className="h-4 w-4 accent-[rgb(var(--accent))]"
                checked={s.status === 'done'}
                disabled={!canWrite}
                onChange={(e) => toggle(s, e.target.checked)}
              />
              <span className={cx('transition-colors', s.status === 'done' && 'line-through text-muted')}>{s.title}</span>
            </label>
          </li>
        ))}
      </ul>
      {canWrite && (
        <div className="flex gap-2 mt-1">
          <input
            aria-label="New subtask"
            className="input"
            placeholder="Add a subtask…"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void add()}
          />
          <Button disabled={!title.trim()} onClick={add} aria-label="Add subtask">
            <Plus className="h-4 w-4" />
          </Button>
        </div>
      )}
    </section>
  );
}

export function LinkedDocuments({
  wid,
  taskId,
  documents,
  canWrite,
  onChange,
}: {
  wid: string;
  taskId: string;
  documents: { _id: string; title: string }[];
  canWrite: boolean;
  onChange: () => void;
}) {
  const [ref] = useAutoAnimate();
  const all = useQuery({
    queryKey: ['docs', wid],
    queryFn: async () => (await api(`/workspaces/${wid}/documents`)).documents as { _id: string; title: string }[],
    enabled: canWrite,
  });
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      onChange();
    } catch (e) {
      toast(errMsg(e), 'err');
    }
  };
  return (
    <section>
      <h3 className="label">Linked documents</h3>
      <ul ref={ref}>
        {documents.map((d) => (
          <li key={d._id} className="flex items-center gap-2 py-1 text-sm">
            <FileText className="h-4 w-4 text-muted" aria-hidden />
            <Link to={`/w/${wid}/d/${d._id}`} className="flex-1 truncate hover:text-accent">
              {d.title}
            </Link>
            {canWrite && (
              <button
                className="text-muted hover:text-danger"
                aria-label={`Unlink ${d.title}`}
                onClick={() => run(() => api(`/workspaces/${wid}/tasks/${taskId}/links/${d._id}`, { method: 'DELETE' }))}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {canWrite && (
        <select
          aria-label="Link a document"
          className="input mt-1"
          value=""
          onChange={(e) => e.target.value && void run(() => api(`/workspaces/${wid}/tasks/${taskId}/links`, { method: 'POST', body: { documentId: e.target.value } }))}
        >
          <option value="">Link a document…</option>
          {all.data
            ?.filter((d) => !documents.some((x) => x._id === d._id))
            .map((d) => (
              <option key={d._id} value={d._id}>
                {d.title}
              </option>
            ))}
        </select>
      )}
    </section>
  );
}

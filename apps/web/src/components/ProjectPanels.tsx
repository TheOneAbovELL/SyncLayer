import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Flag, Plus, Trash2, Lock, Globe, Check } from 'lucide-react';
import { PROJECT_ROLES, can, type WorkspaceRole } from '@synclayer/shared';
import { api } from '../lib/api';
import { errMsg, toast } from '../lib/store';
import { fmtDate } from '../lib/hooks';
import { Avatar, Badge, Button, Confirm, Empty, ErrorState, Field, Modal, Spinner, cx } from './ui';

type Member = { userId: string; name: string; email?: string; role?: string; hasAvatar?: boolean };
interface MS {
  _id: string;
  name: string;
  description?: string;
  dueDate?: string;
  completed: boolean;
  total: number;
  done: number;
}

export function Milestones({ wid, pid, role, level }: { wid: string; pid: string; role: WorkspaceRole; level: string }) {
  const qc = useQueryClient();
  const key = ['milestones', pid];
  const canEdit = can(role, 'task.write') && (level === 'edit' || level === 'manage');
  const canDelete = level === 'manage';
  const q = useQuery({ queryKey: key, queryFn: async () => (await api(`/workspaces/${wid}/projects/${pid}/milestones`)).milestones as MS[] });
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: '', dueDate: '', description: '' });
  const [del, setDel] = useState<MS | null>(null);
  const done = () => {
    qc.invalidateQueries({ queryKey: key });
    qc.invalidateQueries({ queryKey: ['tasks', pid] });
  };
  const create = useMutation({
    mutationFn: () =>
      api(`/workspaces/${wid}/projects/${pid}/milestones`, { method: 'POST', body: { name: f.name, description: f.description || undefined, dueDate: f.dueDate || null } }),
    onSuccess: () => {
      setOpen(false);
      setF({ name: '', dueDate: '', description: '' });
      done();
      toast('Milestone created');
    },
    onError: (e) => toast(errMsg(e), 'err'),
  });
  const toggle = async (m: MS) => {
    try {
      await api(`/workspaces/${wid}/projects/${pid}/milestones/${m._id}`, { method: 'PATCH', body: { completed: !m.completed } });
      done();
    } catch (e) {
      toast(errMsg(e), 'err');
    }
  };
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} retry={() => q.refetch()} />;
  return (
    <div className="max-w-3xl space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted">Group tasks into delivery targets and track their progress.</p>
        {canEdit && (
          <Button variant="primary" onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" />
            Milestone
          </Button>
        )}
      </div>
      {q.data?.length ? (
        <ul className="space-y-2">
          {q.data.map((m) => {
            const pct = m.total ? Math.round((m.done / m.total) * 100) : 0;
            const late = !m.completed && m.dueDate && new Date(m.dueDate) < new Date();
            return (
              <li key={m._id} className="card p-4">
                <div className="flex items-start gap-3">
                  <Flag className={cx('h-4 w-4 mt-1', m.completed ? 'text-success' : 'text-accent')} />
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className={cx('font-medium', m.completed && 'line-through text-muted')}>{m.name}</h3>
                      {m.completed && <Badge tone="success">Completed</Badge>}
                      {late && <Badge tone="danger">Overdue</Badge>}
                      <span className="text-xs text-muted">{m.dueDate ? `Due ${fmtDate(m.dueDate)}` : 'No due date'}</span>
                    </div>
                    {m.description && <p className="text-sm text-muted mt-1">{m.description}</p>}
                    <div className="mt-2 flex items-center gap-2">
                      <div
                        className="h-2 flex-1 rounded-full bg-subtle overflow-hidden"
                        role="progressbar"
                        aria-label={`${m.name} progress`}
                        aria-valuenow={pct}
                        aria-valuemin={0}
                        aria-valuemax={100}
                      >
                        <div className="h-full bg-accent transition-all" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="text-xs text-muted tabular-nums">
                        {m.done}/{m.total} tasks
                      </span>
                    </div>
                  </div>
                  {canEdit && (
                    <Button variant="ghost" onClick={() => toggle(m)} aria-label={m.completed ? `Reopen ${m.name}` : `Complete ${m.name}`}>
                      <Check className="h-4 w-4" />
                      {m.completed ? 'Reopen' : 'Complete'}
                    </Button>
                  )}
                  {canDelete && (
                    <button className="btn-ghost px-2 hover:text-danger" aria-label={`Delete ${m.name}`} onClick={() => setDel(m)}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty
          icon={<Flag className="h-5 w-5" />}
          title="No milestones yet"
          hint="Create a milestone, then assign tasks to it from the task panel."
          action={
            canEdit ? (
              <Button variant="primary" onClick={() => setOpen(true)}>
                Create milestone
              </Button>
            ) : undefined
          }
        />
      )}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="New milestone"
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" loading={create.isPending} disabled={!f.name.trim()} onClick={() => create.mutate()}>
              Create
            </Button>
          </>
        }
      >
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (f.name.trim()) create.mutate();
          }}
        >
          <Field label="Name">
            <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field label="Due date">
            <input className="input" type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
          </Field>
          <Field label="Description (optional)">
            <textarea className="input h-20 py-2" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
          </Field>
        </form>
      </Modal>
      <Confirm
        open={!!del}
        danger
        onClose={() => setDel(null)}
        title="Delete milestone"
        message={`"${del?.name}" will be deleted. Its tasks are kept and become unassigned from any milestone.`}
        confirmLabel="Delete"
        onConfirm={async () => {
          await api(`/workspaces/${wid}/projects/${pid}/milestones/${del!._id}`, { method: 'DELETE' });
          done();
          toast('Milestone deleted');
        }}
      />
    </div>
  );
}

const ROLE_HELP: Record<string, string> = { manager: 'Manage project settings, members and milestones', editor: 'Create and edit tasks', viewer: 'Read-only' };
export function ProjectAccess({
  wid,
  pid,
  role,
  level,
  workspaceMembers,
  visibility,
}: {
  wid: string;
  pid: string;
  role: WorkspaceRole;
  level: string;
  workspaceMembers: Member[];
  visibility: string;
}) {
  const qc = useQueryClient();
  const key = ['pmembers', pid];
  const canManage = level === 'manage' && can(role, 'project.manage');
  const [uid, setUid] = useState('');
  const [r, setR] = useState<string>('editor');
  const q = useQuery({
    queryKey: key,
    queryFn: async () => (await api(`/workspaces/${wid}/projects/${pid}/members`)).members as { user: { _id: string; name: string; email: string }; role: string }[],
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: key });
    qc.invalidateQueries({ queryKey: ['project', pid] });
    qc.invalidateQueries({ queryKey: ['projects'] });
  };
  const act = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      refresh();
      toast(msg);
    } catch (e) {
      toast(errMsg(e), 'err');
    }
  };
  const explicit = new Set((q.data ?? []).map((m) => m.user._id));
  return (
    <div className="max-w-3xl space-y-4">
      <section className="card p-4">
        <div className="flex items-center gap-2 mb-1">
          {visibility === 'private' ? <Lock className="h-4 w-4" /> : <Globe className="h-4 w-4" />}
          <h2 className="font-semibold">Visibility</h2>
        </div>
        <p className="text-sm text-muted mb-3">
          {visibility === 'private'
            ? 'Private: only the people listed below and workspace owners/admins can see this project, its tasks and its documents.'
            : 'Workspace: everyone in the workspace can see this project. Roles below can restrict or elevate individual people.'}
        </p>
        {canManage && (
          <Field label="Who can see this project">
            <select
              className="input !w-64"
              value={visibility}
              onChange={(e) => act(() => api(`/workspaces/${wid}/projects/${pid}`, { method: 'PATCH', body: { visibility: e.target.value } }), 'Visibility updated')}
            >
              <option value="workspace">Everyone in the workspace</option>
              <option value="private">Only invited people</option>
            </select>
          </Field>
        )}
      </section>
      <section className="card p-4">
        <h2 className="font-semibold mb-2">Project members</h2>
        {q.isLoading ? (
          <Spinner />
        ) : q.error ? (
          <ErrorState error={q.error} retry={() => q.refetch()} />
        ) : q.data?.length ? (
          <ul className="divide-y divide-border">
            {q.data.map((m) => (
              <li key={m.user._id} className="flex items-center gap-3 py-2">
                <Avatar name={m.user.name} userId={m.user._id} hasAvatar={workspaceMembers.find((w) => w.userId === m.user._id)?.hasAvatar} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{m.user.name}</p>
                  <p className="text-xs text-muted truncate">{m.user.email}</p>
                </div>
                {canManage ? (
                  <select
                    aria-label={`Role of ${m.user.name}`}
                    className="input !w-32"
                    value={m.role}
                    onChange={(e) =>
                      act(() => api(`/workspaces/${wid}/projects/${pid}/members`, { method: 'PUT', body: { user: m.user._id, role: e.target.value } }), 'Role updated')
                    }
                  >
                    {PROJECT_ROLES.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                ) : (
                  <Badge>{m.role}</Badge>
                )}
                {canManage && (
                  <button
                    className="btn-ghost px-2 hover:text-danger"
                    aria-label={`Remove ${m.user.name}`}
                    onClick={() => act(() => api(`/workspaces/${wid}/projects/${pid}/members/${m.user._id}`, { method: 'DELETE' }), 'Member removed')}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No explicit project members. Access follows each person's workspace role.</p>
        )}
        {canManage && (
          <div className="mt-3 flex flex-wrap gap-2 items-end">
            <div className="flex-1 min-w-40">
              <Field label="Add person">
                <select aria-label="Add person" className="input" value={uid} onChange={(e) => setUid(e.target.value)}>
                  <option value="">Choose…</option>
                  {workspaceMembers
                    .filter((m) => !explicit.has(m.userId))
                    .map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.name}
                      </option>
                    ))}
                </select>
              </Field>
            </div>
            <Field label="Role">
              <select aria-label="New member role" className="input !w-32" value={r} onChange={(e) => setR(e.target.value)}>
                {PROJECT_ROLES.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </Field>
            <Button
              variant="primary"
              disabled={!uid}
              onClick={() =>
                act(async () => {
                  await api(`/workspaces/${wid}/projects/${pid}/members`, { method: 'PUT', body: { user: uid, role: r } });
                  setUid('');
                }, 'Member added')
              }
            >
              Add
            </Button>
          </div>
        )}
        <p className="text-xs text-muted mt-3">{PROJECT_ROLES.map((x) => `${x}: ${ROLE_HELP[x]}`).join(' · ')}. Writing also requires a workspace role that allows it.</p>
      </section>
    </div>
  );
}

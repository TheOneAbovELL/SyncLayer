import { Component, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity as ActivityIcon, Bell, Search as SearchIcon, Users, CloudOff, GitMerge, History, KanbanSquare, Trash2, ShieldCheck, Command } from 'lucide-react';
import { api } from '../lib/api';
import { errMsg, toast, useAuth, setTheme } from '../lib/store';
import { ago, useMembers, useWorkspace } from '../lib/hooks';
import { useRole } from './work';
import { Avatar, Badge, Button, Confirm, Empty, ErrorState, Field, Modal, Spinner, cx } from '../components/ui';
import { Logo } from './auth';
import { TwoFactor } from '../components/TwoFactor';
import { can, type WorkspaceRole } from '@synclayer/shared';

export function Landing() {
  const feats = [
    [CloudOff, 'Offline-first', 'Documents and tasks keep working without a network and sync when you return.'],
    [GitMerge, 'Honest merging', 'Documents merge automatically. A real task conflict is shown to you, never guessed.'],
    [History, 'Nothing is lost', 'Version history for documents and a 30-day trash for anything deleted.'],
    [KanbanSquare, 'Plan and write together', 'Turn a sentence into a task; boards, timeline and calendar stay linked to your docs.'],
    [ShieldCheck, 'Secure by default', 'Server-enforced roles, private projects, rotating sessions and two-factor sign-in.'],
    [Command, 'Built for the keyboard', 'Ctrl K jumps anywhere. Every board move works without a mouse.'],
  ] as const;
  const steps = [
    ['1', 'Saved on this device', 'Every keystroke is stored locally first, so a dropped connection costs nothing.'],
    ['2', 'Sent when possible', 'Only what the server is missing is transferred when you reconnect.'],
    ['3', 'Confirmed by the server', 'You see “Synced” only after the change is durably written.'],
  ];
  return (
    <div className="min-h-full relative overflow-x-hidden">
      <span aria-hidden className="aurora bg-accent h-[28rem] w-[28rem] -top-40 left-[8%] animate-drift" />
      <span aria-hidden className="aurora bg-accent-2 h-[24rem] w-[24rem] top-24 right-[4%] animate-drift" style={{ animationDelay: '-7s' }} />
      <header className="relative max-w-6xl mx-auto flex items-center justify-between p-4">
        <Logo />
        <div className="flex gap-2">
          <Link to="/login" className="btn-ghost !text-fg">
            Sign in
          </Link>
          <Link to="/register" className="btn-primary">
            Get started
          </Link>
        </div>
      </header>
      <main className="relative max-w-6xl mx-auto px-4 pt-12 md:pt-20 pb-16">
        <div className="grid lg:grid-cols-[1.05fr_1fr] gap-12 items-center">
          <div className="stagger">
            <span className="chip !bg-surface !text-fg border border-accent/40 !h-7 !px-3">Offline-first · Real-time · Conflict-safe</span>
            <h1 className="text-4xl md:text-6xl font-bold tracking-tight mt-5 leading-[1.05]">
              Collaborate reliably, <span className="gradient-text">connected or not.</span>
            </h1>
            <p className="text-muted text-lg mt-5 max-w-xl">SyncLayer brings documents, projects and tasks into one workspace that keeps working when your connection does not.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/register" className="btn-primary h-11 px-6 text-[15px]">
                Create a workspace
              </Link>
              <Link to="/login" className="btn-secondary h-11 px-6 text-[15px]">
                Sign in
              </Link>
            </div>
            <p className="text-sm text-muted mt-3">A ready-made sample workspace is one click away after sign-up.</p>
          </div>
          {/* Illustration of the editor and board (decorative) */}
          <div aria-hidden className="relative hidden sm:block">
            <div className="card shadow-pop p-5 rounded-2xl animate-float">
              <div className="flex items-center justify-between mb-4">
                <div className="flex -space-x-1.5">
                  <Avatar name="Ana" size={26} color="hsl(250 60% 52%)" />
                  <Avatar name="Ben" size={26} color="hsl(160 55% 30%)" />
                </div>
                <span className="chip !bg-success/10 !text-success gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-success animate-pulse-dot" />
                  Synced
                </span>
              </div>
              <p className="font-semibold text-lg">Launch plan</p>
              <div className="mt-3 space-y-2 text-sm text-muted">
                <p>
                  Ship the beta to the first twenty teams
                  <span className="inline-block w-0.5 h-4 align-middle ml-0.5 bg-[hsl(250_60%_52%)] animate-pulse-dot" />
                </p>
                <p>Collect feedback during week one.</p>
                <p className="rounded bg-[hsl(160_55%_40%/.14)] px-1 -mx-1">Written offline by Ben, merged on reconnect.</p>
              </div>
              <div className="grid grid-cols-3 gap-2 mt-5">
                {['To do', 'In progress', 'Done'].map((c, i) => (
                  <div key={c} className="rounded-xl bg-subtle p-2">
                    <p className="text-[11px] font-semibold text-muted mb-1.5">{c}</p>
                    {Array.from({ length: 3 - i }).map((_, j) => (
                      <div key={j} className="h-6 rounded-lg bg-surface border border-border mb-1.5 shadow-card" />
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4 mt-20 stagger">
          {feats.map(([I, t, d]) => (
            <div key={t} className="card card-hover p-6 rounded-xl">
              <span className="h-10 w-10 grid place-items-center rounded-xl bg-accent/10 text-accent mb-4">
                <I className="h-5 w-5" />
              </span>
              <h2 className="font-semibold text-base">{t}</h2>
              <p className="text-muted mt-1">{d}</p>
            </div>
          ))}
        </div>
        <section aria-labelledby="how" className="mt-20">
          <h2 id="how" className="text-2xl font-semibold text-center">
            You always know where your work is
          </h2>
          <ol className="grid md:grid-cols-3 gap-4 mt-8">
            {steps.map(([n, t, d]) => (
              <li key={n} className="card p-6 rounded-xl">
                <span className="brand-mark h-8 w-8 text-sm">{n}</span>
                <h3 className="font-semibold mt-3">{t}</h3>
                <p className="text-muted mt-1">{d}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>
      <footer className="relative border-t border-border">
        <div className="max-w-6xl mx-auto px-4 py-6 text-sm text-muted flex flex-wrap justify-between gap-2">
          <span>SyncLayer</span>
          <span>React · Node.js · MongoDB · Redis · Yjs</span>
        </div>
      </footer>
    </div>
  );
}

export function NotFound() {
  return (
    <div className="min-h-full grid place-items-center p-6">
      <Empty
        title="Page not found"
        hint="The page you're looking for doesn't exist or has moved."
        action={
          <Link to="/workspaces" className="btn-primary">
            Go to workspaces
          </Link>
        }
      />
    </div>
  );
}
export class ErrorBoundary extends Component<{ children: ReactNode }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) {
    return { err };
  }
  render() {
    return this.state.err ? (
      <div className="min-h-full grid place-items-center p-6">
        <div className="card p-8 text-center max-w-md">
          <h1 className="font-semibold text-lg">Something went wrong</h1>
          <p className="text-muted mt-2 text-sm">The page hit an unexpected error. Your offline document edits are safe on this device.</p>
          <Button
            variant="primary"
            className="mt-4"
            onClick={() => {
              this.setState({ err: null });
              location.assign('/workspaces');
            }}
          >
            Reload app
          </Button>
        </div>
      </div>
    ) : (
      this.props.children
    );
  }
}

export function Members() {
  const { workspaceId = '' } = useParams();
  const qc = useQueryClient();
  const role = useRole(workspaceId);
  const me = useAuth((s) => s.user)!;
  const m = useMembers(workspaceId);
  const [show, setShow] = useState(false);
  const [f, setF] = useState({ email: '', role: 'member' });
  const [rm, setRm] = useState<string | null>(null);
  const [tr, setTr] = useState<string | null>(null);
  const inv = useQuery({
    queryKey: ['invites', workspaceId],
    enabled: can(role, 'members.manage'),
    queryFn: async () => (await api(`/workspaces/${workspaceId}/invitations`)).invitations as any[],
  });
  const act = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      qc.invalidateQueries();
      toast(msg);
    } catch (e) {
      toast(errMsg(e), 'err');
    }
  };
  const mgr = can(role, 'members.manage');
  return (
    <div className="p-4 md:p-6 max-w-3xl mx-auto">
      <div className="flex justify-between items-center mb-4">
        <h1 className="page-title">Members</h1>
        {mgr && (
          <Button variant="primary" onClick={() => setShow(true)}>
            Invite
          </Button>
        )}
      </div>
      {m.isLoading ? (
        <Spinner />
      ) : m.error ? (
        <ErrorState error={m.error} />
      ) : (
        <div className="card divide-y divide-border">
          {m.data?.map((u) => (
            <div key={u.userId} className="flex items-center gap-3 p-3">
              <Avatar name={u.name} userId={u.userId} hasAvatar={u.hasAvatar} />
              <div className="flex-1 min-w-0">
                <p className="font-medium truncate">
                  {u.name}
                  {u.userId === me.id && ' (you)'}
                </p>
                <p className="text-xs text-muted truncate">{u.email}</p>
              </div>
              {mgr && u.role !== 'owner' && u.userId !== me.id ? (
                <select
                  aria-label={`Role for ${u.name}`}
                  className="input !w-32"
                  value={u.role}
                  onChange={(e) => act(() => api(`/workspaces/${workspaceId}/members/${u.userId}`, { method: 'PATCH', body: { role: e.target.value } }), 'Role updated')}
                >
                  {(['admin', 'manager', 'member', 'guest'] as WorkspaceRole[]).map((r) => (
                    <option key={r} disabled={r === 'admin' && role !== 'owner'}>
                      {r}
                    </option>
                  ))}
                </select>
              ) : (
                <Badge>{u.role}</Badge>
              )}
              {role === 'owner' && u.userId !== me.id && (
                <Button variant="ghost" onClick={() => setTr(u.userId)}>
                  Make owner
                </Button>
              )}
              {mgr && u.role !== 'owner' && u.userId !== me.id && (
                <button aria-label={`Remove ${u.name}`} className="text-muted hover:text-danger p-1" onClick={() => setRm(u.userId)}>
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {mgr && !!inv.data?.length && (
        <section className="mt-6">
          <h2 className="font-semibold mb-2">Pending invitations</h2>
          <div className="card divide-y divide-border">
            {inv.data.map((i) => (
              <div key={i._id} className="flex items-center justify-between p-3">
                <span>
                  {i.email} <Badge>{i.role}</Badge>
                </span>
                <button
                  className="text-xs text-danger"
                  onClick={() => act(() => api(`/workspaces/${workspaceId}/invitations/${i._id}`, { method: 'DELETE' }), 'Invitation revoked')}
                >
                  Revoke
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
      <Modal
        open={show}
        onClose={() => setShow(false)}
        title="Invite a teammate"
        footer={
          <>
            <Button onClick={() => setShow(false)}>Cancel</Button>
            <Button
              variant="primary"
              disabled={!f.email}
              onClick={() =>
                act(async () => {
                  const r = await api(`/workspaces/${workspaceId}/invitations`, { method: 'POST', body: f });
                  setShow(false);
                  setF({ email: '', role: 'member' });
                  if (r.devToken) toast(`Dev invite token: ${r.devToken}`);
                }, 'Invitation sent')
              }
            >
              Send invite
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Email">
            <input className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          </Field>
          <Field label="Role">
            <select className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
              {['admin', 'manager', 'member', 'guest'].map((r) => (
                <option key={r} disabled={r === 'admin' && role !== 'owner'}>
                  {r}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </Modal>
      <Confirm
        open={!!rm}
        danger
        onClose={() => setRm(null)}
        title="Remove member"
        message="They will immediately lose access to this workspace."
        confirmLabel="Remove"
        onConfirm={() => act(() => api(`/workspaces/${workspaceId}/members/${rm}`, { method: 'DELETE' }), 'Member removed')}
      />
      <Confirm
        open={!!tr}
        danger
        onClose={() => setTr(null)}
        title="Transfer ownership"
        message="You'll become an administrator and the selected member becomes the owner."
        confirmLabel="Transfer"
        onConfirm={() => act(() => api(`/workspaces/${workspaceId}/transfer-ownership`, { method: 'POST', body: { userId: tr } }), 'Ownership transferred')}
      />
    </div>
  );
}

export function ActivityFeed() {
  const { workspaceId = '' } = useParams();
  const [verb, setVerb] = useState('');
  const q = useInfiniteQuery({
    queryKey: ['activity', workspaceId, verb],
    initialPageParam: '' as string,
    queryFn: ({ pageParam }) => api(`/workspaces/${workspaceId}/activity?limit=20${verb ? `&verb=${verb}` : ''}${pageParam ? `&before=${pageParam}` : ''}`),
    getNextPageParam: (l: any) => l.nextCursor ?? undefined,
  });
  const items = q.data?.pages.flatMap((p: any) => p.items) ?? [];
  return (
    <div className="p-4 md:p-6 max-w-2xl mx-auto">
      <div className="flex justify-between items-center mb-4">
        <h1 className="page-title">Activity</h1>
        <select aria-label="Filter activity" className="input !w-40" value={verb} onChange={(e) => setVerb(e.target.value)}>
          <option value="">All</option>
          {['task', 'project', 'document', 'member', 'comment', 'file'].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </div>
      {q.isLoading ? (
        <Spinner />
      ) : q.error ? (
        <ErrorState error={q.error} />
      ) : items.length ? (
        <>
          <ol className="card divide-y divide-border">
            {items.map((a: any) => (
              <li key={a._id} className="p-3 flex gap-3">
                <Avatar name={a.actor?.name ?? '?'} size={24} />
                <div className="flex-1">
                  <p className="text-sm">
                    <b>{a.actor?.name ?? 'Someone'}</b> {a.summary}
                  </p>
                  <p className="text-xs text-muted">
                    {ago(a.createdAt)} · {a.verb}
                  </p>
                </div>
              </li>
            ))}
          </ol>
          {q.hasNextPage && (
            <Button className="mt-3 w-full" loading={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>
              Load more
            </Button>
          )}
        </>
      ) : (
        <Empty icon={<ActivityIcon />} title="No activity yet" />
      )}
    </div>
  );
}

export function Notifications() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useInfiniteQuery({
    queryKey: ['notifications'],
    initialPageParam: '' as string,
    queryFn: ({ pageParam }) => api(`/notifications?limit=20${pageParam ? `&before=${pageParam}` : ''}`),
    getNextPageParam: (l: any) => l.nextCursor ?? undefined,
  });
  const items = q.data?.pages.flatMap((p: any) => p.items) ?? [];
  const unread = q.data?.pages[0]?.unread ?? 0;
  const done = () => {
    qc.invalidateQueries({ queryKey: ['notifications'] });
    qc.invalidateQueries({ queryKey: ['unread'] });
  };
  return (
    <div className="p-4 md:p-6 max-w-2xl mx-auto">
      <div className="flex justify-between items-center mb-4">
        <h1 className="page-title">Notifications {!!unread && <Badge tone="accent">{unread} new</Badge>}</h1>
        <Button
          disabled={!unread}
          onClick={async () => {
            await api('/notifications/read-all', { method: 'POST' });
            done();
          }}
        >
          Mark all as read
        </Button>
      </div>
      {q.isLoading ? (
        <Spinner />
      ) : q.error ? (
        <ErrorState error={q.error} />
      ) : items.length ? (
        <>
          <ul className="card divide-y divide-border">
            {items.map((n: any) => (
              <li key={n._id}>
                <button
                  className={cx('w-full text-left p-3 flex gap-3 hover:bg-subtle transition-colors', !n.read && 'bg-accent/5')}
                  onClick={async () => {
                    if (!n.read) {
                      await api(`/notifications/${n._id}/read`, { method: 'POST' });
                      done();
                    }
                    if (n.link) nav(n.link);
                  }}
                >
                  <span className={cx('mt-1.5 h-2 w-2 rounded-full shrink-0', n.read ? 'bg-transparent' : 'bg-accent')} aria-label={n.read ? 'Read' : 'Unread'} />
                  <div className="flex-1">
                    <p className="text-sm">{n.title}</p>
                    <p className="text-xs text-muted">
                      {ago(n.createdAt)} · {n.type}
                    </p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
          {q.hasNextPage && (
            <Button className="mt-3 w-full" loading={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>
              Load more
            </Button>
          )}
        </>
      ) : (
        <Empty icon={<Bell />} title="You're all caught up" hint="Mentions, assignments and invitations appear here." />
      )}
    </div>
  );
}

export function SearchPage() {
  const { workspaceId = '' } = useParams();
  const [sp] = useSearchParams();
  const q = sp.get('q') ?? '';
  const base = `/w/${workspaceId}`;
  const r = useQuery({
    queryKey: ['search', workspaceId, q],
    enabled: q.length >= 2,
    queryFn: async () => (await api(`/workspaces/${workspaceId}/search?q=${encodeURIComponent(q)}`)).results as Record<string, any[]>,
  });
  const groups: [string, (x: any) => string, (x: any) => string][] = [
    ['projects', (x) => x.name, (x) => `${base}/p/${x._id}`],
    ['tasks', (x) => x.title, (x) => `${base}/p/${x.project}?task=${x._id}`],
    ['documents', (x) => x.title, (x) => `${base}/d/${x._id}`],
    ['members', (x) => `${x.name} · ${x.email}`, () => `${base}/members`],
    ['comments', (x) => x.body, (x) => `${base}/t/${x.targetId}`],
  ];
  const total = r.data ? Object.values(r.data).reduce((a, b) => a + b.length, 0) : 0;
  return (
    <div className="p-4 md:p-6 max-w-2xl mx-auto">
      <h1 className="text-xl font-semibold mb-4">Search results for “{q}”</h1>
      {q.length < 2 ? (
        <Empty icon={<SearchIcon />} title="Type at least 2 characters" />
      ) : r.isLoading ? (
        <Spinner />
      ) : r.error ? (
        <ErrorState error={r.error} />
      ) : total === 0 ? (
        <Empty icon={<SearchIcon />} title="No results" hint="Try different keywords." />
      ) : (
        <div className="space-y-4">
          {groups.map(([k, label, href]) =>
            r.data?.[k]?.length ? (
              <section key={k}>
                <h2 className="label capitalize">{k}</h2>
                <div className="card divide-y divide-border">
                  {r.data[k].map((x: any) => (
                    <Link key={x._id} to={href(x)} className="block p-3 hover:bg-subtle truncate transition-colors">
                      {label(x)}
                    </Link>
                  ))}
                </div>
              </section>
            ) : null,
          )}
        </div>
      )}
    </div>
  );
}

export function WorkspaceSettings() {
  const { workspaceId = '' } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const ws = useWorkspace(workspaceId);
  const role = useRole(workspaceId);
  const [del, setDel] = useState(false);
  const audit = useQuery({
    queryKey: ['audit', workspaceId],
    enabled: can(role, 'workspace.manage'),
    queryFn: async () => (await api(`/workspaces/${workspaceId}/audit`)).items as any[],
  });
  if (ws.isLoading) return <Spinner />;
  const w = ws.data?.workspace;
  if (!w) return <ErrorState error={ws.error} />;
  const manage = can(role, 'workspace.manage');
  return (
    <div className="p-4 md:p-6 max-w-2xl mx-auto space-y-6">
      <h1 className="page-title">Workspace settings</h1>
      <form
        className="card p-5 space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          try {
            await api(`/workspaces/${workspaceId}`, { method: 'PATCH', body: { name: fd.get('name'), description: fd.get('description'), brandColor: fd.get('brandColor') } });
            qc.invalidateQueries();
            toast('Settings saved');
          } catch (er) {
            toast(errMsg(er), 'err');
          }
        }}
      >
        <Field label="Name">
          <input name="name" className="input" defaultValue={w.name} disabled={!manage} />
        </Field>
        <Field label="Description">
          <textarea name="description" className="input h-20 py-2" defaultValue={w.description} disabled={!manage} />
        </Field>
        <Field label="Brand colour">
          <input name="brandColor" type="color" defaultValue={w.brandColor} disabled={!manage} className="h-9 w-16 rounded border border-border bg-surface" />
        </Field>
        {manage && (
          <Button variant="primary" type="submit">
            Save changes
          </Button>
        )}
      </form>
      <section className="card p-5">
        <h2 className="font-semibold">Plan & billing</h2>
        <p className="text-muted text-sm mt-1">Billing is not enabled in this deployment. Storage used: {(w.storageUsed / 1048576).toFixed(1)} MB of 500 MB.</p>
      </section>
      {manage && (
        <section className="card p-5">
          <h2 className="font-semibold mb-2">Security audit log</h2>
          {audit.data?.length ? (
            <ul className="text-sm divide-y divide-border max-h-64 overflow-auto">
              {audit.data.map((a) => (
                <li key={a._id} className="py-1.5 flex justify-between gap-2">
                  <code className="font-mono text-xs">{a.action}</code>
                  <span className="text-xs text-muted">{ago(a.createdAt)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No events.</p>
          )}
        </section>
      )}
      {role === 'owner' && (
        <section className="card p-5 border-danger/40">
          <h2 className="font-semibold text-danger">Danger zone</h2>
          <p className="text-sm text-muted my-2">Deleting a workspace permanently removes its projects, tasks, documents and files.</p>
          <Button variant="danger" onClick={() => setDel(true)}>
            Delete workspace
          </Button>
        </section>
      )}
      <Confirm
        open={del}
        danger
        onClose={() => setDel(false)}
        title="Delete workspace"
        message={`Permanently delete "${w.name}" and everything in it? This cannot be undone.`}
        confirmLabel="Delete forever"
        onConfirm={async () => {
          try {
            await api(`/workspaces/${workspaceId}`, { method: 'DELETE' });
            qc.clear();
            nav('/workspaces');
          } catch (e) {
            toast(errMsg(e), 'err');
          }
        }}
      />
    </div>
  );
}

export function Profile() {
  const user = useAuth((s) => s.user)!;
  const nav = useNavigate();
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '' });
  const [vt, setVt] = useState('');
  const [deact, setDeact] = useState(false);
  const [bust, setBust] = useState(0);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const uploadAvatar = async (f?: File) => {
    if (!f) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.set('file', f);
      const r = await api('/auth/me/avatar', { method: 'POST', form });
      useAuth.getState().setUser(r.user);
      setBust(bust + 1);
      toast('Profile picture updated');
    } catch (er) {
      toast(errMsg(er), 'err');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  const sess = useQuery({ queryKey: ['sessions'], queryFn: async () => (await api('/auth/sessions')).sessions as any[] });
  const qc = useQueryClient();
  const savePrefs = async (patch: object) => {
    try {
      const r = await api('/auth/me', { method: 'PATCH', body: { prefs: patch } });
      useAuth.getState().setUser(r.user);
      if ((patch as any).theme) setTheme((patch as any).theme);
    } catch (e) {
      toast(errMsg(e), 'err');
    }
  };
  return (
    <div className="p-4 md:p-6 max-w-2xl mx-auto space-y-6">
      <h1 className="page-title">Profile & security</h1>
      <form
        className="card p-5 space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          try {
            const r = await api('/auth/me', { method: 'PATCH', body: { name: fd.get('name'), bio: fd.get('bio') } });
            useAuth.getState().setUser(r.user);
            toast('Profile saved');
          } catch (er) {
            toast(errMsg(er), 'err');
          }
        }}
      >
        <h2 className="font-semibold">Profile</h2>
        <div className="flex items-center gap-4">
          <Avatar name={user.name} size={64} userId={user.id} hasAvatar={user.hasAvatar} bust={bust} />
          <div className="space-y-1">
            <p className="text-sm text-muted">{user.email}</p>
            {user.emailVerified ? <Badge tone="success">Verified</Badge> : <Badge tone="warn">Unverified</Badge>}
            <div className="flex gap-2 pt-1">
              <input
                ref={fileRef}
                type="file"
                hidden
                accept="image/png,image/jpeg,image/gif,image/webp"
                aria-label="Upload profile picture"
                onChange={(e) => uploadAvatar(e.target.files?.[0])}
              />
              <Button type="button" loading={busy} onClick={() => fileRef.current?.click()}>
                {user.hasAvatar ? 'Change picture' : 'Upload picture'}
              </Button>
              {user.hasAvatar && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={async () => {
                    try {
                      await api('/auth/me/avatar', { method: 'DELETE' });
                      useAuth.getState().setUser({ ...user, hasAvatar: false });
                      setBust(bust + 1);
                      toast('Picture removed');
                    } catch (er) {
                      toast(errMsg(er), 'err');
                    }
                  }}
                >
                  Remove
                </Button>
              )}
            </div>
            <p className="text-xs text-muted">PNG, JPEG, GIF or WebP, up to 2 MB. Visible to people you share a workspace with.</p>
          </div>
        </div>
        <Field label="Name">
          <input name="name" className="input" defaultValue={user.name} />
        </Field>
        <Field label="Bio (optional)">
          <textarea name="bio" className="input h-16 py-2" maxLength={280} defaultValue={user.bio ?? ''} />
        </Field>
        <Button variant="primary" type="submit">
          Save
        </Button>
      </form>
      {!user.emailVerified && (
        <form
          className="card p-5 flex gap-2 items-end"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api('/auth/verify-email', { method: 'POST', body: { token: vt } });
              useAuth.getState().setUser({ ...user, emailVerified: true });
              toast('Email verified');
            } catch (er) {
              toast(errMsg(er), 'err');
            }
          }}
        >
          <div className="flex-1">
            <Field label="Verification token (from your email)">
              <input className="input font-mono" value={vt} onChange={(e) => setVt(e.target.value)} />
            </Field>
          </div>
          <Button type="submit" disabled={!vt}>
            Verify
          </Button>
        </form>
      )}
      <TwoFactor />
      <section className="card p-5 space-y-2">
        <h2 className="font-semibold">Notifications & appearance</h2>
        {(
          [
            ['notifyMentions', 'Mentions'],
            ['notifyAssignments', 'Task assignments'],
            ['notifyInvites', 'Workspace invitations'],
            ['notifyReminders', 'Due-date reminders (in app)'],
          ] as const
        ).map(([k, l]) => (
          <label key={k} className="flex items-center gap-2">
            <input type="checkbox" checked={user.prefs?.[k] ?? true} onChange={(e) => savePrefs({ [k]: e.target.checked })} />
            {l}
          </label>
        ))}
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={user.prefs?.emailNotifications ?? false} onChange={(e) => savePrefs({ emailNotifications: e.target.checked })} />
          Also email me due-date reminders
        </label>
        <Field label="Theme">
          <select className="input !w-40" value={user.prefs?.theme ?? 'system'} onChange={(e) => savePrefs({ theme: e.target.value })}>
            <option>system</option>
            <option>light</option>
            <option>dark</option>
          </select>
        </Field>
      </section>
      <form
        className="card p-5 space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api('/auth/change-password', { method: 'POST', body: pw });
            toast('Password changed. Please sign in again.');
            await useAuth.getState().logout();
            nav('/login');
          } catch (er) {
            toast(errMsg(er), 'err');
          }
        }}
      >
        <h2 className="font-semibold">Change password</h2>
        <Field label="Current password">
          <input className="input" type="password" autoComplete="current-password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} />
        </Field>
        <Field label="New password">
          <input className="input" type="password" autoComplete="new-password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} />
        </Field>
        <Button type="submit" disabled={pw.newPassword.length < 10}>
          Update password
        </Button>
        <p className="text-xs text-muted">Changing your password signs out every device.</p>
      </form>
      <section className="card p-5">
        <h2 className="font-semibold mb-2">Active sessions</h2>
        {sess.data?.map((s) => (
          <div key={s.id} className="flex justify-between items-center py-1.5 text-sm">
            <span className="truncate pr-2">
              {s.userAgent?.slice(0, 60) ?? 'Unknown device'} <span className="text-muted">· {s.ip}</span>
            </span>
            <button
              className="text-xs text-danger shrink-0"
              onClick={async () => {
                await api(`/auth/sessions/${s.id}`, { method: 'DELETE' });
                qc.invalidateQueries({ queryKey: ['sessions'] });
                toast('Session revoked');
              }}
            >
              Revoke
            </button>
          </div>
        ))}
      </section>
      <section className="card p-5 border-danger/40">
        <h2 className="font-semibold text-danger">Deactivate account</h2>
        <p className="text-sm text-muted my-2">Signs you out everywhere and disables login.</p>
        <Button variant="danger" onClick={() => setDeact(true)}>
          Deactivate
        </Button>
      </section>
      <Confirm
        open={deact}
        danger
        onClose={() => setDeact(false)}
        title="Deactivate account"
        message="You will be signed out on all devices and won't be able to sign in."
        confirmLabel="Deactivate"
        onConfirm={async () => {
          await api('/auth/deactivate', { method: 'POST' });
          await useAuth.getState().logout();
          nav('/');
        }}
      />
    </div>
  );
}
export { Users };

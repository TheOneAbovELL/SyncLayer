import { useState } from 'react';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Plus, Sparkles } from 'lucide-react';
import { api } from '../lib/api';
import { errMsg, toast, useAuth } from '../lib/store';
import { Button, Field, Empty, Spinner, Badge } from '../components/ui';
import { Logo } from './auth';
import { fmtDate } from '../lib/hooks';

const STEPS = ['Workspace', 'Invite team', 'First project', 'First document'];

/** One click to a populated workspace, so a new account is never staring at an empty product. */
function SampleButton() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      className="w-full"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const r = await api('/workspaces/sample', { method: 'POST' });
          await qc.invalidateQueries({ queryKey: ['workspaces'] });
          nav(`/w/${r.workspaceId}`);
        } catch (e) {
          toast(errMsg(e), 'err');
        } finally {
          setBusy(false);
        }
      }}
    >
      <Sparkles className="h-4 w-4 text-accent" />
      Explore a sample workspace
    </Button>
  );
}
export function Onboarding() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const user = useAuth((s) => s.user)!;
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [wid, setWid] = useState('');
  const [pid, setPid] = useState('');
  const [name, setName] = useState(`${user.name.split(' ')[0]}'s workspace`);
  const [emails, setEmails] = useState('');
  const [project, setProject] = useState('My first project');
  const [doc, setDoc] = useState('Project notes');
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast(errMsg(e), 'err');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="min-h-full p-4 grid place-items-center">
      <div className="w-full max-w-md animate-fade">
        <div className="text-center mb-6">
          <Logo />
          <h1 className="text-xl font-semibold mt-6">Let's set up your workspace</h1>
        </div>
        <ol className="flex gap-1 mb-4" aria-label="Progress">
          {STEPS.map((s, i) => (
            <li key={s} className={`flex-1 h-1.5 rounded-full transition-colors ${i <= step ? 'bg-accent' : 'bg-subtle'}`} aria-current={i === step} title={s} />
          ))}
        </ol>
        <div className="card shadow-lift p-6 space-y-4 rounded-xl">
          <p className="text-xs text-muted">
            Step {step + 1} of {STEPS.length} · {STEPS[step]}
          </p>
          {step === 0 && (
            <>
              <Field label="Workspace name">
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Button
                variant="primary"
                className="w-full"
                loading={busy}
                disabled={!name.trim()}
                onClick={() =>
                  run(async () => {
                    const r = await api('/workspaces', { method: 'POST', body: { name } });
                    setWid(r.workspace._id);
                    qc.invalidateQueries({ queryKey: ['workspaces'] });
                    setStep(1);
                  })
                }
              >
                Create workspace
              </Button>
              <div className="flex items-center gap-3 text-xs text-muted" aria-hidden>
                <span className="h-px flex-1 bg-border" />
                or
                <span className="h-px flex-1 bg-border" />
              </div>
              <SampleButton />
            </>
          )}
          {step === 1 && (
            <>
              <Field label="Teammate emails (comma separated, optional)">
                <textarea className="input h-24 py-2" value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="ada@company.com, grace@company.com" />
              </Field>
              <div className="flex gap-2">
                <Button className="flex-1" onClick={() => setStep(2)}>
                  Skip
                </Button>
                <Button
                  variant="primary"
                  className="flex-1"
                  loading={busy}
                  onClick={() =>
                    run(async () => {
                      for (const e of emails
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean))
                        await api(`/workspaces/${wid}/invitations`, { method: 'POST', body: { email: e, role: 'member' } });
                      setStep(2);
                    })
                  }
                >
                  Send invites
                </Button>
              </div>
            </>
          )}
          {step === 2 && (
            <>
              <Field label="Project name">
                <input className="input" value={project} onChange={(e) => setProject(e.target.value)} />
              </Field>
              <Button
                variant="primary"
                className="w-full"
                loading={busy}
                disabled={!project.trim()}
                onClick={() =>
                  run(async () => {
                    const r = await api(`/workspaces/${wid}/projects`, { method: 'POST', body: { name: project } });
                    setPid(r.project._id);
                    setStep(3);
                  })
                }
              >
                Create project
              </Button>
            </>
          )}
          {step === 3 && (
            <>
              <Field label="Document title">
                <input className="input" value={doc} onChange={(e) => setDoc(e.target.value)} />
              </Field>
              <Button
                variant="primary"
                className="w-full"
                loading={busy}
                disabled={!doc.trim()}
                onClick={() =>
                  run(async () => {
                    const r = await api(`/workspaces/${wid}/documents`, { method: 'POST', body: { title: doc, project: pid } });
                    nav(`/w/${wid}/d/${r.document._id}`);
                  })
                }
              >
                Create document & start
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export function Workspaces() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const q = useQuery({ queryKey: ['workspaces'], queryFn: async () => (await api('/workspaces')).workspaces as { _id: string; name: string; role: string }[] });
  const inv = useQuery({ queryKey: ['my-invites'], queryFn: async () => (await api('/invitations/mine')).invitations as any[] });
  if (q.isLoading) return <Spinner />;
  return (
    <div className="min-h-full p-4 grid place-items-center">
      <div className="w-full max-w-lg animate-fade space-y-4">
        <div className="text-center">
          <Logo />
          <h1 className="text-xl font-semibold mt-6">Your workspaces</h1>
        </div>
        {!!inv.data?.length && (
          <div className="card p-4 border-accent/40">
            <p className="font-medium">You have {inv.data.length} pending invitation(s)</p>
            <Link className="text-accent text-sm" to="/invitations">
              Review invitations →
            </Link>
          </div>
        )}
        <div className="card divide-y divide-border">
          {q.data?.length ? (
            q.data.map((w) => (
              <button
                key={w._id}
                onClick={() => nav(`/w/${w._id}`)}
                className="w-full text-left flex items-center gap-3 p-4 hover:bg-subtle transition-colors first:rounded-t-lg last:rounded-b-lg"
              >
                <span className="h-8 w-8 rounded-md bg-accent text-accent-fg grid place-items-center font-bold">{w.name[0]}</span>
                <span className="flex-1 font-medium">{w.name}</span>
                <Badge>{w.role}</Badge>
              </button>
            ))
          ) : (
            <Empty icon={<Plus />} title="No workspaces yet" hint="Create one to start organizing projects and documents." />
          )}
        </div>
        <form
          className="card p-4 flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const r = await api('/workspaces', { method: 'POST', body: { name } });
              qc.invalidateQueries({ queryKey: ['workspaces'] });
              nav(`/w/${r.workspace._id}`);
            } catch (er) {
              toast(errMsg(er), 'err');
            }
          }}
        >
          <input className="input" aria-label="New workspace name" placeholder="New workspace name" value={name} onChange={(e) => setName(e.target.value)} />
          <Button variant="primary" type="submit" disabled={!name.trim()}>
            Create
          </Button>
        </form>
        <SampleButton />
      </div>
    </div>
  );
}

export function Invitations() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const linked = new URLSearchParams(useLocation().hash.slice(1)).get('token') ?? '';
  const [token, setToken] = useState(linked);
  const q = useQuery({ queryKey: ['my-invites'], queryFn: async () => (await api('/invitations/mine')).invitations as any[] });
  const accept = async (t: string) => {
    try {
      const r = await api('/invitations/accept', { method: 'POST', body: { token: t } });
      qc.invalidateQueries();
      toast('Joined workspace');
      nav(`/w/${r.workspaceId}`);
    } catch (e) {
      toast(errMsg(e), 'err');
    }
  };
  return (
    <div className="max-w-xl mx-auto p-4 md:p-8 space-y-4">
      <h1 className="page-title">Invitations</h1>
      <p className="text-muted text-sm">
        {linked ? 'Your invitation link is filled in. Press Accept to join.' : 'Invitations sent to your email appear here. Open the link in the email, or paste its token.'}
      </p>
      <form
        className="card p-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          accept(token);
        }}
      >
        <input className="input font-mono" aria-label="Invitation token" placeholder="Invitation token" value={token} onChange={(e) => setToken(e.target.value)} />
        <Button variant="primary" type="submit" disabled={!token}>
          Accept
        </Button>
      </form>
      {q.isLoading ? (
        <Spinner />
      ) : q.data?.length ? (
        q.data.map((i) => (
          <div key={i._id} className="card p-4 flex items-center justify-between">
            <div>
              <p className="font-medium">{i.workspace?.name}</p>
              <p className="text-xs text-muted">
                Role {i.role} · expires {fmtDate(i.expiresAt)}
              </p>
            </div>
            <Check className="h-4 w-4 text-muted" />
          </div>
        ))
      ) : (
        <Empty title="No pending invitations" />
      )}
      {q.data?.length ? <p className="text-xs text-muted">To accept a listed invitation, use the token from its email (tokens are never shown here).</p> : null}
    </div>
  );
}

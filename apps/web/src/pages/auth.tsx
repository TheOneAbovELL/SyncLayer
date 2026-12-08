import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { CloudOff, GitMerge, ShieldCheck } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { registerSchema, loginSchema, forgotSchema, resetSchema } from '@synclayer/shared';
import { useAuth, errMsg } from '../lib/store';
import { api } from '../lib/api';
import { Button, Field } from '../components/ui';

/** Only same-origin absolute paths are allowed as post-login destinations (prevents open redirects via //host or /\host). */
export const safeNext = (n: string | null) => (n && /^\/(?![/\\])/.test(n) ? n : '/workspaces');
export const Logo = () => (
  <Link to="/" className="inline-flex items-center gap-2.5 font-semibold text-lg">
    <span className="brand-mark h-8 w-8 text-sm">S</span>SyncLayer
  </Link>
);
/** Token from a one-click email link (kept in the URL fragment, which is never sent to a server). */
const useLinkToken = () => new URLSearchParams(useLocation().hash.slice(1)).get('token') ?? '';
function AuthLayout({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  return (
    <div className="min-h-full grid lg:grid-cols-[1fr_1.05fr]">
      <div className="relative grid place-items-center p-4 overflow-hidden">
        <span aria-hidden className="aurora bg-accent h-72 w-72 -top-24 -left-24 animate-drift" />
        <div className="relative w-full max-w-sm animate-fade">
          <div className="mb-6 text-center">
            <Logo />
            <h1 className="text-2xl font-semibold mt-6">{title}</h1>
            <p className="text-muted mt-1">{sub}</p>
          </div>
          <div className="card shadow-lift p-6 rounded-xl">{children}</div>
        </div>
      </div>
      <aside
        aria-label="About SyncLayer"
        className="hidden lg:flex flex-col justify-center relative overflow-hidden p-14 text-white"
        style={{ background: 'linear-gradient(140deg,#3b2a9e,#1f3f9c 60%,#15275f)' }}
      >
        <span aria-hidden className="aurora h-96 w-96 -right-20 -top-20 animate-drift" style={{ background: '#8b6cff' }} />
        <span aria-hidden className="aurora h-80 w-80 -left-10 bottom-0 animate-drift" style={{ background: '#3ab6ff', animationDelay: '-9s' }} />
        <div className="relative max-w-md stagger">
          <p className="text-3xl font-semibold leading-tight">Your work keeps moving when your connection does not.</p>
          {(
            [
              [CloudOff, 'Offline first', 'Write documents and update tasks without a network.'],
              [GitMerge, 'Nothing silently overwritten', 'Concurrent edits merge; real conflicts are shown to you.'],
              [ShieldCheck, 'Private by default', 'Server-enforced roles, private projects and two-factor sign-in.'],
            ] as const
          ).map(([Icon, t, d]) => (
            <div key={t} className="flex gap-3 mt-7">
              <span className="h-10 w-10 grid place-items-center rounded-xl bg-white/15 shrink-0">
                <Icon className="h-5 w-5" aria-hidden />
              </span>
              <span>
                <b className="block">{t}</b>
                <span className="text-white/85">{d}</span>
              </span>
            </div>
          ))}
        </div>
      </aside>
    </div>
  );
}
const FormError = ({ msg }: { msg: string }) =>
  msg ? (
    <p role="alert" className="text-sm text-danger bg-danger/10 rounded px-3 py-2">
      {msg}
    </p>
  ) : null;

export function Login() {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [err, setErr] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState('');
  const f = useForm({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } });
  const keep = sp.get('next') ? `?next=${encodeURIComponent(sp.get('next')!)}` : '';
  return (
    <AuthLayout title="Welcome back" sub="Sign in to your workspace">
      <form
        className="space-y-4"
        onSubmit={f.handleSubmit(async (v) => {
          setErr('');
          try {
            await useAuth.getState().login(v.email, v.password, code);
            nav(safeNext(sp.get('next')));
          } catch (e) {
            if ((e as { code?: string }).code === 'totp_required') setNeedsCode(true);
            else setErr(errMsg(e));
          }
        })}
      >
        <FormError msg={err} />
        <Field label="Email" error={f.formState.errors.email?.message}>
          <input className="input" type="email" autoComplete="email" {...f.register('email')} />
        </Field>
        <Field label="Password" error={f.formState.errors.password?.message}>
          <input className="input" type="password" autoComplete="current-password" {...f.register('password')} />
        </Field>
        {needsCode && (
          <div className="animate-pop">
            <Field label="Authentication code">
              <input
                className="input font-mono tracking-widest"
                autoFocus
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </Field>
            <p className="text-xs text-muted mt-1">From your authenticator app, or one of your recovery codes.</p>
          </div>
        )}
        <Button variant="primary" className="w-full" type="submit" loading={f.formState.isSubmitting}>
          Sign in
        </Button>
        <div className="flex justify-between text-sm">
          <Link className="text-accent" to="/forgot">
            Forgot password?
          </Link>
          <Link className="text-accent" to={`/register${keep}`}>
            Create account
          </Link>
        </div>
      </form>
    </AuthLayout>
  );
}
export function Register() {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [err, setErr] = useState('');
  const f = useForm({ resolver: zodResolver(registerSchema), defaultValues: { email: '', name: '', password: '' } });
  return (
    <AuthLayout title="Create your account" sub="Start collaborating in minutes">
      <form
        className="space-y-4"
        onSubmit={f.handleSubmit(async (v) => {
          setErr('');
          try {
            await useAuth.getState().register(v.email, v.name, v.password);
            nav(sp.get('next') ? safeNext(sp.get('next')) : '/onboarding');
          } catch (e) {
            setErr(errMsg(e));
          }
        })}
      >
        <FormError msg={err} />
        <Field label="Full name" error={f.formState.errors.name?.message}>
          <input className="input" autoComplete="name" {...f.register('name')} />
        </Field>
        <Field label="Email" error={f.formState.errors.email?.message}>
          <input className="input" type="email" autoComplete="email" {...f.register('email')} />
        </Field>
        <Field label="Password (10+ characters)" error={f.formState.errors.password?.message}>
          <input className="input" type="password" autoComplete="new-password" {...f.register('password')} />
        </Field>
        <Button variant="primary" className="w-full" type="submit" loading={f.formState.isSubmitting}>
          Create account
        </Button>
        <p className="text-sm text-center text-muted">
          Already have an account?{' '}
          <Link className="text-accent underline underline-offset-2 hover:no-underline" to={sp.get('next') ? `/login?next=${encodeURIComponent(sp.get('next')!)}` : '/login'}>
            Sign in
          </Link>
        </p>
      </form>
    </AuthLayout>
  );
}
export function Forgot() {
  const [sent, setSent] = useState(false);
  const f = useForm({ resolver: zodResolver(forgotSchema), defaultValues: { email: '' } });
  return (
    <AuthLayout title="Reset your password" sub="We'll email you a reset token">
      {sent ? (
        <div className="space-y-4 text-center">
          <p>If that email has an account, a reset token was sent.</p>
          <Link className="btn-primary w-full" to="/reset">
            I have a token
          </Link>
        </div>
      ) : (
        <form
          className="space-y-4"
          onSubmit={f.handleSubmit(async (v) => {
            await api('/auth/forgot-password', { method: 'POST', body: v });
            setSent(true);
          })}
        >
          <Field label="Email" error={f.formState.errors.email?.message}>
            <input className="input" type="email" {...f.register('email')} />
          </Field>
          <Button variant="primary" className="w-full" type="submit" loading={f.formState.isSubmitting}>
            Send reset token
          </Button>
          <Link className="block text-center text-sm text-accent" to="/login">
            Back to sign in
          </Link>
        </form>
      )}
    </AuthLayout>
  );
}
export function Reset() {
  const nav = useNavigate();
  const [err, setErr] = useState('');
  const linkToken = useLinkToken();
  const f = useForm({ resolver: zodResolver(resetSchema), defaultValues: { token: linkToken, newPassword: '' } });
  return (
    <AuthLayout title="Choose a new password" sub={linkToken ? 'Your reset link is filled in below' : 'Enter the token from your email'}>
      <form
        className="space-y-4"
        onSubmit={f.handleSubmit(async (v) => {
          try {
            await api('/auth/reset-password', { method: 'POST', body: v });
            nav('/login');
          } catch (e) {
            setErr(errMsg(e));
          }
        })}
      >
        <FormError msg={err} />
        <Field label="Reset token" error={f.formState.errors.token?.message}>
          <input className="input font-mono" {...f.register('token')} />
        </Field>
        <Field label="New password" error={f.formState.errors.newPassword?.message}>
          <input className="input" type="password" autoComplete="new-password" {...f.register('newPassword')} />
        </Field>
        <Button variant="primary" className="w-full" type="submit" loading={f.formState.isSubmitting}>
          Update password
        </Button>
      </form>
    </AuthLayout>
  );
}
export function VerifyEmail() {
  const token = useLinkToken();
  const [state, setState] = useState<'checking' | 'ok' | 'bad'>(token ? 'checking' : 'bad');
  const sent = useRef(false);
  useEffect(() => {
    if (!token || sent.current) return; // the token is single use
    sent.current = true;
    api('/auth/verify-email', { method: 'POST', body: { token } }).then(
      () => setState('ok'),
      () => setState('bad'),
    );
  }, [token]);
  const text = { checking: 'Confirming your email…', ok: 'Your email address is confirmed.', bad: 'This link is no longer valid. It may already have been used.' }[state];
  return (
    <AuthLayout title="Email confirmation" sub="SyncLayer">
      <div className="space-y-4 text-center" role="status">
        <p>{text}</p>
        <Link className="btn-primary w-full" to="/workspaces">
          Continue
        </Link>
      </div>
    </AuthLayout>
  );
}

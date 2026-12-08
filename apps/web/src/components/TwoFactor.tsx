import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import { errMsg, toast, useAuth } from '../lib/store';
import { Badge, Button, Field } from './ui';

/** Two-factor sign-in: confirm password, scan the QR code (generated in the browser), confirm a code, save recovery codes. */
export function TwoFactor() {
  const user = useAuth((s) => s.user)!;
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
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
  const done = (twoFactor: boolean) => {
    useAuth.getState().setUser({ ...useAuth.getState().user!, twoFactor });
    setPassword('');
    setCode('');
    setSetup(null);
  };
  return (
    <section className="card p-5 space-y-3" aria-label="Two-factor sign-in">
      <div className="flex items-center gap-2">
        <ShieldCheck className="h-5 w-5 text-accent" aria-hidden />
        <h2 className="font-semibold flex-1">Two-factor sign-in</h2>
        {user.twoFactor ? <Badge tone="success">On</Badge> : <Badge>Off</Badge>}
      </div>
      <p className="text-sm text-muted">Require a code from an authenticator app in addition to your password.</p>

      {recovery && (
        <div className="rounded-lg border border-warn/40 bg-warn/10 p-3 animate-pop">
          <p className="font-medium">Save these recovery codes now</p>
          <p className="text-sm text-muted mb-2">Each works once if you lose your phone. They are not shown again.</p>
          <ul className="grid grid-cols-2 gap-1 font-mono text-sm">
            {recovery.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <Button className="mt-3" onClick={() => setRecovery(null)}>
            I have saved them
          </Button>
        </div>
      )}

      {setup && (
        <div className="space-y-3 animate-pop">
          <img src={setup.qr} alt="QR code for your authenticator app" width={180} height={180} className="rounded-lg border border-border bg-white p-2" />
          <p className="text-sm">
            Cannot scan? Enter this key:{' '}
            <code className="font-mono break-all" data-testid="totp-secret">
              {setup.secret}
            </code>
          </p>
          <Field label="Code from the app">
            <input className="input font-mono tracking-widest !w-40" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} />
          </Field>
          <Button
            variant="primary"
            loading={busy}
            disabled={code.length < 6}
            onClick={() =>
              run(async () => {
                const r = await api('/auth/2fa/enable', { method: 'POST', body: { code } });
                setRecovery(r.recoveryCodes);
                done(true);
              })
            }
          >
            Turn on
          </Button>
        </div>
      )}

      {!setup && !recovery && (
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Confirm your password">
            <input className="input !w-56" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </Field>
          {user.twoFactor ? (
            <>
              <Field label="Current code or recovery code">
                <input className="input font-mono !w-48" value={code} onChange={(e) => setCode(e.target.value)} />
              </Field>
              <Button
                variant="danger"
                loading={busy}
                disabled={!password || code.length < 6}
                onClick={() =>
                  run(async () => {
                    await api('/auth/2fa/disable', { method: 'POST', body: { password, code } });
                    done(false);
                    toast('Two-factor sign-in turned off');
                  })
                }
              >
                Turn off
              </Button>
            </>
          ) : (
            <Button
              loading={busy}
              disabled={!password}
              onClick={() =>
                run(async () => {
                  const r = await api('/auth/2fa/setup', { method: 'POST', body: { password } });
                  const QRCode = (await import('qrcode')).default; // loaded only when someone sets up two-factor
                  setSetup({ secret: r.secret, qr: await QRCode.toDataURL(r.otpauthUri, { margin: 0, width: 360 }) });
                })
              }
            >
              Set up
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

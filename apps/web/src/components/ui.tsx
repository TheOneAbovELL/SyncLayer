import { useEffect, useRef, useState, type ReactNode, type ButtonHTMLAttributes } from 'react';
import { X, Loader2, AlertCircle, CheckCircle2, Sparkles } from 'lucide-react';
import { useIsFetching, useIsMutating } from '@tanstack/react-query';
import { useToasts } from '../lib/store';
import { useBlobUrl } from '../lib/media';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

// Written out in full: Tailwind only generates classes it can see literally in the source.
const VARIANT = { primary: 'btn-primary', secondary: 'btn-secondary', ghost: 'btn-ghost', danger: 'btn-danger' } as const;

export function Button({
  variant = 'secondary',
  loading,
  className,
  children,
  ...p
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; loading?: boolean }) {
  return (
    <button className={cx(VARIANT[variant], className)} disabled={loading || p.disabled} {...p}>
      {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}
export const Skeleton = ({ className }: { className?: string }) => <div className={cx('skeleton h-4', className)} aria-hidden />;
export const Spinner = () => (
  <div role="status" aria-label="Loading" className="p-8 grid place-items-center">
    <Loader2 className="h-5 w-5 animate-spin text-muted" />
  </div>
);

export function Empty({ icon, title, hint, action }: { icon?: ReactNode; title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="text-center py-12 px-4 animate-fade">
      <div className="mx-auto mb-4 h-14 w-14 grid place-items-center rounded-2xl bg-accent/10 text-accent animate-float">{icon ?? <Sparkles className="h-6 w-6" />}</div>
      <p className="font-medium">{title}</p>
      {hint && <p className="text-muted text-sm mt-1 max-w-sm mx-auto">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <div role="alert" className="card p-6 text-center">
      <p className="font-medium text-danger">Something went wrong</p>
      <p className="text-sm text-muted mt-1">{error instanceof Error ? error.message : String(error)}</p>
      {retry && (
        <Button className="mt-3" onClick={retry}>
          Try again
        </Button>
      )}
    </div>
  );
}

/** Keeps an element mounted for `ms` after `open` turns false, so it can play an exit animation. */
export function usePresence(open: boolean, ms: number) {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) return setMounted(true);
    const t = window.setTimeout(() => setMounted(false), ms);
    return () => window.clearTimeout(t);
  }, [open, ms]);
  return { mounted: open || mounted, closing: !open && mounted };
}

export function Modal({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const { mounted, closing } = usePresence(open, 160);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && ref.current) {
        // Only elements that can actually receive focus: disabled or hidden controls must not count as the first/last stop.
        const f = Array.from(ref.current.querySelectorAll<HTMLElement>('button,input,select,textarea,a[href],[tabindex]:not([tabindex="-1"])')).filter(
          (el) => !(el as HTMLButtonElement).disabled && el.offsetParent !== null,
        );
        if (!f.length) return;
        const first = f[0],
          last = f[f.length - 1];
        if (!ref.current.contains(document.activeElement)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', key);
    ref.current?.querySelector<HTMLElement>('input,textarea,select,button')?.focus();
    return () => {
      document.removeEventListener('keydown', key);
      prev?.focus();
    };
  }, [open, onClose]);
  if (!mounted) return null;
  return (
    <div
      aria-hidden={closing || undefined}
      className={cx(
        'fixed inset-0 z-50 grid place-items-end sm:place-items-center bg-black/45 backdrop-blur-sm sm:p-4',
        closing ? 'animate-fade-out pointer-events-none' : 'animate-backdrop',
      )}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={ref}
        role={closing ? undefined : 'dialog'}
        aria-modal={closing ? undefined : 'true'}
        aria-label={closing ? undefined : title}
        className={cx('card w-full sm:max-w-md max-h-[90vh] overflow-auto shadow-pop rounded-t-xl rounded-b-none sm:rounded-b-xl', closing ? 'animate-pop-out' : 'animate-pop')}
      >
        <div className="flex items-center justify-between px-5 pt-4">
          <h2 className="font-semibold text-base">{title}</h2>
          <button className="btn-ghost h-8 w-8 px-0" onClick={onClose} aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5">{children}</div>
        {footer && <div className="px-5 pb-4 flex justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}
export function Confirm({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  danger,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            onClick={async () => {
              try {
                await onConfirm();
                onClose();
              } catch (e) {
                useToasts.getState().push(e instanceof Error ? e.message : 'Something went wrong', 'err'); // never fail silently; keep the dialog open to retry
              }
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-muted">{message}</p>
    </Modal>
  );
}

export function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <div>
      <label className="block">
        <span className="label">{label}</span>
        {children}
      </label>
      {error && (
        <p role="alert" className="text-xs text-danger mt-1">
          {error}
        </p>
      )}
    </div>
  );
}
export const Avatar = ({
  name,
  size = 28,
  color,
  userId,
  hasAvatar,
  bust = 0,
}: {
  name: string;
  size?: number;
  color?: string;
  userId?: string;
  hasAvatar?: boolean;
  bust?: number;
}) => {
  const hue = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  const img = useBlobUrl(userId && hasAvatar ? `/users/${userId}/avatar` : null, bust);
  if (img.url) return <img src={img.url} alt={name} title={name} width={size} height={size} className="rounded-full object-cover shrink-0" style={{ width: size, height: size }} />;
  return (
    <span
      title={name}
      className="inline-grid place-items-center rounded-full font-semibold text-white shrink-0"
      style={{ width: size, height: size, fontSize: size * 0.4, background: color ?? `hsl(${hue} 45% 45%)` }}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
};
export const Badge = ({ tone = 'muted', children }: { tone?: 'muted' | 'danger' | 'success' | 'warn' | 'accent'; children: ReactNode }) => (
  <span
    className={cx(
      'chip',
      tone === 'danger' && '!bg-danger/10 !text-danger',
      tone === 'success' && '!bg-success/10 !text-success',
      tone === 'warn' && '!bg-warn/10 !text-warn',
      tone === 'accent' && '!bg-accent/10 !text-accent',
    )}
  >
    {children}
  </span>
);

export function Toaster() {
  const { items, dismiss } = useToasts();
  return (
    <div className="fixed bottom-4 right-4 left-4 sm:left-auto z-[60] flex flex-col items-end gap-2 pointer-events-none" role="status" aria-live="polite">
      {items.map((t) => (
        <div
          key={t.id}
          className={cx(
            'pointer-events-auto card w-full sm:w-auto sm:max-w-sm flex items-start gap-2.5 pl-3 pr-1.5 py-2 text-sm shadow-pop animate-toast',
            t.kind === 'err' && 'border-danger/50',
          )}
        >
          {t.kind === 'err' ? (
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0 text-danger" aria-hidden />
          ) : (
            <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0 text-success" aria-hidden />
          )}
          <span className={cx('flex-1 py-px', t.kind === 'err' && 'text-danger')}>{t.text}</span>
          {t.action && (
            <button
              className="btn-ghost h-6 px-2 !text-accent font-semibold shrink-0"
              onClick={() => {
                dismiss(t.id);
                t.action!.run();
              }}
            >
              {t.action.label}
            </button>
          )}
          <button className="btn-ghost h-6 w-6 px-0 shrink-0" aria-label="Dismiss notification" onClick={() => dismiss(t.id)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

/** Thin indeterminate bar at the top of the viewport while any query or mutation is in flight (after a short delay, so fast requests do not flicker). */
export function TopProgress() {
  const busy = useIsFetching() + useIsMutating() > 0;
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!busy) return setShow(false);
    const t = window.setTimeout(() => setShow(true), 250);
    return () => window.clearTimeout(t);
  }, [busy]);
  return (
    <div aria-hidden className={cx('fixed top-0 inset-x-0 h-0.5 z-[70] overflow-hidden pointer-events-none transition-opacity duration-300', show ? 'opacity-100' : 'opacity-0')}>
      <div className="h-full w-full bg-accent origin-left animate-progress" />
    </div>
  );
}
export function Menu({ trigger, children }: { trigger: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) ref.current.open = false;
    };
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && ref.current?.open) {
        ref.current.open = false;
        ref.current.querySelector('summary')?.focus();
      }
    };
    document.addEventListener('mousedown', h);
    document.addEventListener('keydown', k);
    return () => {
      document.removeEventListener('mousedown', h);
      document.removeEventListener('keydown', k);
    };
  }, []);
  return (
    <details ref={ref} className="relative">
      <summary className="list-none cursor-pointer [&::-webkit-details-marker]:hidden">{trigger}</summary>
      <div onClick={() => ref.current && (ref.current.open = false)} className="absolute right-0 mt-1 z-40 min-w-[11rem] card shadow-pop p-1 animate-pop">
        {children}
      </div>
    </details>
  );
}
export const MenuItem = (p: ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button {...p} className={cx('w-full text-left px-3 py-1.5 rounded text-sm hover:bg-subtle', p.className)} />
);

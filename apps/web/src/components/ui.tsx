import { useEffect, useId, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { useI18n } from '../lib/i18n';
import type { ApiError } from '../lib/api';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
export { cx };

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'accent';
export function Button({ variant = 'primary', size = 'md', loading, className, children, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: 'sm' | 'md' | 'lg'; loading?: boolean }) {
  const v = {
    primary: 'bg-[var(--brand)] text-white hover:brightness-110 shadow-[0_1px_0_rgba(20,33,61,.25)]',
    accent: 'bg-[var(--brand-accent)] text-[#14213d] hover:brightness-105',
    secondary: 'bg-surface text-ink border border-line hover:border-[var(--brand)]',
    ghost: 'text-ink-soft hover:text-ink hover:bg-line/50',
    danger: 'bg-rose text-white hover:brightness-110',
  }[variant];
  const s = { sm: 'h-8 px-3 text-sm', md: 'h-10 px-4', lg: 'h-12 px-6 text-[1.05rem]' }[size];
  return (
    <button {...p} disabled={p.disabled || loading} className={cx('inline-flex items-center justify-center gap-2 rounded-[var(--radius-field)] font-bold transition disabled:opacity-50 disabled:cursor-not-allowed', v, s, className)}>
      {loading && <Spinner small />}{children}
    </button>
  );
}

export function Spinner({ small }: { small?: boolean }) {
  return <span role="status" aria-label="…" className={cx('inline-block animate-spin rounded-full border-2 border-current border-t-transparent', small ? 'size-4' : 'size-6')} />;
}

export function Field({ label, hint, error, required, children, id }: { label: ReactNode; hint?: ReactNode; error?: string; required?: boolean; children: (id: string) => ReactNode; id?: string }) {
  const auto = useId(); const fid = id ?? auto;
  const { t } = useI18n();
  return (
    <div className="space-y-1.5">
      <label htmlFor={fid} className="block text-sm font-bold">
        {label}{required ? <span className="text-rose" aria-label={t('profile.required')}> *</span> : null}
      </label>
      {children(fid)}
      {hint && <p className="text-sm text-ink-soft">{hint}</p>}
      {error && <p className="text-sm text-rose">{error}</p>}
    </div>
  );
}
const fieldCls = 'w-full rounded-[var(--radius-field)] border border-line bg-surface px-3 py-2 text-ink placeholder:text-ink-soft/70 focus:border-[var(--brand)] focus:outline-none focus:ring-2 focus:ring-[var(--brand)]/20';
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(fieldCls, 'h-10', p.className)} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea rows={3} {...p} className={cx(fieldCls, 'leading-relaxed', p.className)} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(fieldCls, 'h-10', p.className)} />;

export function Checkbox({ label, checked, onChange, disabled, description }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; description?: ReactNode }) {
  const id = useId();
  return (
    <div className="flex gap-3">
      <input id={id} type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-1 size-4 shrink-0 accent-[var(--brand)]" />
      <label htmlFor={id} className="text-[0.95rem]"><span>{label}</span>{description && <span className="block text-sm text-ink-soft">{description}</span>}</label>
    </div>
  );
}

export function Badge({ tone = 'neutral', children }: { tone?: 'neutral' | 'mint' | 'rose' | 'saffron' | 'brand'; children: ReactNode }) {
  const c = { neutral: 'bg-line/60 text-ink-soft', mint: 'bg-mint-soft text-mint', rose: 'bg-rose-soft text-rose', saffron: 'bg-saffron-soft text-[#8a5a00] dark:text-saffron', brand: 'bg-[var(--brand)]/10 text-[var(--brand)]' }[tone];
  return <span className={cx('inline-flex items-center rounded-full px-2.5 py-0.5 text-[0.8rem] font-bold', c)}>{children}</span>;
}

export function Notice({ tone = 'info', children, action }: { tone?: 'info' | 'error' | 'success' | 'warn'; children: ReactNode; action?: ReactNode }) {
  const c = { info: 'border-[var(--brand)]/30 bg-[var(--brand)]/5', error: 'border-rose/40 bg-rose-soft', success: 'border-mint/40 bg-mint-soft', warn: 'border-saffron/60 bg-saffron-soft' }[tone];
  return <div role={tone === 'error' ? 'alert' : 'status'} className={cx('flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-field)] border px-4 py-3 text-[0.95rem]', c)}><div>{children}</div>{action}</div>;
}

export function ErrorNotice({ error, onRetry }: { error: ApiError | Error | null; onRetry?: () => void }) {
  const { t } = useI18n();
  if (!error) return null;
  const code = (error as ApiError).code ?? 'generic';
  const msg = t(`error.${code}`);
  return <Notice tone="error" action={onRetry && <Button size="sm" variant="secondary" onClick={onRetry}>{t('common.retry')}</Button>}>{msg.startsWith('error.') ? t('error.generic') : msg}</Notice>;
}
export function useErrorText() {
  const { t } = useI18n();
  return (e: unknown) => { const code = (e as ApiError)?.code ?? 'generic'; const m = t(`error.${code}`); return m.startsWith('error.') ? t('error.generic') : m; };
}

export function Panel({ title, action, children, className, tone }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; tone?: 'plain' | 'raised' }) {
  return (
    <section className={cx('rounded-[var(--radius-card)] border border-line', tone === 'plain' ? '' : 'bg-surface', className)}>
      {(title || action) && <header className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5"><h2 className="text-[1.05rem] font-bold">{title}</h2>{action}</header>}
      <div className="p-5">{children}</div>
    </section>
  );
}

export function PageHeader({ title, lead, action }: { title: ReactNode; lead?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-[65ch]"><h1 className="text-[clamp(1.6rem,3vw,2.2rem)] font-extrabold">{title}</h1>{lead && <p className="mt-2 text-ink-soft">{lead}</p>}</div>
      {action}
    </div>
  );
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="text-sm text-ink-soft">{label}</div>
      <div className="mt-0.5 font-display text-[1.9rem] font-extrabold tabular-nums leading-tight">{value ?? '—'}</div>
      {sub && <div className="text-sm text-ink-soft">{sub}</div>}
    </div>
  );
}

export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="rounded-[var(--radius-card)] border border-dashed border-line px-6 py-10 text-center text-ink-soft"><p className="mx-auto max-w-[50ch]">{children}</p>{action && <div className="mt-4">{action}</div>}</div>;
}

export function Loading() {
  const { t } = useI18n();
  return <div className="flex items-center gap-3 py-10 text-ink-soft"><Spinner />{t('common.loading')}</div>;
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  const { t } = useI18n();
  return (
    <dialog ref={ref} onClose={onClose} onCancel={onClose} className={cx('m-auto w-[calc(100%-2rem)] rounded-[var(--radius-card)] border border-line bg-surface p-0 text-ink backdrop:bg-[#14213d]/50', wide ? 'max-w-3xl' : 'max-w-lg')}>
      {open && <div>
        <header className="flex items-center justify-between border-b border-line px-5 py-3.5"><h2 className="text-lg font-bold">{title}</h2><button onClick={onClose} className="rounded p-1 text-ink-soft hover:text-ink" aria-label={t('common.close')}>✕</button></header>
        <div className="max-h-[75vh] overflow-y-auto p-5">{children}</div>
      </div>}
    </dialog>
  );
}

/** Jauge de score : arc de cercle, couleur selon le niveau */
export function ScoreDial({ score, size = 132, label }: { score: number | null; size?: number; label?: string }) {
  const r = 52; const c = 2 * Math.PI * r; const v = score ?? 0;
  const color = v >= 75 ? 'var(--color-mint)' : v >= 50 ? 'var(--color-saffron)' : 'var(--color-rose)';
  return (
    <div className="relative inline-grid place-items-center" style={{ width: size, height: size }}>
      <svg viewBox="0 0 120 120" width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx="60" cy="60" r={r} fill="none" stroke="var(--color-line)" strokeWidth="10" />
        <circle cx="60" cy="60" r={r} fill="none" stroke={color} strokeWidth="10" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c - (c * v) / 100} style={{ transition: 'stroke-dashoffset 1s ease' }} />
      </svg>
      <div className="absolute text-center" role="img" aria-label={`${label ?? ''} ${score ?? '—'}/100`}>
        <div className="font-display text-[2.2rem] font-extrabold leading-none tabular-nums">{score ?? '—'}</div>
        <div className="text-xs text-ink-soft">/ 100</div>
      </div>
    </div>
  );
}

/** Barre de score horizontale */
export function ScoreBar({ value, muted }: { value: number | null; muted?: boolean }) {
  const v = value ?? 0;
  const color = muted ? 'var(--color-line)' : v >= 75 ? 'var(--color-mint)' : v >= 50 ? 'var(--color-saffron)' : 'var(--color-rose)';
  return <div className="h-2 w-full overflow-hidden rounded-full bg-line/70"><div className="h-full rounded-full" style={{ width: `${v}%`, background: color, transition: 'width .8s ease' }} /></div>;
}

export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { value: T; label: ReactNode }[] }) {
  return (
    <div role="tablist" className="inline-flex flex-wrap gap-1 rounded-[var(--radius-field)] border border-line bg-surface p-1">
      {items.map((i) => (
        <button key={i.value} role="tab" aria-selected={value === i.value} onClick={() => onChange(i.value)}
          className={cx('rounded-md px-3 py-1.5 text-sm font-bold transition', value === i.value ? 'bg-[var(--brand)] text-white' : 'text-ink-soft hover:text-ink')}>{i.label}</button>
      ))}
    </div>
  );
}

export function CopyButton({ text }: { text: string }) {
  const { t } = useI18n();
  return <Button size="sm" variant="secondary" onClick={async (e) => { const b = e.currentTarget; try { await navigator.clipboard.writeText(text); b.textContent = t('common.copied'); setTimeout(() => (b.textContent = t('common.copy')), 1500); } catch { /* ignore */ } }}>{t('common.copy')}</Button>;
}

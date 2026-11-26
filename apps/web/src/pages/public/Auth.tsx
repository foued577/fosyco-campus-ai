import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useI18n } from '../../lib/i18n';
import { useAuth } from '../../lib/auth';
import { api } from '../../lib/api';
import { applyBranding } from '../../lib/theme';
import { useAsync } from '../../lib/useAsync';
import { Button, Checkbox, Field, Input, Loading, Notice, useErrorText } from '../../components/ui';
import { LangSwitch, ThemeToggle } from '../../components/Chrome';
import { Logo } from '../../components/Logo';
import type { Branding, Role } from '../../lib/types';

function AuthFrame({ children, title, brand }: { children: ReactNode; title: string; brand?: { name: string; branding: Branding } | null }) {
  const { t, lang } = useI18n();
  useEffect(() => { applyBranding(brand?.branding); return () => applyBranding(null); }, [brand]);
  const wl = brand?.branding.white_label;
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1.1fr]">
      <div className="flex flex-col px-6 py-6 sm:px-12">
        <div className="flex items-center justify-between">
          <Link to="/"><Logo name={wl ? brand?.branding.display_name || brand?.name : undefined} logoUrl={brand?.branding.logo_data_url} /></Link>
          <div className="flex gap-2"><LangSwitch /><ThemeToggle /></div>
        </div>
        <div className="mx-auto my-auto w-full max-w-sm py-12">
          {brand && !wl && <p className="mb-2 font-bold text-[var(--brand)]">{brand.branding.display_name || brand.name}</p>}
          <h1 className="mb-6 text-3xl font-extrabold">{title}</h1>
          {brand?.branding.login_message?.[lang] && <Notice>{brand.branding.login_message[lang]}</Notice>}
          <div className="mt-4">{children}</div>
        </div>
        <p className="text-sm text-ink-soft">{wl ? 'Powered by FoSyCo Campus AI' : t('brand.signature')}</p>
      </div>
      <div className="relative hidden overflow-hidden bg-ink p-12 text-paper lg:flex lg:flex-col lg:justify-end">
        <svg className="absolute -end-24 -top-24 size-[520px] opacity-90" viewBox="0 0 64 64" aria-hidden="true">
          <path d="M14 16h22a8 8 0 0 1 8 8v8a8 8 0 0 1-8 8H24l-8 7v-7.4A8 8 0 0 1 14 32z" fill="var(--brand)" />
          <path d="M50 28H32a6 6 0 0 0-6 6v6a6 6 0 0 0 6 6h10l7 6v-6.3A6 6 0 0 0 52 40v-6a6 6 0 0 0-2-6z" fill="var(--brand-accent)" />
        </svg>
        <p className="relative max-w-[18ch] font-display text-[2.6rem] font-extrabold leading-[1.05]">{t('brand.tagline')}</p>
      </div>
    </div>
  );
}

export function Login() {
  const { t } = useI18n();
  const { slug } = useParams();
  const { refresh, me } = useAuth();
  const nav = useNavigate();
  const err = useErrorText();
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const brand = useAsync(() => (slug ? api.get<{ name: string; branding: Branding }>(`/public/tenants/${slug}/branding`) : Promise.resolve(null)), [slug]);
  useEffect(() => { if (me) nav('/app', { replace: true }); }, [me, nav]);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setBusy(true); setError('');
    const f = new FormData(e.currentTarget);
    try { await api.post('/auth/login', { email: f.get('email'), password: f.get('password') }); await refresh(); nav('/app'); }
    catch (x) { setError(err(x)); } finally { setBusy(false); }
  };
  return (
    <AuthFrame title={t('auth.login.title')} brand={brand.data}>
      <form onSubmit={submit} className="space-y-4">
        <Field label={t('common.email')}>{(id) => <Input id={id} name="email" type="email" required autoComplete="email" autoFocus />}</Field>
        <Field label={t('auth.password')}>{(id) => <Input id={id} name="password" type="password" required autoComplete="current-password" />}</Field>
        {error && <Notice tone="error">{error}</Notice>}
        <Button type="submit" size="lg" className="w-full" loading={busy}>{t('auth.login.submit')}</Button>
        <div className="flex justify-between text-sm"><Link to="/forgot-password" className="font-bold text-[var(--brand)]">{t('auth.forgot')}</Link></div>
        <p className="text-sm text-ink-soft">{t('auth.noAccount')}</p>
      </form>
    </AuthFrame>
  );
}

export function ForgotPassword() {
  const { t } = useI18n(); const err = useErrorText();
  const [sent, setSent] = useState(false); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  return (
    <AuthFrame title={t('auth.forgot.title')}>
      {sent ? <Notice tone="success">{t('auth.forgot.sent')}</Notice> : (
        <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await api.post('/auth/password/forgot', { email: new FormData(e.currentTarget).get('email') }); setSent(true); } catch (x) { setError(err(x)); } finally { setBusy(false); } }}>
          <p className="text-ink-soft">{t('auth.forgot.body')}</p>
          <Field label={t('common.email')}>{(id) => <Input id={id} name="email" type="email" required autoComplete="email" />}</Field>
          {error && <Notice tone="error">{error}</Notice>}
          <Button type="submit" className="w-full" size="lg" loading={busy}>{t('auth.forgot.submit')}</Button>
        </form>
      )}
      <Link to="/login" className="mt-6 inline-block text-sm font-bold text-[var(--brand)]">{t('nav.login')}</Link>
    </AuthFrame>
  );
}

export function ResetPassword() {
  const { t } = useI18n(); const err = useErrorText();
  const [params] = useSearchParams();
  const [done, setDone] = useState(false); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  return (
    <AuthFrame title={t('auth.reset.title')}>
      {done ? <><Notice tone="success">{t('auth.reset.done')}</Notice><Link to="/login" className="mt-4 inline-block font-bold text-[var(--brand)]">{t('nav.login')}</Link></> : (
        <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await api.post('/auth/password/reset', { token: params.get('token'), password: new FormData(e.currentTarget).get('password') }); setDone(true); } catch (x) { setError(err(x)); } finally { setBusy(false); } }}>
          <Field label={t('settings.newPassword')} hint={t('auth.password.hint')}>{(id) => <Input id={id} name="password" type="password" required minLength={10} autoComplete="new-password" />}</Field>
          {error && <Notice tone="error">{error}</Notice>}
          <Button type="submit" className="w-full" size="lg" loading={busy}>{t('auth.reset.submit')}</Button>
        </form>
      )}
    </AuthFrame>
  );
}

export function Invite() {
  const { t, lang } = useI18n();
  const { token } = useParams();
  const { me, refresh } = useAuth();
  const nav = useNavigate(); const err = useErrorText();
  const inv = useAsync(() => api.get<{ email: string; role: Role; tenant: { name: string; branding: Branding }; userExists: boolean }>(`/public/invitations/${token}`), [token]);
  const [privacy, setPrivacy] = useState(false); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [needLogin, setNeedLogin] = useState(false);
  if (inv.loading) return <AuthFrame title="…"><Loading /></AuthFrame>;
  if (inv.error || !inv.data) return <AuthFrame title={t('error.invitation_invalid')}><Link to="/login" className="font-bold text-[var(--brand)]">{t('nav.login')}</Link></AuthFrame>;
  const d = inv.data;
  const accept = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setBusy(true); setError('');
    const f = new FormData(e.currentTarget);
    try {
      const r = await api.post<{ needsLogin: boolean }>(`/public/invitations/${token}/accept`, { display_name: f.get('display_name') || undefined, password: f.get('password') || undefined, locale: lang, accept_privacy: privacy });
      if (r.needsLogin) setNeedLogin(true); else { await refresh(); nav('/app'); }
    } catch (x) { setError(err(x)); } finally { setBusy(false); }
  };
  if (needLogin) return <AuthFrame title={t('auth.invite.title', { tenant: d.tenant.name })} brand={d.tenant}><Notice tone="success">{t('auth.reset.done').split('.')[0]}.</Notice><Link to="/login" className="mt-4 inline-flex h-11 items-center rounded-[10px] bg-[var(--brand)] px-5 font-bold text-white">{t('nav.login')}</Link></AuthFrame>;
  const existingNotMe = d.userExists && me?.user.email !== d.email;
  return (
    <AuthFrame title={t('auth.invite.title', { tenant: d.tenant.name })} brand={d.tenant}>
      <p className="mb-5 text-ink-soft">{t('auth.invite.as', { role: t(`role.${d.role}`).toLowerCase() })}</p>
      {existingNotMe ? (
        <><Notice>{t('auth.invite.existing', { email: d.email })}</Notice><Link to="/login" className="mt-4 inline-flex h-11 items-center rounded-[10px] bg-[var(--brand)] px-5 font-bold text-white">{t('nav.login')}</Link></>
      ) : (
        <form onSubmit={accept} className="space-y-4">
          <Field label={t('common.email')}>{(id) => <Input id={id} value={d.email} disabled readOnly />}</Field>
          {!d.userExists && <>
            <Field label={t('auth.invite.name')} required>{(id) => <Input id={id} name="display_name" required maxLength={80} autoComplete="name" />}</Field>
            <Field label={t('auth.password')} hint={t('auth.password.hint')} required>{(id) => <Input id={id} name="password" type="password" required minLength={10} autoComplete="new-password" />}</Field>
          </>}
          <Checkbox checked={privacy} onChange={setPrivacy} label={<>{t('auth.invite.privacy')} <Link to="/privacy" target="_blank" className="font-bold text-[var(--brand)] underline">{t('landing.footer.privacy')}</Link></>} />
          {error && <Notice tone="error">{error}</Notice>}
          <Button type="submit" size="lg" className="w-full" disabled={!privacy} loading={busy}>{d.userExists ? t('auth.invite.join') : t('auth.invite.accept')}</Button>
        </form>
      )}
    </AuthFrame>
  );
}

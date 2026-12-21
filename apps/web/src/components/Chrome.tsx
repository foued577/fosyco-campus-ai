import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useNavigate } from 'react-router';
import { LANGS, useI18n } from '../lib/i18n';
import { useTheme } from '../lib/theme';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import { Logo } from './Logo';
import { cx } from './ui';
import type { Lang } from '../lib/types';

export function LangSwitch({ allowed }: { allowed?: Lang[] }) {
  const { lang, setLang, t } = useI18n();
  const list = LANGS.filter((l) => !allowed || allowed.includes(l.code));
  return (
    <label className="relative">
      <span className="sr-only">{t('lang.label')}</span>
      <select value={lang} onChange={(e) => setLang(e.target.value as Lang)} className="h-9 rounded-md border border-line bg-surface px-2 text-sm font-bold">
        {list.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
      </select>
    </label>
  );
}

export function ThemeToggle() {
  const { theme, toggle } = useTheme();
  const { t } = useI18n();
  const label = theme === 'dark' ? t('theme.light') : t('theme.dark');
  return (
    <button onClick={toggle} className="grid size-9 place-items-center rounded-md border border-line bg-surface" aria-label={label} title={label}>
      {theme === 'dark'
        ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="4.5" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
        : <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" /></svg>}
    </button>
  );
}

export function PublicHeader() {
  const { t } = useI18n();
  const { me } = useAuth();
  return (
    <header className="sticky top-0 z-30 border-b border-line/70 bg-paper/85 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-5">
        <Link to="/" aria-label="FoSyCo Campus AI"><span className="sm:hidden"><Logo compact /></span><span className="hidden sm:block"><Logo /></span></Link>
        <div className="flex items-center gap-2">
          <LangSwitch /><ThemeToggle />
          <Link to={me ? '/app' : '/login'} className="ms-1 inline-flex h-9 items-center whitespace-nowrap rounded-md bg-ink px-3 text-sm font-bold text-paper sm:px-4">{me ? t('nav.dashboard') : t('nav.login')}</Link>
        </div>
      </div>
    </header>
  );
}

export function Footer() {
  const { t } = useI18n();
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-5 py-8 text-sm text-ink-soft md:flex-row md:items-center md:justify-between">
        <div><div className="font-bold text-ink">FoSyCo Campus AI</div><div>{t('brand.signature')}</div><div>{t('landing.footer.independent')}</div></div>
        <nav className="flex gap-5"><Link to="/privacy" className="hover:text-ink">{t('landing.footer.privacy')}</Link><Link to="/legal" className="hover:text-ink">{t('landing.footer.legal')}</Link></nav>
      </div>
    </footer>
  );
}

type NavItem = { to: string; label: string; icon: ReactNode; end?: boolean };
const I = (d: string) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const icons = {
  home: I('M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z'),
  chat: I('M4 5h16v11H8l-4 4z'), clock: I('M12 7v5l3 2M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18z'),
  chart: I('M4 20V10M10 20V4M16 20v-7M22 20H2'), user: I('M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0'),
  compass: I('M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15.5 8.5l-2 5-5 2 2-5z'), book: I('M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 5v16'),
  gear: I('M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 14H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10 3V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.7 1.7 0 0 0 21 10h0a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z'),
  users: I('M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M16 3.1a4 4 0 0 1 0 7.8M22 21a7 7 0 0 0-4-6.3'),
  layers: I('M12 3l9 5-9 5-9-5zM3 13l9 5 9-5'), check: I('M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9'),
  brush: I('M9.1 14.9 3 21M14 4l6 6-8 8-6-6zM18 2l4 4'), list: I('M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01'),
  building: I('M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16M16 9h2a2 2 0 0 1 2 2v10M2 21h20M8 7h4M8 11h4M8 15h4'),
  tag: I('M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8zM7.5 7.5h.01'), inbox: I('M22 12h-6l-2 3h-4l-2-3H2M5.5 5h13L22 12v7H2v-7z'),
  pulse: I('M22 12h-4l-3 9L9 3l-3 9H2'),
};

export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { me, logout, refresh } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [aiDown, setAiDown] = useState<false | 'down' | 'not_hosted'>(false);
  const role = me?.role; const isSuper = me?.isSuper;
  const tenant = me?.tenant;
  const wl = tenant?.branding?.white_label && tenant.entitlements.features.white_label;

  useEffect(() => {
    if (!role) return;
    let live = true;
    const check = () => api.get<{ ai: { available: boolean; hosted: boolean } }>('/system/status')
      .then((s) => live && setAiDown(s.ai.available ? false : s.ai.hosted ? 'down' : 'not_hosted')).catch(() => {});
    check(); const id = setInterval(check, 60_000);
    return () => { live = false; clearInterval(id); };
  }, [role]);

  const items: NavItem[] = role === 'student' ? [
    { to: '/app', label: t('nav.dashboard'), icon: icons.home, end: true },
    { to: '/app/practice', label: t('nav.practice'), icon: icons.chat },
    { to: '/app/history', label: t('nav.history'), icon: icons.clock },
    { to: '/app/progress', label: t('nav.progress'), icon: icons.chart },
    { to: '/app/analyzer', label: t('nav.analyzer'), icon: icons.compass },
    { to: '/app/profile', label: t('nav.profile'), icon: icons.user },
    { to: '/app/resources', label: t('nav.resources'), icon: icons.book },
    { to: '/app/settings', label: t('nav.settings'), icon: icons.gear },
  ] : role === 'admin' || role === 'collaborator' ? [
    { to: '/app', label: t('nav.dashboard'), icon: icons.chart, end: true },
    { to: '/app/staff/members', label: t('nav.members'), icon: icons.users },
    { to: '/app/staff/scenarios', label: t('nav.scenarios'), icon: icons.layers },
    { to: '/app/staff/assignments', label: t('nav.assignments'), icon: icons.check },
    { to: '/app/resources', label: t('nav.resources'), icon: icons.book },
    ...(role === 'admin' ? [
      { to: '/app/staff/branding', label: t('nav.branding'), icon: icons.brush },
      { to: '/app/staff/audit', label: t('nav.audit'), icon: icons.list },
    ] : []),
    { to: '/app/settings', label: t('nav.settings'), icon: icons.gear },
  ] : [];
  const superItems: NavItem[] = isSuper ? [
    { to: '/app/super', label: t('super.overview'), icon: icons.pulse, end: true },
    { to: '/app/super/tenants', label: t('nav.tenants'), icon: icons.building },
    { to: '/app/super/sales', label: t('nav.sales'), icon: icons.inbox },
    { to: '/app/super/plans', label: t('nav.plans'), icon: icons.tag },
    { to: '/app/super/users', label: t('nav.users'), icon: icons.users },
    { to: '/app/super/resources', label: t('nav.resources'), icon: icons.book },
    { to: '/app/super/audit', label: t('nav.audit'), icon: icons.list },
  ] : [];

  const switchTenant = async (id: string) => { await api.post('/auth/switch-tenant', { tenantId: id }); await refresh(); nav('/app'); };
  const link = (i: NavItem) => (
    <NavLink key={i.to} to={i.to} end={i.end} onClick={() => setOpen(false)}
      className={({ isActive }) => cx('flex items-center gap-3 rounded-md px-3 py-2 text-[0.95rem] font-bold transition', isActive ? 'bg-[var(--brand)] text-white' : 'text-ink-soft hover:bg-line/50 hover:text-ink')}>
      {i.icon}<span>{i.label}</span>
    </NavLink>
  );

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[260px_1fr] print:block">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-50 focus:rounded focus:bg-surface focus:p-2">{t('nav.skip')}</a>
      <aside className={cx('print:hidden fixed inset-y-0 start-0 z-40 flex w-[260px] flex-col border-e border-line bg-surface transition-transform lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0', open ? 'translate-x-0' : 'max-lg:ltr:-translate-x-full max-lg:rtl:translate-x-full')}>
        <div className="flex h-16 items-center px-5"><Link to="/app"><Logo name={wl ? (tenant?.branding.display_name || tenant?.name) : undefined} logoUrl={wl ? tenant?.branding.logo_data_url : undefined} /></Link></div>
        {tenant && !wl && <div className="mx-5 mb-3 truncate rounded-md bg-paper px-3 py-2 text-sm"><span className="text-ink-soft">{t(`role.${role}`)}</span><br /><span className="font-bold">{tenant.branding.display_name || tenant.name}</span></div>}
        <nav className="flex-1 space-y-1 overflow-y-auto px-3" aria-label="Navigation">
          {items.map(link)}
          {superItems.length > 0 && <>
            <div className="px-3 pb-1 pt-5 text-sm font-bold text-ink-soft">{t('role.super')}</div>
            {superItems.map(link)}
          </>}
        </nav>
        <div className="space-y-3 border-t border-line p-4">
          {me && me.memberships.length > 1 && (
            <select aria-label={t('nav.switch')} value={tenant?.id ?? ''} onChange={(e) => switchTenant(e.target.value)} className="h-9 w-full rounded-md border border-line bg-surface px-2 text-sm">
              {me.memberships.map((m) => <option key={m.tenantId} value={m.tenantId}>{m.name} · {t(`role.${m.role}`)}</option>)}
            </select>
          )}
          <div className="flex items-center gap-2"><LangSwitch allowed={tenant?.settings?.languages} /><ThemeToggle /></div>
          <div className="text-sm"><div className="truncate font-bold">{me?.user.display_name}</div><div className="truncate text-ink-soft">{me?.user.email}</div></div>
          <button onClick={async () => { await logout(); nav('/login'); }} className="text-sm font-bold text-ink-soft hover:text-ink">{t('nav.logout')}</button>
          {wl && <div className="text-xs text-ink-soft">Powered by FoSyCo Campus AI</div>}
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-[#14213d]/40 lg:hidden" onClick={() => setOpen(false)} />}
      <div className="min-w-0">
        <div className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-line bg-paper/90 px-4 backdrop-blur lg:hidden print:hidden">
          <button onClick={() => setOpen(true)} className="grid size-9 place-items-center rounded-md border border-line" aria-label="Menu">{I('M3 6h18M3 12h18M3 18h18')}</button>
          <Logo compact />
        </div>
        {aiDown && <div className="print:hidden border-b border-saffron/50 bg-saffron-soft px-5 py-2.5 text-sm" role="status">{t(aiDown === 'not_hosted' ? 'banner.aiNotHosted' : 'banner.aiDown')}</div>}
        <main id="main" className="mx-auto max-w-6xl px-5 py-8 lg:px-10 print:max-w-none print:p-0">{children}</main>
      </div>
    </div>
  );
}

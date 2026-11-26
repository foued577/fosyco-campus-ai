import { useEffect, useState } from 'react';
import { useI18n } from "../../lib/i18n";
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { applyBranding } from '../../lib/theme';
import { useAsync } from '../../lib/useAsync';
import { Button, Checkbox, CopyButton, ErrorNotice, Field, Input, Loading, Notice, PageHeader, Panel, Select, Stat, Textarea, useErrorText } from '../../components/ui';
import type { Branding as B, Entitlements, Lang, Mode, TenantSettings } from '../../lib/types';

interface Tenant { slug: string; name: string; branding: B; settings: TenantSettings; contact: Record<string, string>; entitlements: Entitlements; usage: { students: number; staff: number; simulations_this_month: number } }
const LANG_NAMES: Record<Lang, string> = { fr: 'Français', en: 'English', ar: 'العربية' };

export default function Branding() {
  const { t } = useI18n(); const err = useErrorText();
  const { refresh } = useAuth();
  const { data, error, loading, reload } = useAsync(() => api.get<Tenant>('/tenant'));
  const [b, setB] = useState<B>({}); const [s, setS] = useState<TenantSettings>({}); const [c, setC] = useState<Record<string, string>>({}); const [name, setName] = useState('');
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { if (data) { setB(data.branding); setS(data.settings); setC(data.contact); setName(data.name); } }, [data]);
  useEffect(() => { applyBranding(b); }, [b]);
  if (loading) return <Loading />;
  if (error || !data) return <ErrorNotice error={error} onRetry={reload} />;
  const wlAllowed = data.entitlements.features.white_label;
  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      await api.patch('/tenant', { name, branding: { ...b, white_label: wlAllowed ? Boolean(b.white_label) : undefined }, settings: s, contact: Object.fromEntries(Object.entries(c).filter(([, v]) => v)) });
      await refresh(); setMsg({ tone: 'success', text: t('common.saved') });
    } catch (e) { setMsg({ tone: 'error', text: err(e) }); } finally { setBusy(false); }
  };
  const onLogo = (f: File) => {
    if (f.size > 200_000) { setMsg({ tone: 'error', text: t('staff.branding.logo') }); return; }
    const r = new FileReader(); r.onload = () => setB({ ...b, logo_data_url: String(r.result) }); r.readAsDataURL(f);
  };
  const toggle = <T extends string>(arr: T[] | undefined, v: T, on: boolean): T[] => { const a = new Set<T>(arr ?? []); if (on) a.add(v); else a.delete(v); return [...a]; };
  const loginUrl = `${window.location.origin}/login/${data.slug}`;
  const lim = data.entitlements.limits;
  return (
    <div className="space-y-6">
      <PageHeader title={t('staff.branding.title')} action={<Button onClick={save} loading={busy}>{t('common.save')}</Button>} />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <Panel title={t('staff.settings.plan')}>
        <div className="grid grid-cols-2 gap-6 md:grid-cols-4">
          <Stat label={t('super.tenant.plan')} value={data.entitlements.plan ? data.entitlements.plan[0].toUpperCase() + data.entitlements.plan.slice(1) : '—'} />
          <Stat label={t('staff.quota.students')} value={`${data.usage.students} / ${lim.max_students ?? '∞'}`} />
          <Stat label={t('staff.quota.staff')} value={`${data.usage.staff} / ${lim.max_staff ?? '∞'}`} />
          <Stat label={t('staff.quota.sims')} value={`${data.usage.simulations_this_month} / ${lim.monthly_simulations ?? '∞'}`} />
        </div>
      </Panel>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title={t('staff.branding.identity')}>
          <div className="space-y-4">
            <Field label={t('common.name')}>{(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
            <Field label={t('staff.branding.displayName')}>{(id) => <Input id={id} value={b.display_name ?? ''} onChange={(e) => setB({ ...b, display_name: e.target.value })} />}</Field>
            <Field label={t('staff.branding.logo')}>{(id) => <div className="flex items-center gap-4">{b.logo_data_url && <img src={b.logo_data_url} alt="" className="h-12 max-w-40 rounded border border-line object-contain p-1" />}<input id={id} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={(e) => e.target.files?.[0] && onLogo(e.target.files[0])} />{b.logo_data_url && <Button size="sm" variant="ghost" onClick={() => setB({ ...b, logo_data_url: null })}>{t('common.delete')}</Button>}</div>}</Field>
            <div className="grid grid-cols-2 gap-4">
              <Field label={t('staff.branding.primary')}>{(id) => <div className="flex gap-2"><input id={id} type="color" value={b.primary_color ?? '#3b4cca'} onChange={(e) => setB({ ...b, primary_color: e.target.value })} className="h-10 w-12 rounded border border-line" /><Input value={b.primary_color ?? ''} placeholder="#3b4cca" onChange={(e) => /^#[0-9a-fA-F]{0,6}$/.test(e.target.value) && setB({ ...b, primary_color: e.target.value })} /></div>}</Field>
              <Field label={t('staff.branding.accent')}>{(id) => <div className="flex gap-2"><input id={id} type="color" value={b.accent_color ?? '#f2b33d'} onChange={(e) => setB({ ...b, accent_color: e.target.value })} className="h-10 w-12 rounded border border-line" /><Input value={b.accent_color ?? ''} placeholder="#f2b33d" onChange={(e) => /^#[0-9a-fA-F]{0,6}$/.test(e.target.value) && setB({ ...b, accent_color: e.target.value })} /></div>}</Field>
            </div>
            <Checkbox checked={Boolean(b.white_label)} disabled={!wlAllowed} onChange={(v) => setB({ ...b, white_label: v })} label={t('staff.branding.whiteLabel')} description={wlAllowed ? t('staff.branding.whiteLabel.d') : t('staff.branding.whiteLabel.na')} />
            <div className="rounded-md bg-paper p-3 text-sm"><p className="mb-2 font-bold">{t('staff.branding.loginUrl')}</p><div className="flex items-center gap-2"><code className="truncate">{loginUrl}</code><CopyButton text={loginUrl} /></div></div>
          </div>
        </Panel>
        <Panel title={t('staff.branding.welcome')}>
          <div className="space-y-4">
            {(['fr', 'en', 'ar'] as Lang[]).map((l) => <Field key={l} label={`${t('staff.branding.welcome')} (${LANG_NAMES[l]})`}>{(id) => <Textarea id={id} dir={l === 'ar' ? 'rtl' : 'ltr'} maxLength={600} value={b.welcome_message?.[l] ?? ''} onChange={(e) => setB({ ...b, welcome_message: { ...b.welcome_message, [l]: e.target.value } })} />}</Field>)}
            {(['fr', 'en', 'ar'] as Lang[]).map((l) => <Field key={l} label={`${t('staff.branding.login')} (${LANG_NAMES[l]})`}>{(id) => <Input id={id} dir={l === 'ar' ? 'rtl' : 'ltr'} maxLength={400} value={b.login_message?.[l] ?? ''} onChange={(e) => setB({ ...b, login_message: { ...b.login_message, [l]: e.target.value } })} />}</Field>)}
          </div>
        </Panel>
        <Panel title={t('staff.settings.pedagogy')}>
          <div className="space-y-5">
            <fieldset><legend className="mb-2 text-sm font-bold">{t('staff.settings.languages')}</legend><div className="flex flex-wrap gap-4">{(['fr', 'en', 'ar'] as Lang[]).map((l) => <Checkbox key={l} label={LANG_NAMES[l]} checked={(s.languages ?? ['fr', 'en', 'ar']).includes(l)} onChange={(v) => { const next = toggle<Lang>(s.languages ?? ['fr', 'en', 'ar'], l, v); if (next.length) setS({ ...s, languages: next }); }} />)}</div></fieldset>
            <fieldset><legend className="mb-2 text-sm font-bold">{t('staff.settings.modes')}</legend><div className="flex flex-wrap gap-4">{(['text', 'voice', 'avatar'] as Mode[]).map((m) => <Checkbox key={m} label={t(`mode.${m}`)} checked={(s.allowed_modes ?? ['text', 'voice', 'avatar']).includes(m)} onChange={(v) => { const next = toggle<Mode>(s.allowed_modes ?? ['text', 'voice', 'avatar'], m, v); if (next.length) setS({ ...s, allowed_modes: next }); }} />)}</div></fieldset>
            <Field label={t('staff.settings.defaultLevel')}>{(id) => <Select id={id} value={s.default_level ?? 'intermediate'} onChange={(e) => setS({ ...s, default_level: e.target.value as TenantSettings['default_level'] })}>{(['beginner', 'intermediate', 'advanced', 'expert'] as const).map((l) => <option key={l} value={l}>{t(`level.${l}`)}</option>)}</Select>}</Field>
            <Checkbox checked={Boolean(s.collaborators_see_all)} onChange={(v) => setS({ ...s, collaborators_see_all: v })} label={t('staff.settings.seeAll')} description={t('staff.settings.seeAll.d')} />
            <Field label={t('staff.settings.retention')} hint={t('staff.settings.retention.d')}>{(id) => <Input id={id} type="number" min={30} max={3650} value={s.data_retention_days ?? ''} onChange={(e) => setS({ ...s, data_retention_days: e.target.value === '' ? null : Number(e.target.value) })} />}</Field>
            <Field label={t('staff.settings.notes')} hint={t('scenario.guidance.d')}>{(id) => <Textarea id={id} lang="fr" rows={4} maxLength={2000} value={s.pedagogical_notes ?? ''} onChange={(e) => setS({ ...s, pedagogical_notes: e.target.value })} />}</Field>
          </div>
        </Panel>
        <Panel title={t('staff.settings.contact')}>
          <div className="space-y-4">
            <Field label={t('common.email')}>{(id) => <Input id={id} type="email" value={c.email ?? ''} onChange={(e) => setC({ ...c, email: e.target.value })} />}</Field>
            <Field label={t('landing.contact.phone')}>{(id) => <Input id={id} value={c.phone ?? ''} onChange={(e) => setC({ ...c, phone: e.target.value })} />}</Field>
            <Field label="Site web">{(id) => <Input id={id} type="url" value={c.website ?? ''} onChange={(e) => setC({ ...c, website: e.target.value })} />}</Field>
            <Field label="Adresse">{(id) => <Textarea id={id} value={c.address ?? ''} onChange={(e) => setC({ ...c, address: e.target.value })} />}</Field>
          </div>
        </Panel>
      </div>
    </div>
  );
}

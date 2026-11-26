import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { formatDate, useI18n } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { Badge, Button, CopyButton, ErrorNotice, Field, Input, Loading, Modal, Notice, PageHeader, Panel, Select, Stat, Textarea, useErrorText } from '../../components/ui';
import type { Entitlements } from '../../lib/types';

const FEATURES = ['text_mode', 'voice_mode', 'avatar_mode', 'custom_scenarios', 'white_label', 'analytics_export'];
interface D {
  id: string; slug: string; name: string; status: string; quota_overrides: Record<string, number | null>; feature_overrides: Record<string, boolean>;
  licenses: { id: string; plan: string; starts_at: string; ends_at: string | null; seats: number | null; status: string; notes: string }[];
  admins: { id: string; email: string; display_name: string; role: string; status: string }[];
  entitlements: Entitlements; usage: { students: number; staff: number; simulations_this_month: number };
}

export default function TenantDetail() {
  const { id } = useParams(); const nav = useNavigate();
  const { t, lang } = useI18n(); const err = useErrorText();
  const { data, error, loading, reload } = useAsync(() => api.get<D>(`/super/tenants/${id}`), [id]);
  const [q, setQ] = useState<Record<string, string>>({}); const [f, setF] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [link, setLink] = useState(''); const [del, setDel] = useState(false); const [confirm, setConfirm] = useState('');
  useEffect(() => {
    if (!data) return;
    setQ(Object.fromEntries(['max_students', 'max_staff', 'monthly_simulations'].map((k) => [k, data.quota_overrides[k] == null ? '' : String(data.quota_overrides[k])])));
    setF(Object.fromEntries(FEATURES.map((k) => [k, k in data.feature_overrides ? String(data.feature_overrides[k]) : ''])));
  }, [data]);
  if (loading) return <Loading />;
  if (error || !data) return <ErrorNotice error={error} onRetry={reload} />;
  const run = async (fn: () => Promise<unknown>) => { setMsg(null); try { await fn(); setMsg({ tone: 'success', text: t('common.saved') }); reload(); } catch (e) { setMsg({ tone: 'error', text: err(e) }); } };
  const saveOverrides = () => run(() => api.patch(`/super/tenants/${id}`, {
    quota_overrides: Object.fromEntries(Object.entries(q).filter(([, v]) => v !== '').map(([k, v]) => [k, Number(v)])),
    feature_overrides: Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '').map(([k, v]) => [k, v === 'true'])),
  }));
  return (
    <div className="space-y-6">
      <PageHeader title={data.name} lead={`/${data.slug}`} action={
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => run(() => api.patch(`/super/tenants/${id}`, { status: data.status === 'active' ? 'suspended' : 'active' }))}>{data.status === 'active' ? t('super.tenant.suspend') : t('super.tenant.activate')}</Button>
          <Button variant="danger" onClick={() => setDel(true)}>{t('common.delete')}</Button>
        </div>} />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <section className="grid grid-cols-2 gap-6 rounded-[var(--radius-card)] border border-line bg-surface p-6 md:grid-cols-4">
        <Stat label={t('common.status')} value={<Badge tone={data.status === 'active' ? 'mint' : 'rose'}>{t(`status.${data.status}`)}</Badge>} />
        <Stat label={t('staff.quota.students')} value={`${data.usage.students}/${data.entitlements.limits.max_students ?? '∞'}`} />
        <Stat label={t('staff.quota.staff')} value={`${data.usage.staff}/${data.entitlements.limits.max_staff ?? '∞'}`} />
        <Stat label={t('staff.quota.sims')} value={`${data.usage.simulations_this_month}/${data.entitlements.limits.monthly_simulations ?? '∞'}`} />
      </section>
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title={`${t('super.tenant.plan')} · ${t('super.quotas')}`}>
          <div className="space-y-4">
            <Field label={t('super.tenant.plan')}>{(fid) => <Select id={fid} value={data.entitlements.plan ?? ''} onChange={(e) => run(() => api.patch(`/super/tenants/${id}`, { plan_code: e.target.value }))}><option value="starter">Starter</option><option value="professional">Professional</option><option value="enterprise">Enterprise</option></Select>}</Field>
            <div className="grid grid-cols-3 gap-3">
              {(['max_students', 'max_staff', 'monthly_simulations'] as const).map((k) => <Field key={k} label={t(k === 'max_students' ? 'staff.quota.students' : k === 'max_staff' ? 'staff.quota.staff' : 'staff.quota.sims')}>{(fid) => <Input id={fid} type="number" min={0} value={q[k] ?? ''} onChange={(e) => setQ({ ...q, [k]: e.target.value })} />}</Field>)}
            </div>
            <h3 className="pt-2 font-bold">{t('super.features')}</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {FEATURES.map((k) => <label key={k} className="flex items-center justify-between gap-2 text-sm"><span>{t(`feature.${k}`)} {data.entitlements.features[k] ? '✓' : '✕'}</span><select value={f[k] ?? ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} className="h-8 rounded border border-line bg-surface px-1"><option value="">{t('super.feature.inherit')}</option><option value="true">{t('common.yes')}</option><option value="false">{t('common.no')}</option></select></label>)}
            </div>
            <Button onClick={saveOverrides}>{t('common.save')}</Button>
          </div>
        </Panel>
        <Panel title={t('super.licenses')}>
          <ul className="mb-5 divide-y divide-line">{data.licenses.map((l) => <li key={l.id} className="flex justify-between gap-3 py-2 text-sm"><span><b className="capitalize">{l.plan}</b> · {formatDate(l.starts_at, lang)} → {l.ends_at ? formatDate(l.ends_at, lang) : '∞'}{l.seats && ` · ${l.seats}`}{l.notes && <span className="block text-ink-soft">{l.notes}</span>}</span><Badge tone={l.status === 'active' ? 'mint' : 'neutral'}>{l.status}</Badge></li>)}</ul>
          <form className="grid grid-cols-2 gap-3" onSubmit={(e) => { e.preventDefault(); const x = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>; run(() => api.post(`/super/tenants/${id}/licenses`, { plan_code: x.plan_code, starts_at: x.starts_at, ends_at: x.ends_at || null, seats: x.seats ? Number(x.seats) : null, notes: x.notes })); }}>
            <Field label={t('super.tenant.plan')}>{(fid) => <Select id={fid} name="plan_code"><option value="starter">Starter</option><option value="professional">Professional</option><option value="enterprise">Enterprise</option></Select>}</Field>
            <Field label={t('super.license.seats')}>{(fid) => <Input id={fid} name="seats" type="number" min={1} />}</Field>
            <Field label={t('super.license.start')}>{(fid) => <Input id={fid} name="starts_at" type="date" required defaultValue={new Date().toISOString().slice(0, 10)} />}</Field>
            <Field label={t('super.license.end')}>{(fid) => <Input id={fid} name="ends_at" type="date" />}</Field>
            <div className="col-span-2"><Field label={t('super.license.notes')}>{(fid) => <Textarea id={fid} name="notes" rows={2} />}</Field></div>
            <div><Button type="submit" variant="secondary">{t('super.license.add')}</Button></div>
          </form>
        </Panel>
        <Panel title={t('staff.quota.staff')}>
          <ul className="mb-4 divide-y divide-line">{data.admins.map((a) => <li key={a.id} className="flex justify-between py-2"><span><b>{a.display_name}</b> <span className="text-sm text-ink-soft">{a.email}</span></span><Badge>{t(`role.${a.role}`)}</Badge></li>)}</ul>
          <form className="flex items-end gap-2" onSubmit={async (e) => { e.preventDefault(); try { const r = await api.post<{ link: string; delivered: boolean }>(`/super/tenants/${id}/admin-invitation`, { email: new FormData(e.currentTarget).get('email') }); setLink(r.delivered ? '' : r.link); setMsg({ tone: 'success', text: t('staff.invite.mailed') }); } catch (x) { setMsg({ tone: 'error', text: err(x) }); } }}>
            <div className="flex-1"><Field label={t('super.tenant.adminEmail')}>{(fid) => <Input id={fid} name="email" type="email" required />}</Field></div><Button type="submit">{t('staff.invite')}</Button>
          </form>
          {link && <div className="mt-3 flex items-center gap-2"><code className="truncate rounded bg-paper px-2 py-1 text-xs">{link}</code><CopyButton text={link} /></div>}
        </Panel>
      </div>
      <Modal open={del} onClose={() => setDel(false)} title={t('super.tenant.delete')}>
        <p>{t('super.tenant.delete.body', { slug: data.slug })}</p>
        <Input className="mt-4" value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-label="confirmation" />
        <div className="mt-5 flex justify-end gap-2"><Button variant="ghost" onClick={() => setDel(false)}>{t('common.cancel')}</Button><Button variant="danger" disabled={confirm !== data.slug} onClick={async () => { await api.del(`/super/tenants/${id}`, { confirm_slug: confirm }); nav('/app/super/tenants'); }}>{t('common.delete')}</Button></div>
      </Modal>
    </div>
  );
}

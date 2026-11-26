import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { formatDate, useI18n } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { Badge, Button, CopyButton, ErrorNotice, Field, Input, Loading, Modal, Notice, PageHeader, Select, useErrorText } from '../../components/ui';

interface T { id: string; slug: string; name: string; status: string; plan: string; students: number; staff: number; simulations_this_month: number; created_at: string }

export function CreateTenant({ open, onClose, prefill }: { open: boolean; onClose: () => void; prefill?: { name?: string; email?: string; salesId?: string } }) {
  const { t } = useI18n(); const err = useErrorText(); const nav = useNavigate();
  const [res, setRes] = useState<null | { id: string; admin_invite_link: string; delivered: boolean }>(null);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [name, setName] = useState(prefill?.name ?? '');
  const slugify = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);
  return (
    <Modal open={open} onClose={() => { setRes(null); onClose(); }} title={t('super.tenant.new')}>
      {res ? (
        <div className="space-y-4">
          <Notice tone="success">{t('super.tenant.created')}</Notice>
          {!res.delivered && <div><p className="mb-2 text-sm font-bold">{t('super.tenant.inviteLink')}</p><div className="flex items-center gap-2"><code className="truncate rounded bg-paper px-2 py-1 text-xs">{res.admin_invite_link}</code><CopyButton text={res.admin_invite_link} /></div><p className="mt-2 text-sm text-ink-soft">{t('staff.invite.noMail')}</p></div>}
          <div className="flex justify-end"><Button onClick={() => nav(`/app/super/tenants/${res.id}`)}>{t('common.view')}</Button></div>
        </div>
      ) : (
        <form className="space-y-4" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setError('');
          const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
          try { setRes(await api.post('/super/tenants', { name: f.name, slug: f.slug, plan_code: f.plan_code, admin_email: f.admin_email, license_ends_at: f.license_ends_at || null, sales_request_id: prefill?.salesId })); }
          catch (x) { setError(err(x)); } finally { setBusy(false); }
        }}>
          <Field label={t('common.name')} required>{(id) => <Input id={id} name="name" required minLength={2} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <Field label={t('super.tenant.slug')} required hint="a-z, 0-9, -">{(id) => <Input id={id} name="slug" required pattern="[a-z0-9][a-z0-9\-]{1,48}[a-z0-9]" defaultValue="" placeholder={slugify(name)} onFocus={(e) => { if (!e.currentTarget.value) e.currentTarget.value = slugify(name); }} />}</Field>
          <Field label={t('super.tenant.adminEmail')} required>{(id) => <Input id={id} name="admin_email" type="email" required defaultValue={prefill?.email} />}</Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('super.tenant.plan')}>{(id) => <Select id={id} name="plan_code" defaultValue="professional"><option value="starter">Starter</option><option value="professional">Professional</option><option value="enterprise">Enterprise</option></Select>}</Field>
            <Field label={t('super.tenant.licenseEnd')}>{(id) => <Input id={id} name="license_ends_at" type="date" />}</Field>
          </div>
          {error && <Notice tone="error">{error}</Notice>}
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" loading={busy}>{t('common.create')}</Button></div>
        </form>
      )}
    </Modal>
  );
}

export default function Tenants() {
  const { t, lang } = useI18n();
  const { data, error, loading, reload } = useAsync(() => api.get<T[]>('/super/tenants'));
  const [open, setOpen] = useState(false);
  if (loading) return <Loading />;
  if (error || !data) return <ErrorNotice error={error} onRetry={reload} />;
  return (
    <div>
      <PageHeader title={t('super.tenants')} action={<Button onClick={() => setOpen(true)}>{t('super.tenant.new')}</Button>} />
      <div className="overflow-x-auto rounded-[var(--radius-card)] border border-line bg-surface">
        <table className="w-full text-[0.95rem]">
          <thead className="border-b border-line text-sm text-ink-soft"><tr><th className="p-3 text-start">{t('common.name')}</th><th className="p-3 text-start">{t('super.tenant.plan')}</th><th className="p-3 text-end">{t('staff.quota.students')}</th><th className="p-3 text-end">{t('staff.quota.staff')}</th><th className="p-3 text-end">{t('staff.quota.sims')}</th><th className="p-3 text-start">{t('common.status')}</th><th className="p-3 text-start">{t('common.date')}</th></tr></thead>
          <tbody className="divide-y divide-line">
            {data.map((x) => (
              <tr key={x.id}><td className="p-3"><Link to={`/app/super/tenants/${x.id}`} className="font-bold hover:text-[var(--brand)]">{x.name}</Link><div className="text-sm text-ink-soft">/{x.slug}</div></td>
                <td className="p-3 capitalize">{x.plan ?? '—'}</td><td className="p-3 text-end tabular-nums">{x.students}</td><td className="p-3 text-end tabular-nums">{x.staff}</td><td className="p-3 text-end tabular-nums">{x.simulations_this_month}</td>
                <td className="p-3"><Badge tone={x.status === 'active' ? 'mint' : 'rose'}>{t(`status.${x.status}`)}</Badge></td><td className="p-3 text-sm text-ink-soft">{formatDate(x.created_at, lang)}</td></tr>
            ))}
            {data.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-ink-soft">{t('common.none')}</td></tr>}
          </tbody>
        </table>
      </div>
      <CreateTenant open={open} onClose={() => { setOpen(false); reload(); }} />
    </div>
  );
}

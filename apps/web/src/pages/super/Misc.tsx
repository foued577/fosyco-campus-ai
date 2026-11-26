import { useState } from 'react';
import { formatDate, useI18n } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { Badge, Button, ErrorNotice, Field, Input, Loading, Notice, PageHeader, Panel, Select, Textarea, useErrorText } from '../../components/ui';
import { CreateTenant } from './Tenants';

export function Plans() {
  const { t } = useI18n(); const err = useErrorText();
  const { data, error, loading, reload } = useAsync(() => api.get<{ code: string; name: string; description: string; limits: Record<string, number | null>; features: Record<string, boolean>; is_active: boolean }[]>('/super/plans'));
  const [msg, setMsg] = useState('');
  if (loading) return <Loading />;
  if (error || !data) return <ErrorNotice error={error} onRetry={reload} />;
  return (
    <div className="space-y-6">
      <PageHeader title={t('nav.plans')} lead="Facturation non activée : les offres définissent les quotas et fonctionnalités. La table licenses et les champs de plan sont prêts pour brancher un module de paiement." />
      {msg && <Notice>{msg}</Notice>}
      <div className="grid gap-6 lg:grid-cols-3">
        {data.map((p) => (
          <Panel key={p.code} title={p.name}>
            <form className="space-y-3" onSubmit={async (e) => {
              e.preventDefault(); const f = new FormData(e.currentTarget);
              const num = (k: string) => (f.get(k) === '' ? null : Number(f.get(k)));
              try {
                await api.patch(`/super/plans/${p.code}`, { name: f.get('name'), description: f.get('description'), limits: { max_students: num('max_students'), max_staff: num('max_staff'), monthly_simulations: num('monthly_simulations') }, features: Object.fromEntries(Object.keys(p.features).map((k) => [k, f.get(`f_${k}`) === 'on'])) });
                setMsg(t('common.saved')); reload();
              } catch (x) { setMsg(err(x)); }
            }}>
              <Field label={t('common.name')}>{(id) => <Input id={id} name="name" defaultValue={p.name} />}</Field>
              <Field label="Description">{(id) => <Textarea id={id} name="description" defaultValue={p.description} />}</Field>
              {(['max_students', 'max_staff', 'monthly_simulations'] as const).map((k) => <Field key={k} label={t(k === 'max_students' ? 'staff.quota.students' : k === 'max_staff' ? 'staff.quota.staff' : 'staff.quota.sims')} hint={t('common.unlimited') + ' = vide'}>{(id) => <Input id={id} name={k} type="number" min={0} defaultValue={p.limits[k] ?? ''} />}</Field>)}
              {Object.entries(p.features).map(([k, v]) => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" name={`f_${k}`} defaultChecked={v} className="accent-[var(--brand)]" />{t(`feature.${k}`)}</label>)}
              <Button type="submit" size="sm">{t('common.save')}</Button>
            </form>
          </Panel>
        ))}
      </div>
    </div>
  );
}

export function Users() {
  const { t, lang } = useI18n(); const err = useErrorText();
  const [search, setSearch] = useState('');
  const { data, error, loading, reload } = useAsync(() => api.get<{ id: string; email: string; display_name: string; status: string; is_super_admin: boolean; last_login_at: string | null; memberships: { tenant: string; role: string; status: string }[] }[]>(`/super/users${search ? `?search=${encodeURIComponent(search)}` : ''}`), [search]);
  return (
    <div>
      <PageHeader title={t('nav.users')} action={<Input type="search" placeholder={t('common.search')} aria-label={t('common.search')} value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-xs" />} />
      {loading && !data ? <Loading /> : error ? <ErrorNotice error={error} onRetry={reload} /> : (
        <div className="overflow-x-auto rounded-[var(--radius-card)] border border-line bg-surface">
          <table className="w-full text-[0.95rem]">
            <thead className="border-b border-line text-sm text-ink-soft"><tr><th className="p-3 text-start">{t('common.name')}</th><th className="p-3 text-start">{t('nav.tenants')}</th><th className="p-3 text-start">{t('staff.lastLogin')}</th><th className="p-3 text-start">{t('common.status')}</th><th className="p-3" /></tr></thead>
            <tbody className="divide-y divide-line">
              {data!.map((u) => (
                <tr key={u.id}><td className="p-3"><b>{u.display_name}</b> {u.is_super_admin && <Badge tone="saffron">Super Admin</Badge>}<div className="text-sm text-ink-soft">{u.email}</div></td>
                  <td className="p-3 text-sm">{u.memberships.map((m, i) => <div key={i}>{m.tenant} · {t(`role.${m.role}`)}</div>)}</td>
                  <td className="p-3 text-sm text-ink-soft">{u.last_login_at ? formatDate(u.last_login_at, lang) : '—'}</td>
                  <td className="p-3"><Badge tone={u.status === 'active' ? 'mint' : 'neutral'}>{t(`status.${u.status}`)}</Badge></td>
                  <td className="p-3 text-end">{!u.is_super_admin && <Button size="sm" variant="ghost" onClick={async () => { try { await api.patch(`/super/users/${u.id}`, { status: u.status === 'active' ? 'disabled' : 'active' }); reload(); } catch (x) { alert(err(x)); } }}>{u.status === 'active' ? t('staff.disable') : t('staff.enable')}</Button>}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function Sales() {
  const { t, lang } = useI18n();
  const { data, error, loading, reload } = useAsync(() => api.get<{ id: string; kind: string; organization: string; contact_name: string; email: string; phone: string | null; country: string | null; students_estimate: number | null; message: string; status: string; internal_notes: string; tenant_id: string | null; created_at: string }[]>('/super/sales-requests'));
  const [create, setCreate] = useState<null | { name: string; email: string; salesId: string }>(null);
  if (loading) return <Loading />;
  if (error || !data) return <ErrorNotice error={error} onRetry={reload} />;
  return (
    <div className="space-y-4">
      <PageHeader title={t('nav.sales')} />
      {data.length === 0 && <p className="text-ink-soft">{t('common.none')}</p>}
      {data.map((r) => (
        <article key={r.id} className="rounded-[var(--radius-card)] border border-line bg-surface p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h2 className="font-display text-lg font-bold">{r.organization}</h2><p className="text-sm text-ink-soft">{r.contact_name} · <a className="underline" href={`mailto:${r.email}`}>{r.email}</a>{r.phone && ` · ${r.phone}`}{r.country && ` · ${r.country}`} · {formatDate(r.created_at, lang, true)}</p></div>
            <div className="flex items-center gap-2"><Badge tone="brand">{t(`landing.contact.kind.${r.kind}`)}</Badge>
              <Select aria-label={t('common.status')} value={r.status} onChange={async (e) => { await api.patch(`/super/sales-requests/${r.id}`, { status: e.target.value }); reload(); }} className="h-8 w-auto text-sm">{['new', 'contacted', 'won', 'lost', 'archived'].map((s) => <option key={s} value={s}>{s}</option>)}</Select></div>
          </div>
          {r.students_estimate != null && <p className="mt-2 text-sm">{t('landing.contact.students')} : <b>{r.students_estimate}</b></p>}
          {r.message && <p className="mt-2 whitespace-pre-wrap">{r.message}</p>}
          <div className="mt-3 grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
            <Field label={t('super.sales.notes')}>{(id) => <Textarea id={id} rows={2} defaultValue={r.internal_notes} onBlur={(e) => e.target.value !== r.internal_notes && api.patch(`/super/sales-requests/${r.id}`, { internal_notes: e.target.value })} />}</Field>
            {!r.tenant_id && <Button variant="secondary" onClick={() => setCreate({ name: r.organization, email: r.email, salesId: r.id })}>{t('super.sales.createTenant')}</Button>}
          </div>
        </article>
      ))}
      {create && <CreateTenant open onClose={() => { setCreate(null); reload(); }} prefill={create} />}
    </div>
  );
}

export function GlobalResources() {
  const { t } = useI18n(); const err = useErrorText();
  const { data, error, loading, reload } = useAsync(() => api.get<{ id: string; is_global: boolean; kind: string; title: string; url: string | null; body: string; country: string | null }[]>('/public/resources'));
  const [msg, setMsg] = useState('');
  if (loading) return <Loading />;
  if (error || !data) return <ErrorNotice error={error} onRetry={reload} />;
  return (
    <div className="space-y-6">
      <PageHeader title={t('resources.title')} lead={t('resources.officialNote')} />
      <ul className="divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface">
        {data.map((r) => <li key={r.id} className="flex items-start justify-between gap-3 p-4"><div><Badge tone={r.kind === 'official' ? 'saffron' : 'brand'}>{r.kind}</Badge> <b>{r.title}</b>{r.url && <a href={r.url} target="_blank" rel="noopener noreferrer" className="ms-2 text-sm text-[var(--brand)]">↗</a>}<p className="mt-1 text-sm text-ink-soft">{r.body}</p></div><Button size="sm" variant="ghost" onClick={async () => { await api.del(`/super/resources/${r.id}`); reload(); }}>{t('common.delete')}</Button></li>)}
      </ul>
      <Panel title={t('staff.resources.add')}>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={async (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>; try { await api.post('/super/resources', { kind: f.kind, title: f.title, url: f.url || null, body: f.body, country: f.country || null }); (e.target as HTMLFormElement).reset(); reload(); } catch (x) { setMsg(err(x)); } }}>
          <Field label="Type">{(id) => <Select id={id} name="kind"><option value="official">official (Campus France)</option><option value="pedagogical">pedagogical</option></Select>}</Field>
          <Field label={t('landing.contact.country')} hint="ISO, ex. SN">{(id) => <Input id={id} name="country" maxLength={2} />}</Field>
          <div className="sm:col-span-2"><Field label={t('scenario.title')} required>{(id) => <Input id={id} name="title" required />}</Field></div>
          <div className="sm:col-span-2"><Field label={t('staff.resources.url')}>{(id) => <Input id={id} name="url" type="url" />}</Field></div>
          <div className="sm:col-span-2"><Field label={t('staff.resources.body')} hint="Reformulez : ne copiez pas le texte des pages sources.">{(id) => <Textarea id={id} name="body" rows={4} />}</Field></div>
          {msg && <div className="sm:col-span-2"><Notice tone="error">{msg}</Notice></div>}
          <div><Button type="submit">{t('common.create')}</Button></div>
        </form>
      </Panel>
    </div>
  );
}

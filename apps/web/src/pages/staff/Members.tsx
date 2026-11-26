import { useState } from 'react';
import { Link } from 'react-router';
import { formatDate, useI18n } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useAsync } from '../../lib/useAsync';
import { Badge, Button, CopyButton, ErrorNotice, Field, Input, Loading, Modal, Notice, PageHeader, Select, Tabs, Textarea, useErrorText } from '../../components/ui';
import type { Role } from '../../lib/types';

interface Member { user_id: string; role: Role; status: string; email: string; display_name: string; last_login_at: string | null; simulations: number | null; avg_score: number | null; coaches: string[] | null; can_view: boolean }
interface Inv { id: string; email: string; role: Role; expires_at: string; accepted_at: string | null; revoked_at: string | null }

export default function Members() {
  const { t, lang } = useI18n(); const err = useErrorText();
  const { me } = useAuth();
  const isAdmin = me?.role === 'admin';
  const [tab, setTab] = useState<'student' | 'staff'>('student');
  const [search, setSearch] = useState('');
  const members = useAsync(() => api.get<Member[]>(`/tenant/members${search ? `?search=${encodeURIComponent(search)}` : ''}`), [search]);
  const invs = useAsync(() => api.get<Inv[]>('/tenant/invitations'));
  const [inviteOpen, setInviteOpen] = useState(false);
  const [emails, setEmails] = useState(''); const [role, setRole] = useState<Role>('student');
  const [result, setResult] = useState<null | { mailEnabled: boolean; results: { email: string; link: string; delivered: boolean; skipped: boolean }[] }>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const [coachFor, setCoachFor] = useState<Member | null>(null); const [coachSel, setCoachSel] = useState<string[]>([]);
  const [removing, setRemoving] = useState<Member | null>(null);

  const invite = async () => {
    setBusy(true); setError('');
    const list = emails.split(/[\s,;]+/).map((e) => e.trim()).filter(Boolean);
    try { setResult(await api.post('/tenant/invitations', { invitations: list.map((email) => ({ email, role })) })); invs.reload(); members.reload(); }
    catch (e) { setError(err(e)); } finally { setBusy(false); }
  };
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); members.reload(); } catch (e) { alert(err(e)); } };

  if (members.loading && !members.data) return <Loading />;
  if (members.error) return <ErrorNotice error={members.error} onRetry={members.reload} />;
  const all = members.data ?? [];
  const rows = all.filter((m) => (tab === 'student' ? m.role === 'student' : m.role !== 'student'));
  const staff = all.filter((m) => m.role !== 'student');
  const nameOf = (id: string) => staff.find((s) => s.user_id === id)?.display_name ?? '—';
  const pending = (invs.data ?? []).filter((i) => !i.accepted_at && !i.revoked_at && new Date(i.expires_at) > new Date());

  return (
    <div className="space-y-6">
      <PageHeader title={t('staff.members.title')} action={<Button onClick={() => { setResult(null); setEmails(''); setInviteOpen(true); }}>{t('staff.invite')}</Button>} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={tab} onChange={setTab} items={[{ value: 'student', label: `${t('role.student')} (${all.filter((m) => m.role === 'student').length})` }, { value: 'staff', label: `${t('staff.quota.staff')} (${staff.length})` }]} />
        <Input type="search" placeholder={t('common.search')} aria-label={t('common.search')} value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-xs" />
      </div>
      <div className="overflow-x-auto rounded-[var(--radius-card)] border border-line bg-surface">
        <table className="w-full text-[0.95rem]">
          <thead className="border-b border-line text-sm text-ink-soft"><tr>
            <th className="p-3 text-start">{t('common.name')}</th><th className="p-3 text-start">{tab === 'student' ? t('staff.coaches') : t('common.role')}</th>
            {tab === 'student' && <><th className="p-3 text-end">{t('staff.sims')}</th><th className="p-3 text-end">{t('staff.avg')}</th></>}
            <th className="p-3 text-start">{t('staff.lastLogin')}</th><th className="p-3 text-start">{t('common.status')}</th><th className="p-3 text-end">{t('common.actions')}</th></tr></thead>
          <tbody className="divide-y divide-line">
            {rows.map((m) => (
              <tr key={m.user_id}>
                <td className="p-3"><div className="font-bold">{m.role === 'student' && m.can_view ? <Link to={`/app/staff/students/${m.user_id}`} className="hover:text-[var(--brand)]">{m.display_name}</Link> : m.display_name}</div><div className="text-sm text-ink-soft">{m.email}</div></td>
                <td className="p-3 text-sm">{tab === 'student' ? (m.coaches?.map(nameOf).join(', ') || '—') : t(`role.${m.role}`)}</td>
                {tab === 'student' && <><td className="p-3 text-end tabular-nums">{m.can_view ? m.simulations : <Badge>{t('staff.restricted')}</Badge>}</td><td className="p-3 text-end font-bold tabular-nums">{m.can_view ? (m.avg_score ?? '—') : ''}</td></>}
                <td className="p-3 text-sm text-ink-soft">{m.last_login_at ? formatDate(m.last_login_at, lang) : '—'}</td>
                <td className="p-3"><Badge tone={m.status === 'active' ? 'mint' : 'neutral'}>{t(`status.${m.status}`)}</Badge></td>
                <td className="p-3 text-end">
                  {m.user_id !== me?.user.id && (isAdmin || m.role === 'student') && (
                    <div className="flex justify-end gap-1">
                      {isAdmin && m.role === 'student' && <Button size="sm" variant="ghost" onClick={() => { setCoachFor(m); setCoachSel(m.coaches ?? []); }}>{t('staff.assignCoaches')}</Button>}
                      <Button size="sm" variant="ghost" onClick={() => act(() => api.patch(`/tenant/members/${m.user_id}`, { status: m.status === 'active' ? 'disabled' : 'active' }))}>{m.status === 'active' ? t('staff.disable') : t('staff.enable')}</Button>
                      {isAdmin && <Button size="sm" variant="ghost" onClick={() => setRemoving(m)}>{t('common.delete')}</Button>}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pending.length > 0 && (
        <section>
          <h2 className="mb-3 font-bold">{t('staff.invitations')}</h2>
          <ul className="divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface">
            {pending.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <span><b>{i.email}</b> <span className="text-sm text-ink-soft">· {t(`role.${i.role}`)} · {formatDate(i.expires_at, lang)}</span></span>
                <Button size="sm" variant="ghost" onClick={async () => { await api.del(`/tenant/invitations/${i.id}`); invs.reload(); }}>{t('staff.revoke')}</Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Modal open={inviteOpen} onClose={() => setInviteOpen(false)} title={t('staff.invite.title')} wide>
        {result ? (
          <div className="space-y-4">
            <Notice tone={result.mailEnabled ? 'success' : 'warn'}>{result.mailEnabled ? t('staff.invite.mailed') : t('staff.invite.noMail')}</Notice>
            <ul className="divide-y divide-line">
              {result.results.map((r) => (
                <li key={r.email} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <span className="font-bold">{r.email}</span>
                  {r.skipped ? <Badge>{t('staff.invite.skipped')}</Badge> : !r.delivered ? <span className="flex items-center gap-2"><code className="max-w-[18rem] truncate rounded bg-paper px-2 py-1 text-xs">{r.link}</code><CopyButton text={r.link} /></span> : <Badge tone="mint">✓</Badge>}
                </li>
              ))}
            </ul>
            <div className="flex justify-end"><Button onClick={() => setInviteOpen(false)}>{t('common.close')}</Button></div>
          </div>
        ) : (
          <div className="space-y-4">
            <Field label={t('staff.invite.emails')}>{(id) => <Textarea id={id} rows={6} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="prenom.nom@exemple.com" />}</Field>
            <Field label={t('common.role')}>{(id) => <Select id={id} value={role} onChange={(e) => setRole(e.target.value as Role)} disabled={!isAdmin}><option value="student">{t('role.student')}</option>{isAdmin && <><option value="collaborator">{t('role.collaborator')}</option><option value="admin">{t('role.admin')}</option></>}</Select>}</Field>
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex justify-end gap-2"><Button variant="ghost" onClick={() => setInviteOpen(false)}>{t('common.cancel')}</Button><Button loading={busy} disabled={!emails.trim()} onClick={invite}>{t('staff.invite.send')}</Button></div>
          </div>
        )}
      </Modal>

      <Modal open={!!coachFor} onClose={() => setCoachFor(null)} title={`${t('staff.assignCoaches')} – ${coachFor?.display_name ?? ''}`}>
        <div className="space-y-2">
          {staff.map((s) => (
            <label key={s.user_id} className="flex items-center gap-3"><input type="checkbox" className="accent-[var(--brand)]" checked={coachSel.includes(s.user_id)} onChange={(e) => setCoachSel((c) => (e.target.checked ? [...c, s.user_id] : c.filter((x) => x !== s.user_id)))} />{s.display_name} <span className="text-sm text-ink-soft">· {t(`role.${s.role}`)}</span></label>
          ))}
        </div>
        <div className="mt-5 flex justify-end gap-2"><Button variant="ghost" onClick={() => setCoachFor(null)}>{t('common.cancel')}</Button><Button onClick={async () => { await act(() => api.put(`/tenant/members/${coachFor!.user_id}/coaches`, { coaches: coachSel })); setCoachFor(null); }}>{t('common.save')}</Button></div>
      </Modal>

      <Modal open={!!removing} onClose={() => setRemoving(null)} title={t('staff.remove')}>
        <p>{t('staff.remove.confirm', { name: removing?.display_name ?? '' })}</p>
        <div className="mt-5 flex justify-end gap-2"><Button variant="ghost" onClick={() => setRemoving(null)}>{t('common.cancel')}</Button><Button variant="danger" onClick={async () => { await act(() => api.del(`/tenant/members/${removing!.user_id}`)); setRemoving(null); }}>{t('staff.remove')}</Button></div>
      </Modal>
    </div>
  );
}

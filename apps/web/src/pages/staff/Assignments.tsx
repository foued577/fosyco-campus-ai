import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { formatDate, useI18n } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { Badge, Button, ErrorNotice, Field, Input, Loading, Notice, PageHeader, Panel, Select, Textarea, useErrorText } from '../../components/ui';
import { pick, type L10n, type Level, type Scenario } from '../../lib/types';

export default function Assignments() {
  const { t, lang } = useI18n(); const err = useErrorText();
  const [params] = useSearchParams();
  const list = useAsync(() => api.get<{ id: string; status: string; level: string; due_at: string | null; note: string; title: L10n; student_name: string; created_at: string }[]>('/pedagogy/assignments'));
  const scenarios = useAsync(() => api.get<Scenario[]>('/pedagogy/scenarios'));
  const students = useAsync(() => api.get<{ user_id: string; display_name: string; email: string; status: string; can_view: boolean }[]>('/tenant/members?role=student'));
  const [sel, setSel] = useState<string[]>(params.get('student') ? [params.get('student')!] : []);
  const [form, setForm] = useState({ scenario_id: '', level: 'intermediate' as Level, due_at: '', note: '' });
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null); const [busy, setBusy] = useState(false);
  if (list.loading || scenarios.loading || students.loading) return <Loading />;
  if (list.error) return <ErrorNotice error={list.error} onRetry={list.reload} />;
  const accessible = (students.data ?? []).filter((s) => s.can_view && s.status === 'active');
  const submit = async () => {
    setBusy(true); setMsg(null);
    try { const r = await api.post<{ created: number }>('/pedagogy/assignments', { ...form, scenario_id: form.scenario_id || scenarios.data![0].id, student_ids: sel, due_at: form.due_at || null }); setMsg({ tone: 'success', text: t('staff.assign.done', { n: r.created }) }); setSel([]); list.reload(); }
    catch (e) { setMsg({ tone: 'error', text: err(e) }); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-6">
      <PageHeader title={t('nav.assignments')} />
      <Panel title={t('staff.assign.title')}>
        <div className="grid gap-5 lg:grid-cols-[1fr_1.2fr]">
          <div className="space-y-4">
            <Field label={t('nav.scenarios')}>{(id) => <Select id={id} value={form.scenario_id} onChange={(e) => setForm({ ...form, scenario_id: e.target.value })}>{scenarios.data!.map((s) => <option key={s.id} value={s.id}>{pick(s.title, lang)}</option>)}</Select>}</Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('practice.level')}>{(id) => <Select id={id} value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value as Level })}>{(['beginner', 'intermediate', 'advanced', 'expert'] as const).map((l) => <option key={l} value={l}>{t(`level.${l}`)}</option>)}</Select>}</Field>
              <Field label={t('staff.assign.due')}>{(id) => <Input id={id} type="date" value={form.due_at} onChange={(e) => setForm({ ...form, due_at: e.target.value })} />}</Field>
            </div>
            <Field label={t('staff.assign.note')}>{(id) => <Textarea id={id} value={form.note} maxLength={1000} onChange={(e) => setForm({ ...form, note: e.target.value })} />}</Field>
          </div>
          <fieldset>
            <legend className="mb-2 flex w-full items-center justify-between text-sm font-bold">{t('staff.assign.students')} ({sel.length})<button type="button" className="text-[var(--brand)]" onClick={() => setSel(sel.length === accessible.length ? [] : accessible.map((s) => s.user_id))}>{t('common.all')}</button></legend>
            <div className="max-h-72 space-y-1 overflow-y-auto rounded-md border border-line p-2">
              {accessible.map((s) => <label key={s.user_id} className="flex items-center gap-3 rounded px-2 py-1.5 hover:bg-paper"><input type="checkbox" className="accent-[var(--brand)]" checked={sel.includes(s.user_id)} onChange={(e) => setSel((x) => (e.target.checked ? [...x, s.user_id] : x.filter((y) => y !== s.user_id)))} /><span>{s.display_name} <span className="text-sm text-ink-soft">{s.email}</span></span></label>)}
            </div>
          </fieldset>
        </div>
        {msg && <div className="mt-4"><Notice tone={msg.tone}>{msg.text}</Notice></div>}
        <Button className="mt-5" disabled={!sel.length} loading={busy} onClick={submit}>{t('staff.assign.submit')}</Button>
      </Panel>
      <div className="overflow-x-auto rounded-[var(--radius-card)] border border-line bg-surface">
        <table className="w-full text-[0.95rem]">
          <thead className="border-b border-line text-sm text-ink-soft"><tr><th className="p-3 text-start">{t('role.student')}</th><th className="p-3 text-start">{t('nav.scenarios')}</th><th className="p-3 text-start">{t('staff.assign.due')}</th><th className="p-3 text-start">{t('common.status')}</th><th className="p-3" /></tr></thead>
          <tbody className="divide-y divide-line">
            {list.data!.map((a) => (
              <tr key={a.id}><td className="p-3 font-bold">{a.student_name}</td><td className="p-3">{pick(a.title, lang)} <span className="text-sm text-ink-soft">· {t(`level.${a.level}`)}</span></td><td className="p-3 text-sm">{a.due_at ? formatDate(a.due_at, lang) : '—'}</td>
                <td className="p-3"><Badge tone={a.status === 'done' ? 'mint' : a.status === 'cancelled' ? 'neutral' : 'saffron'}>{t(`status.${a.status}`)}</Badge></td>
                <td className="p-3 text-end">{a.status === 'open' && <Button size="sm" variant="ghost" onClick={async () => { await api.patch(`/pedagogy/assignments/${a.id}`, { status: 'cancelled' }); list.reload(); }}>{t('common.cancel')}</Button>}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

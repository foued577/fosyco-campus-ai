import { useState } from 'react';
import { useI18n } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useAsync } from '../../lib/useAsync';
import { Badge, Button, Checkbox, ErrorNotice, Field, Input, Loading, Modal, Notice, PageHeader, Select, Textarea, useErrorText } from '../../components/ui';
import { pick, type Level, type Scenario } from '../../lib/types';

const blank = { title: { fr: '', en: '', ar: '' }, description: { fr: '', en: '', ar: '' }, objectives: '', topics: '', guidance: '', level: 'intermediate' as Level, max: 10, active: true };

export default function Scenarios() {
  const { t, lang } = useI18n(); const err = useErrorText();
  const { me } = useAuth();
  const canCreate = Boolean(me?.tenant?.entitlements.features.custom_scenarios);
  const list = useAsync(() => api.get<Scenario[]>('/pedagogy/scenarios?all=1'));
  const [edit, setEdit] = useState<null | { id?: string; f: typeof blank }>(null);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  if (list.loading) return <Loading />;
  if (list.error) return <ErrorNotice error={list.error} onRetry={list.reload} />;
  const open = (s?: Scenario) => { setError(''); setEdit(s ? { id: s.id, f: { title: { fr: s.title.fr, en: s.title.en ?? '', ar: s.title.ar ?? '' }, description: { fr: s.description.fr ?? '', en: s.description.en ?? '', ar: s.description.ar ?? '' }, objectives: s.objectives.join('\n'), topics: s.focus_topics.join(', '), guidance: s.interviewer_guidance, level: s.default_level, max: s.max_questions, active: s.is_active } } : { f: structuredClone(blank) }); };
  const save = async () => {
    if (!edit) return; setBusy(true); setError('');
    const f = edit.f;
    const body = { title: f.title, description: f.description, objectives: f.objectives.split('\n').map((x) => x.trim()).filter(Boolean), focus_topics: f.topics.split(',').map((x) => x.trim()).filter(Boolean), interviewer_guidance: f.guidance, default_level: f.level, max_questions: Number(f.max), is_active: f.active };
    try { if (edit.id) await api.put(`/pedagogy/scenarios/${edit.id}`, body); else await api.post('/pedagogy/scenarios', body); setEdit(null); list.reload(); }
    catch (e) { setError(err(e)); } finally { setBusy(false); }
  };
  const set = (patch: Partial<typeof blank>) => setEdit((e) => e && { ...e, f: { ...e.f, ...patch } });
  const Section = ({ title, rows }: { title: string; rows: Scenario[] }) => (
    <section>
      <h2 className="mb-3 font-bold">{title}</h2>
      <ul className="divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface">
        {rows.map((s) => (
          <li key={s.id} className="flex flex-wrap items-start justify-between gap-3 p-4">
            <div className="max-w-[70ch]"><div className="flex items-center gap-2"><span className="font-display text-lg font-bold">{pick(s.title, lang)}</span>{!s.is_active && <Badge>{t('status.disabled')}</Badge>}<Badge tone="brand">{t(`level.${s.default_level}`)}</Badge></div>
              <p className="mt-1 text-sm text-ink-soft">{pick(s.description, lang)}</p><p className="mt-1 text-xs text-ink-soft" lang="fr">{s.focus_topics.join(' · ')}</p></div>
            {!s.is_global && <div className="flex gap-1"><Button size="sm" variant="secondary" onClick={() => open(s)}>{t('common.edit')}</Button><Button size="sm" variant="ghost" onClick={async () => { await api.del(`/pedagogy/scenarios/${s.id}`); list.reload(); }}>{t('common.delete')}</Button></div>}
          </li>
        ))}
        {rows.length === 0 && <li className="p-4 text-ink-soft">{t('common.none')}</li>}
      </ul>
    </section>
  );
  return (
    <div className="space-y-8">
      <PageHeader title={t('staff.scenarios.title')} action={canCreate && <Button onClick={() => open()}>{t('staff.scenarios.new')}</Button>} />
      {!canCreate && <Notice>{t('staff.scenarios.upgrade')}</Notice>}
      <Section title={t('staff.scenarios.mine')} rows={list.data!.filter((s) => !s.is_global)} />
      <Section title={t('staff.scenarios.global')} rows={list.data!.filter((s) => s.is_global)} />
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? t('common.edit') : t('staff.scenarios.new')} wide>
        {edit && (
          <div className="grid gap-4 sm:grid-cols-3">
            {(['fr', 'en', 'ar'] as const).map((l) => <Field key={l} label={`${t('scenario.title')} (${l.toUpperCase()})`} required={l === 'fr'}>{(id) => <Input id={id} dir={l === 'ar' ? 'rtl' : 'ltr'} value={edit.f.title[l]} onChange={(e) => set({ title: { ...edit.f.title, [l]: e.target.value } })} />}</Field>)}
            {(['fr', 'en', 'ar'] as const).map((l) => <Field key={l} label={`${t('scenario.description')} (${l.toUpperCase()})`}>{(id) => <Textarea id={id} dir={l === 'ar' ? 'rtl' : 'ltr'} value={edit.f.description[l]} onChange={(e) => set({ description: { ...edit.f.description, [l]: e.target.value } })} />}</Field>)}
            <div className="sm:col-span-3"><Field label={t('scenario.topics')} required>{(id) => <Input id={id} lang="fr" value={edit.f.topics} onChange={(e) => set({ topics: e.target.value })} />}</Field></div>
            <div className="sm:col-span-3"><Field label={t('scenario.objectives')}>{(id) => <Textarea id={id} lang="fr" value={edit.f.objectives} onChange={(e) => set({ objectives: e.target.value })} />}</Field></div>
            <div className="sm:col-span-3"><Field label={t('scenario.guidance')} hint={t('scenario.guidance.d')} required>{(id) => <Textarea id={id} lang="fr" rows={4} value={edit.f.guidance} onChange={(e) => set({ guidance: e.target.value })} />}</Field></div>
            <Field label={t('scenario.level')}>{(id) => <Select id={id} value={edit.f.level} onChange={(e) => set({ level: e.target.value as Level })}>{(['beginner', 'intermediate', 'advanced', 'expert'] as const).map((l) => <option key={l} value={l}>{t(`level.${l}`)}</option>)}</Select>}</Field>
            <Field label={t('scenario.max')}>{(id) => <Input id={id} type="number" min={3} max={40} value={edit.f.max} onChange={(e) => set({ max: Number(e.target.value) })} />}</Field>
            <div className="flex items-end pb-2"><Checkbox checked={edit.f.active} onChange={(v) => set({ active: v })} label={t('scenario.active')} /></div>
            {error && <div className="sm:col-span-3"><Notice tone="error">{error}</Notice></div>}
            <div className="flex justify-end gap-2 sm:col-span-3"><Button variant="ghost" onClick={() => setEdit(null)}>{t('common.cancel')}</Button><Button loading={busy} onClick={save}>{t('common.save')}</Button></div>
          </div>
        )}
      </Modal>
    </div>
  );
}

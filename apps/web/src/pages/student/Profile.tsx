import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { formatDate, useI18n } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useAsync } from '../../lib/useAsync';
import { Button, Checkbox, ErrorNotice, Field, Input, Loading, Notice, PageHeader, Select, Textarea, cx, useErrorText } from '../../components/ui';

type Section = 'general' | 'academic' | 'study_project' | 'career' | 'practical';
type Profile = Record<Section, Record<string, string>>;
const EMPTY: Profile = { general: { first_name: '', country: '', preferred_language: 'fr', french_level: '', current_situation: '' }, academic: {}, study_project: {}, career: {}, practical: {} };

/** Définition des champs par étape : [section, clé, type, requis] */
const STEPS: { key: string; section?: Section; fields: [string, 'input' | 'textarea' | 'select', boolean?][] }[] = [
  { key: 'general', section: 'general', fields: [['first_name', 'input', true], ['country', 'input'], ['preferred_language', 'select'], ['french_level', 'select'], ['current_situation', 'textarea']] },
  { key: 'academic', section: 'academic', fields: [['last_degree', 'input', true], ['institution', 'input'], ['specialty', 'input'], ['years_of_study', 'input'], ['interruption', 'textarea'], ['reorientation', 'textarea']] },
  { key: 'project', section: 'study_project', fields: [['target_program', 'input', true], ['target_level', 'input'], ['target_institutions', 'textarea'], ['target_cities', 'input'], ['motivations', 'textarea'], ['why_france', 'textarea']] },
  { key: 'career', section: 'career', fields: [['target_job', 'input'], ['goals', 'textarea'], ['skills_sought', 'textarea'], ['prospects', 'textarea']] },
  { key: 'practical', section: 'practical', fields: [['funding', 'textarea'], ['housing', 'textarea'], ['settling_in', 'textarea']] },
  { key: 'documents', fields: [] },
];

function Documents() {
  const { t, lang } = useI18n(); const err = useErrorText();
  const consents = useAsync(() => api.get<Record<string, boolean>>('/student/consents'));
  const docs = useAsync(() => api.get<{ id: string; filename: string; size_bytes: number; created_at: string }[]>('/student/documents'));
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const consent = Boolean(consents.data?.documents);
  const setConsent = async (v: boolean) => { await api.post('/student/consents', { kind: 'documents', granted: v }); consents.reload(); docs.reload(); };
  const upload = async (f: File) => {
    setBusy(true); setMsg('');
    const fd = new FormData(); fd.append('file', f);
    try { await api.upload('/student/documents', fd); setMsg(t('profile.documents.uploaded')); docs.reload(); } catch (e) { setMsg(err(e)); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-5">
      <p className="text-ink-soft">{t('profile.documents.body')}</p>
      <Checkbox checked={consent} onChange={setConsent} label={t('profile.documents.consent')} />
      {consent && (
        <>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-[10px] border border-line bg-surface px-4 py-2 font-bold hover:border-[var(--brand)]">
            <input type="file" accept="application/pdf,text/plain" className="sr-only" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }} />
            {busy ? t('common.loading') : t('profile.documents.upload')}
          </label>
          {msg && <Notice>{msg}</Notice>}
          <ul className="divide-y divide-line">
            {docs.data?.map((d) => (
              <li key={d.id} className="flex items-center justify-between py-2.5">
                <span><b>{d.filename}</b> <span className="text-sm text-ink-soft">· {Math.ceil(d.size_bytes / 1024)} Ko · {formatDate(d.created_at, lang)}</span></span>
                <Button size="sm" variant="ghost" onClick={async () => { await api.del(`/student/documents/${d.id}`); docs.reload(); }}>{t('common.delete')}</Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export default function ProfilePage() {
  const { t } = useI18n(); const err = useErrorText();
  const { refresh } = useAuth();
  const nav = useNavigate();
  const loaded = useAsync(() => api.get<{ data: Profile | null; completed: boolean }>('/student/profile'));
  const [p, setP] = useState<Profile>(EMPTY);
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false); const [error, setError] = useState(''); const [saved, setSaved] = useState(false);
  useEffect(() => { if (loaded.data?.data) setP({ ...EMPTY, ...loaded.data.data, general: { ...EMPTY.general, ...loaded.data.data.general } }); }, [loaded.data]);
  if (loaded.loading) return <Loading />;
  if (loaded.error) return <ErrorNotice error={loaded.error} onRetry={loaded.reload} />;

  const cur = STEPS[step];
  const set = (s: Section, k: string, v: string) => { setP((x) => ({ ...x, [s]: { ...x[s], [k]: v } })); setSaved(false); };
  const missing = STEPS.flatMap((st) => st.section ? st.fields.filter(([k, , r]) => r && !p[st.section!][k]?.trim()).map(([k]) => k) : []);

  const save = async (goNext: boolean) => {
    setSaving(true); setError('');
    try {
      if (!p.general.first_name.trim()) { setStep(0); throw new Error('validation_error'); }
      await api.put('/student/profile', p);
      setSaved(true); await refresh();
      if (goNext) { if (step < STEPS.length - 1) setStep(step + 1); else nav('/app/practice'); }
    } catch (e) { setError(err(e)); } finally { setSaving(false); }
  };

  const ph: Record<string, string> = { current_situation: t('profile.current_situation.ph'), interruption: t('profile.interruption.ph'), reorientation: t('profile.reorientation.ph') };
  return (
    <div>
      <PageHeader title={t('profile.title')} lead={t('profile.intro')} />
      <div className="grid gap-8 lg:grid-cols-[220px_1fr]">
        <nav aria-label={t('profile.title')}>
          <ol className="flex gap-2 overflow-x-auto lg:flex-col">
            {STEPS.map((s, i) => (
              <li key={s.key}>
                <button onClick={() => setStep(i)} aria-current={i === step ? 'step' : undefined}
                  className={cx('flex w-full items-center gap-3 whitespace-nowrap rounded-md px-3 py-2 text-start font-bold', i === step ? 'bg-surface text-ink shadow-[inset_3px_0_0_var(--brand)]' : 'text-ink-soft hover:text-ink')}>
                  <span className={cx('grid size-6 place-items-center rounded-full text-xs', i === step ? 'bg-[var(--brand)] text-white' : 'border border-line')}>{i + 1}</span>
                  {t(`profile.step.${s.key}`)}
                </button>
              </li>
            ))}
          </ol>
        </nav>
        <section className="rounded-[var(--radius-card)] border border-line bg-surface p-6 sm:p-8">
          <h2 className="mb-6 text-2xl font-extrabold">{t(`profile.step.${cur.key}`)}</h2>
          {cur.key === 'practical' && <p className="mb-5 text-ink-soft">{t('profile.practical.note')}</p>}
          {cur.section ? (
            <div className="grid gap-5 sm:grid-cols-2">
              {cur.fields.map(([k, type, req]) => {
                const v = p[cur.section!][k] ?? '';
                return (
                  <div key={k} className={type === 'textarea' ? 'sm:col-span-2' : ''}>
                    <Field label={t(`profile.${k}`)} required={req}>{(id) =>
                      type === 'textarea' ? <Textarea id={id} value={v} placeholder={ph[k]} maxLength={1500} onChange={(e) => set(cur.section!, k, e.target.value)} />
                      : type === 'select' && k === 'preferred_language' ? <Select id={id} value={v || 'fr'} onChange={(e) => set(cur.section!, k, e.target.value)}><option value="fr">Français</option><option value="en">English</option><option value="ar">العربية</option></Select>
                      : type === 'select' ? <Select id={id} value={v} onChange={(e) => set(cur.section!, k, e.target.value)}><option value="">—</option>{['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map((l) => <option key={l}>{l}</option>)}<option value="native">Natif / Native</option></Select>
                      : <Input id={id} value={v} required={req} maxLength={200} onChange={(e) => set(cur.section!, k, e.target.value)} />}
                    </Field>
                  </div>
                );
              })}
            </div>
          ) : <Documents />}
          {error && <div className="mt-5"><Notice tone="error">{error}</Notice></div>}
          {saved && !error && <div className="mt-5"><Notice tone="success">{t('profile.saved')}</Notice></div>}
          {missing.length > 0 && step === STEPS.length - 1 && <p className="mt-4 text-sm text-rose">{missing.map((k) => t(`profile.${k}`)).join(', ')} : {t('profile.required')}</p>}
          <div className="mt-8 flex flex-wrap justify-between gap-3">
            <Button variant="ghost" disabled={step === 0} onClick={() => setStep(step - 1)}>{t('common.back')}</Button>
            <div className="flex gap-3">
              {cur.section && <Button variant="secondary" loading={saving} onClick={() => save(false)}>{t('common.save')}</Button>}
              <Button loading={saving} onClick={() => (cur.section ? save(true) : nav('/app/practice'))}>{step === STEPS.length - 1 ? t('profile.finish') : t('common.next')}</Button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

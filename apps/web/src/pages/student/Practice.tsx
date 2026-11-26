import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useI18n } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useAsync } from '../../lib/useAsync';
import { Badge, Button, ErrorNotice, Loading, Notice, PageHeader, cx, useErrorText } from '../../components/ui';
import { pick, type Level, type Mode, type Scenario, type L10n } from '../../lib/types';

const LEVELS: Level[] = ['beginner', 'intermediate', 'advanced', 'expert'];
const MODES: Mode[] = ['text', 'voice', 'avatar'];
const FEATURE: Record<Mode, string> = { text: 'text_mode', voice: 'voice_mode', avatar: 'avatar_mode' };

export default function Practice() {
  const { t, lang } = useI18n(); const err = useErrorText();
  const { me } = useAuth();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const scenarios = useAsync(() => api.get<Scenario[]>('/pedagogy/scenarios'));
  const dash = useAsync(() => api.get<{ assignments: { id: string; scenario_id: string; level: Level; title: L10n; note: string }[]; profileCompleted: boolean }>('/student/dashboard'));
  const voice = useAsync(() => api.get<{ stt: boolean; tts: boolean }>('/voice/status'));
  const interviewers = useAsync(() => api.get<{ id: string; name: string }[]>('/simulations/interviewers'));

  const assignment = dash.data?.assignments.find((a) => a.id === params.get('assignment'));
  const [scenarioId, setScenarioId] = useState<string>('');
  const [level, setLevel] = useState<Level>((me?.tenant?.settings.default_level as Level) ?? 'intermediate');
  const [mode, setMode] = useState<Mode>('text');
  const [interviewer, setInterviewer] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');

  useEffect(() => {
    if (!scenarios.data || scenarioId) return;
    if (assignment) { setScenarioId(assignment.scenario_id); setLevel(assignment.level); return; }
    const code = params.get('scenario');
    const s = scenarios.data.find((x) => x.code === code) ?? scenarios.data[0];
    if (s) { setScenarioId(s.id); setLevel(s.default_level); }
  }, [scenarios.data, assignment, params, scenarioId]);

  const allowed = useMemo(() => {
    const ent = me?.tenant?.entitlements.features ?? {};
    const tenantModes = me?.tenant?.settings.allowed_modes;
    return Object.fromEntries(MODES.map((m) => [m, Boolean(ent[FEATURE[m]]) && (!tenantModes || tenantModes.includes(m))])) as Record<Mode, boolean>;
  }, [me]);
  const voiceDown = voice.data && !voice.data.stt;

  if (scenarios.loading || dash.loading) return <Loading />;
  if (scenarios.error) return <ErrorNotice error={scenarios.error} onRetry={scenarios.reload} />;
  if (dash.data && !dash.data.profileCompleted) return (
    <div><PageHeader title={t('practice.title')} /><Notice tone="warn" action={<Link to="/app/profile" className="font-bold text-[var(--brand)]">{t('student.profileCta.button')}</Link>}>{t('error.profile_required')}</Notice></div>
  );
  const selected = scenarios.data?.find((s) => s.id === scenarioId);

  const start = async () => {
    setBusy(true); setError('');
    try {
      const r = await api.post<{ id: string }>('/simulations', { scenario_id: scenarioId, level, mode, interviewer_id: interviewer || undefined, assignment_id: assignment?.id });
      nav(`/app/sim/${r.id}`);
    } catch (e) { setError(err(e)); setBusy(false); }
  };

  return (
    <div>
      <PageHeader title={t('practice.title')} lead={t('practice.lead')} />
      {assignment && <div className="mb-6"><Notice><b>{t('practice.assignment')} :</b> {pick(assignment.title, lang)}{assignment.note && ` — ${assignment.note}`}</Notice></div>}
      <div className="grid gap-8 lg:grid-cols-[1.5fr_1fr]">
        <fieldset>
          <legend className="sr-only">{t('nav.scenarios')}</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {scenarios.data!.map((s) => (
              <label key={s.id} className={cx('cursor-pointer rounded-[14px] border p-4 transition', scenarioId === s.id ? 'border-[var(--brand)] bg-[var(--brand)]/5 ring-1 ring-[var(--brand)]' : 'border-line bg-surface hover:border-ink-soft')}>
                <input type="radio" name="scenario" className="sr-only" checked={scenarioId === s.id} onChange={() => { setScenarioId(s.id); setLevel(s.default_level); }} />
                <div className="flex items-start justify-between gap-2"><span className="font-display text-[1.05rem] font-bold">{pick(s.title, lang)}</span>{!s.is_global && <Badge tone="saffron">{t('practice.custom')}</Badge>}</div>
                <p className="mt-1.5 text-sm text-ink-soft">{pick(s.description, lang)}</p>
                <p className="mt-2 text-xs text-ink-soft">{t('practice.questions', { n: s.max_questions })}</p>
              </label>
            ))}
          </div>
        </fieldset>
        <aside className="space-y-6 lg:sticky lg:top-6 lg:self-start">
          <div className="rounded-[var(--radius-card)] border border-line bg-surface p-5">
            {selected && <>
              <h2 className="font-display text-xl font-bold">{pick(selected.title, lang)}</h2>
              {selected.objectives.length > 0 && <ul className="mt-3 space-y-1 text-sm" lang="fr">{selected.objectives.map((o) => <li key={o} className="flex gap-2"><span className="text-mint">✓</span>{o}</li>)}</ul>}
            </>}
            <fieldset className="mt-6">
              <legend className="mb-2 text-sm font-bold">{t('practice.level')}</legend>
              <div className="grid grid-cols-2 gap-2">
                {LEVELS.map((l) => <button key={l} onClick={() => setLevel(l)} aria-pressed={level === l} className={cx('rounded-md border px-3 py-2 text-sm font-bold', level === l ? 'border-[var(--brand)] bg-[var(--brand)] text-white' : 'border-line hover:border-ink-soft')}>{t(`level.${l}`)}</button>)}
              </div>
            </fieldset>
            <fieldset className="mt-5">
              <legend className="mb-2 text-sm font-bold">{t('practice.mode')}</legend>
              <div className="space-y-2">
                {MODES.map((m) => {
                  const ok = allowed[m] && (m === 'text' || !voiceDown);
                  return (
                    <label key={m} className={cx('flex cursor-pointer gap-3 rounded-md border p-3', !ok && 'cursor-not-allowed opacity-50', mode === m ? 'border-[var(--brand)] bg-[var(--brand)]/5' : 'border-line')}>
                      <input type="radio" name="mode" disabled={!ok} checked={mode === m} onChange={() => setMode(m)} className="mt-1 accent-[var(--brand)]" />
                      <span><span className="font-bold">{t(`mode.${m}`)}</span><span className="block text-sm text-ink-soft">{!allowed[m] ? t('practice.mode.unavailable') : t(`practice.mode.${m}.d`)}</span></span>
                    </label>
                  );
                })}
              </div>
              {voiceDown && <p className="mt-2 text-sm text-ink-soft">{t('practice.voiceDown')}</p>}
            </fieldset>
            <label className="mt-5 block text-sm font-bold">{t('practice.interviewer')}
              <select value={interviewer} onChange={(e) => setInterviewer(e.target.value)} className="mt-1.5 h-10 w-full rounded-md border border-line bg-surface px-2 font-normal">
                <option value="">{t('practice.interviewer.random')}</option>
                {interviewers.data?.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
              </select>
            </label>
            {error && <div className="mt-4"><Notice tone="error">{error}</Notice></div>}
            <Button size="lg" className="mt-6 w-full" disabled={!scenarioId} loading={busy} onClick={start}>{t('practice.start')}</Button>
          </div>
        </aside>
      </div>
    </div>
  );
}

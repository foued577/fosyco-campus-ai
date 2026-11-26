import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { formatDate, useI18n } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { Badge, Button, ErrorNotice, Field, Input, Loading, PageHeader, Panel, ScoreBar, Select } from '../../components/ui';
import { LineChart } from '../../components/charts';
import { pick, type L10n } from '../../lib/types';

const CRITS = ['presentation', 'background_coherence', 'study_project', 'motivation', 'professional_project', 'oral_expression', 'argumentation', 'clarity', 'responsiveness'];
interface D {
  user: { display_name: string; email: string; status: string; created_at: string };
  profile: { data: Record<string, Record<string, string>>; completed: boolean } | null;
  simulations: { id: string; status: string; mode: string; level: string; started_at: string; title: L10n; overall_score: number | null; evaluation_status: string | null }[];
  byCriterion: { key: string; avg: number; n: number }[];
  assignments: { id: string; status: string; level: string; due_at: string | null; title: L10n }[];
  goals: { id: string; title: string; criterion: string | null; target_score: number | null; status: string }[];
}

export default function StudentDetail() {
  const { id } = useParams();
  const { t, lang } = useI18n();
  const { data, error, loading, reload } = useAsync(() => api.get<D>(`/pedagogy/students/${id}`), [id]);
  const [goal, setGoal] = useState({ title: '', criterion: '', target: '' });
  if (loading) return <Loading />;
  if (error || !data) return <ErrorNotice error={error} onRetry={reload} />;
  const evaluated = [...data.simulations].filter((s) => s.overall_score != null).reverse();
  const p = data.profile?.data;
  const pf = (sec: string, k: string) => p?.[sec]?.[k] ? <div><dt className="text-sm text-ink-soft">{t(`profile.${k}`)}</dt><dd lang="fr">{p[sec][k]}</dd></div> : null;
  return (
    <div className="space-y-6">
      <PageHeader title={t('staff.student.title', { name: data.user.display_name })} lead={data.user.email} />
      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <div className="space-y-6">
          {evaluated.length > 0 && <Panel title={t('progress.timeline')}><LineChart points={evaluated.map((s) => ({ label: formatDate(s.started_at, lang), value: s.overall_score }))} /></Panel>}
          <Panel title={t('history.title')}>
            <ul className="divide-y divide-line">
              {data.simulations.map((s) => (
                <li key={s.id}><Link to={`/app/report/${s.id}`} className="flex items-center justify-between gap-3 py-2.5 hover:text-[var(--brand)]">
                  <span><b>{pick(s.title, lang)}</b><span className="block text-sm text-ink-soft">{formatDate(s.started_at, lang)} · {t(`mode.${s.mode}`)} · {t(`level.${s.level}`)}</span></span>
                  {s.overall_score != null ? <span className="font-display text-xl font-extrabold">{s.overall_score}</span> : <Badge>{t(`status.${s.status}`)}</Badge>}
                </Link></li>
              ))}
              {data.simulations.length === 0 && <li className="py-3 text-ink-soft">{t('common.none')}</li>}
            </ul>
          </Panel>
          <Panel title={t('progress.byCriterion')}>
            <ul className="grid gap-x-8 gap-y-3 sm:grid-cols-2">{CRITS.map((k) => { const c = data.byCriterion.find((x) => x.key === k); return <li key={k}><div className="mb-1 flex justify-between text-sm"><span>{t(`crit.${k}`)}</span><b>{c?.avg ?? '—'}</b></div><ScoreBar value={c?.avg ?? null} muted={!c} /></li>; })}</ul>
          </Panel>
        </div>
        <div className="space-y-6">
          <Panel title={t('staff.student.profile')}>
            {!p ? <p className="text-ink-soft">{t('staff.student.noProfile')}</p> : (
              <dl className="space-y-3">{pf('general', 'country')}{pf('general', 'french_level')}{pf('academic', 'last_degree')}{pf('academic', 'specialty')}{pf('academic', 'reorientation')}{pf('academic', 'interruption')}{pf('study_project', 'target_program')}{pf('study_project', 'motivations')}{pf('career', 'target_job')}</dl>
            )}
          </Panel>
          <Panel title={t('nav.assignments')}>
            <ul className="space-y-2">{data.assignments.map((a) => <li key={a.id} className="flex justify-between gap-2"><span>{pick(a.title, lang)} <span className="text-sm text-ink-soft">· {t(`level.${a.level}`)}</span></span><Badge tone={a.status === 'done' ? 'mint' : 'neutral'}>{t(`status.${a.status}`)}</Badge></li>)}</ul>
            <Link to={`/app/staff/assignments?student=${id}`} className="mt-3 inline-block text-sm font-bold text-[var(--brand)]">{t('staff.assign.title')}</Link>
          </Panel>
          <Panel title={t('progress.goals')}>
            <ul className="mb-4 space-y-2">{data.goals.map((g) => <li key={g.id} className="flex justify-between gap-2"><span>{g.title}{g.criterion && <span className="text-sm text-ink-soft"> · {t(`crit.${g.criterion}`)} {g.target_score ?? ''}</span>}</span><Badge tone={g.status === 'achieved' ? 'mint' : 'neutral'}>{t(`status.${g.status === 'achieved' ? 'done' : 'open'}`)}</Badge></li>)}</ul>
            <form className="grid gap-3" onSubmit={async (e) => { e.preventDefault(); await api.post(`/pedagogy/students/${id}/goals`, { title: goal.title, criterion: goal.criterion || null, target_score: goal.target ? Number(goal.target) : null }); setGoal({ title: '', criterion: '', target: '' }); reload(); }}>
              <Field label={t('progress.goal.title')}>{(fid) => <Input id={fid} required minLength={2} value={goal.title} onChange={(e) => setGoal({ ...goal, title: e.target.value })} />}</Field>
              <div className="grid grid-cols-[1fr_6rem] gap-3">
                <Field label={t('progress.goal.criterion')}>{(fid) => <Select id={fid} value={goal.criterion} onChange={(e) => setGoal({ ...goal, criterion: e.target.value })}><option value="">—</option>{CRITS.map((k) => <option key={k} value={k}>{t(`crit.${k}`)}</option>)}</Select>}</Field>
                <Field label={t('progress.goal.target')}>{(fid) => <Input id={fid} type="number" min={0} max={100} value={goal.target} onChange={(e) => setGoal({ ...goal, target: e.target.value })} />}</Field>
              </div>
              <div><Button type="submit" size="sm">{t('staff.goal.add')}</Button></div>
            </form>
          </Panel>
        </div>
      </div>
    </div>
  );
}

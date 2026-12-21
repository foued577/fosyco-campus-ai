import { useState } from 'react';
import { Link } from 'react-router';
import { formatDate, useI18n } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { Badge, Button, Empty, ErrorNotice, Field, Input, Loading, PageHeader, Panel, ScoreBar, Select } from '../../components/ui';
import { LineChart } from '../../components/charts';
import type { L10n, OralSummary } from '../../lib/types';

const CRITS = ['presentation', 'background_coherence', 'study_project', 'motivation', 'professional_project', 'oral_expression', 'argumentation', 'clarity', 'responsiveness'];
interface Data {
  timeline: { simulation_id: string; overall_score: number; created_at: string; title: L10n }[];
  byCriterion: { key: string; avg: number; n: number; last: number }[];
  goals: { id: string; title: string; criterion: string | null; target_score: number | null; status: string; created_at: string }[];
  oral?: { simulation_id: string; started_at: string; summary: OralSummary }[];
  recommendations: { items: { kind: string; criterion?: string; scenario_code: string; avg?: number }[] };
}

export default function Progress() {
  const { t, lang } = useI18n();
  const { data, error, loading, reload } = useAsync(() => api.get<Data>('/student/progress'));
  const [title, setTitle] = useState(''); const [crit, setCrit] = useState(''); const [target, setTarget] = useState('');
  if (loading) return <Loading />;
  if (error || !data) return <ErrorNotice error={error} onRetry={reload} />;
  const byKey = Object.fromEntries(data.byCriterion.map((c) => [c.key, c]));
  const addGoal = async () => {
    if (!title.trim()) return;
    await api.post('/student/goals', { title, criterion: crit || null, target_score: target ? Number(target) : null });
    setTitle(''); setCrit(''); setTarget(''); reload();
  };
  return (
    <div className="space-y-6">
      <PageHeader title={t('progress.title')} />
      {data.timeline.length === 0 ? <Empty action={<Link to="/app/practice" className="font-bold text-[var(--brand)]">{t('student.start')}</Link>}>{t('progress.empty')}</Empty> : (
        <>
          <Panel title={t('progress.timeline')}><LineChart points={data.timeline.map((p) => ({ label: formatDate(p.created_at, lang), value: p.overall_score }))} /></Panel>
          <Panel title={t('progress.byCriterion')}>
            <ul className="grid gap-x-10 gap-y-4 md:grid-cols-2">
              {CRITS.map((k) => { const c = byKey[k]; return (
                <li key={k}>
                  <div className="mb-1.5 flex justify-between text-sm"><span className="font-bold">{t(`crit.${k}`)}</span><span className="tabular-nums">{c ? <>{c.avg} <span className="text-ink-soft">· {t('progress.last')} {c.last}</span></> : '—'}</span></div>
                  <ScoreBar value={c?.avg ?? null} muted={!c} />
                </li>
              ); })}
            </ul>
          </Panel>
        </>
      )}
      {(() => {
        // Évolution à l'oral : séances avec au moins une réponse orale mesurée
        const oral = (data.oral ?? []).filter((o) => o.summary.voice_answers > 0);
        if (oral.length < 1) return null;
        const series: [string, (s: OralSummary) => number | null][] = [
          ['progress.oral.wpm', (s) => s.avg_wpm], ['progress.oral.fillers', (s) => s.fillers_per_100], ['progress.oral.think', (s) => s.avg_think_s],
        ];
        return (
          <Panel title={t('progress.oral')}>
            <div className="grid gap-6 lg:grid-cols-3">
              {series.map(([label, pick]) => {
                const pts = oral.map((o) => ({ label: formatDate(o.started_at, lang), value: pick(o.summary) })).filter((p): p is { label: string; value: number } => p.value !== null);
                return <div key={label}><p className="mb-2 text-sm font-bold">{t(label)}</p>{pts.length ? <LineChart points={pts} height={150} max={Math.ceil(Math.max(5, ...pts.map((p) => p.value)) * 1.25)} /> : <p className="text-sm text-ink-soft">—</p>}</div>;
              })}
            </div>
          </Panel>
        );
      })()}
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title={t('progress.goals')}>
          <ul className="mb-5 divide-y divide-line">
            {data.goals.map((g) => {
              const cur = g.criterion ? byKey[g.criterion]?.last : null;
              const reached = g.target_score != null && cur != null && cur >= g.target_score;
              return (
                <li key={g.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div><p className={g.status === 'achieved' ? 'line-through text-ink-soft' : 'font-bold'}>{g.title}</p>
                    {g.criterion && <p className="text-sm text-ink-soft">{t(`crit.${g.criterion}`)}{g.target_score != null && ` · ${cur ?? '—'} / ${g.target_score}`} {reached && <Badge tone="mint">{t('progress.goal.achieved')}</Badge>}</p>}</div>
                  <div className="flex gap-1">
                    {g.status !== 'achieved' && <Button size="sm" variant="ghost" onClick={async () => { await api.patch(`/student/goals/${g.id}`, { status: 'achieved' }); reload(); }}>✓</Button>}
                    <Button size="sm" variant="ghost" aria-label={t('common.delete')} onClick={async () => { await api.del(`/student/goals/${g.id}`); reload(); }}>✕</Button>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
            <Field label={t('progress.goal.title')}>{(id) => <Input id={id} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />}</Field>
            <Field label={t('progress.goal.target')}>{(id) => <Input id={id} type="number" min={0} max={100} value={target} onChange={(e) => setTarget(e.target.value)} className="w-24" />}</Field>
            <Field label={t('progress.goal.criterion')}>{(id) => <Select id={id} value={crit} onChange={(e) => setCrit(e.target.value)}><option value="">—</option>{CRITS.map((k) => <option key={k} value={k}>{t(`crit.${k}`)}</option>)}</Select>}</Field>
            <div className="flex items-end"><Button onClick={addGoal} disabled={!title.trim()}>{t('progress.goal.add')}</Button></div>
          </div>
        </Panel>
        <Panel title={t('progress.exercises')}>
          <ul className="space-y-3">
            {data.recommendations.items.map((r, i) => (
              <li key={i} className="flex items-center justify-between gap-3 border-s-[3px] border-saffron ps-3">
                <span>{r.criterion && r.criterion !== 'all' ? <>{t(`crit.${r.criterion}`)} · <b>{r.avg}</b></> : t('student.reco.first')}</span>
                <Link to={`/app/practice?scenario=${r.scenario_code}`} className="text-sm font-bold text-[var(--brand)]">{t('practice.start')}</Link>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}

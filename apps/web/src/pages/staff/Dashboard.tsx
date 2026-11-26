import { useState } from 'react';
import { useI18n } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useAsync } from '../../lib/useAsync';
import { ErrorNotice, Input, Loading, PageHeader, Panel, Stat, Empty } from '../../components/ui';
import { Bars, Columns } from '../../components/charts';
import { pick, type L10n } from '../../lib/types';

interface Stats {
  period: { from: string; to: string };
  totals: { students: number; active_students: number; simulations: number; completed: number; avg_score: number | null };
  weekly: { week: string; simulations: number; avg_score: number | null }[];
  scenarios: { title: L10n; n: number; avg_score: number | null }[];
  difficulties: { key: string; avg: number; n: number }[];
  progression: { avg_progress: number | null; students_with_2plus: number };
}
const iso = (d: Date) => d.toISOString().slice(0, 10);

export default function StaffDashboard() {
  const { t, lang } = useI18n();
  const { me } = useAuth();
  const [from, setFrom] = useState(iso(new Date(Date.now() - 90 * 864e5)));
  const [to, setTo] = useState(iso(new Date()));
  const { data, error, loading, reload } = useAsync(() => api.get<Stats>(`/pedagogy/stats?from=${from}&to=${to}`), [from, to]);
  const scoped = me?.role === 'collaborator' && !me.tenant?.settings.collaborators_see_all;
  return (
    <div className="space-y-6">
      <PageHeader title={me?.tenant?.branding.display_name || me?.tenant?.name || t('staff.dashboard')} lead={scoped ? t('staff.scopeNote') : undefined} action={
        <div className="flex flex-wrap items-center gap-2 text-sm">{me?.tenant?.entitlements.features.analytics_export && <a href="/api/pedagogy/stats/export.csv" className="me-2 inline-flex h-10 items-center rounded-[10px] border border-line bg-surface px-3 font-bold hover:border-[var(--brand)]">{t('staff.export')}</a>}<span className="font-bold">{t('staff.period')}</span>
          <Input type="date" aria-label={t('common.from')} value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="w-auto" />
          <span>{t('common.to')}</span><Input type="date" aria-label={t('common.to')} value={to} min={from} onChange={(e) => setTo(e.target.value)} className="w-auto" />
        </div>} />
      {loading && !data ? <Loading /> : error || !data ? <ErrorNotice error={error} onRetry={reload} /> : (
        <>
          <section className="grid grid-cols-2 gap-6 rounded-[var(--radius-card)] border border-line bg-surface p-6 md:grid-cols-5">
            <Stat label={t('staff.totals.students')} value={data.totals.students} />
            <Stat label={t('staff.totals.active')} value={data.totals.active_students} />
            <Stat label={t('staff.totals.sims')} value={data.totals.simulations} />
            <Stat label={t('staff.totals.completed')} value={data.totals.completed} />
            <Stat label={t('staff.totals.avg')} value={data.totals.avg_score} />
          </section>
          <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
            <Panel title={t('staff.weekly')}>{data.weekly.length ? <Columns items={data.weekly.map((w) => ({ label: w.week.slice(5), value: w.simulations }))} /> : <Empty>{t('common.none')}</Empty>}</Panel>
            <Panel title={t('staff.progression')}>
              <div className="font-display text-5xl font-extrabold tabular-nums">{data.progression.avg_progress == null ? '—' : `${data.progression.avg_progress > 0 ? '+' : ''}${data.progression.avg_progress}`}</div>
              <p className="mt-2 text-sm text-ink-soft">{t('staff.progression.d', { n: data.progression.students_with_2plus })}</p>
            </Panel>
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title={t('staff.difficulties')}>
              <p className="mb-4 text-sm text-ink-soft">{t('staff.difficulties.d')}</p>
              {data.difficulties.length ? <Bars items={data.difficulties.slice(0, 9).map((d) => ({ label: t(`crit.${d.key}`), value: d.avg, sub: `n=${d.n}` }))} /> : <Empty>{t('common.none')}</Empty>}
            </Panel>
            <Panel title={t('staff.scenariosUsed')}>
              {data.scenarios.length ? <Bars max={1} items={data.scenarios.map((s) => ({ label: pick(s.title, lang), value: s.n, sub: s.avg_score != null ? `⌀ ${s.avg_score}` : undefined }))} /> : <Empty>{t('common.none')}</Empty>}
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}

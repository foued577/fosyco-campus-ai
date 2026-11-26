import { Link } from 'react-router';
import { formatDate, useI18n } from '../../lib/i18n';
import { useAuth } from '../../lib/auth';
import { api } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { Badge, Empty, ErrorNotice, Loading, Panel, Stat } from '../../components/ui';
import { pick, type L10n } from '../../lib/types';

interface Dash {
  stats: { simulations: number; completed: number; avg_score: number | null; last_score: number | null; best_score: number | null };
  inProgress: null | { id: string; mode: string; level: string; started_at: string; title: L10n };
  assignments: { id: string; level: string; due_at: string | null; note: string; scenario_id: string; title: L10n; code: string }[];
  recent: { id: string; status: string; mode: string; level: string; started_at: string; title: L10n; overall_score: number | null; evaluation_status: string | null }[];
  profileCompleted: boolean; welcome: Partial<Record<string, string>> | null;
  recommendations: { basedOn: number; items: { kind: string; scenario_code: string; criterion?: string; label?: string; avg?: number; reason?: string }[] };
}

export default function StudentDashboard() {
  const { t, lang } = useI18n();
  const { me } = useAuth();
  const { data, error, loading, reload } = useAsync(() => api.get<Dash>('/student/dashboard'));
  if (loading) return <Loading />;
  if (error || !data) return <ErrorNotice error={error} onRetry={reload} />;
  const first = me?.user.display_name.split(' ')[0] ?? '';
  const resumeTo = data.inProgress ? `/app/sim/${data.inProgress.id}` : data.assignments[0] ? `/app/practice?assignment=${data.assignments[0].id}` : '/app/practice';

  return (
    <div className="space-y-8">
      <section className="grid gap-6 rounded-[22px] bg-ink p-7 text-paper md:grid-cols-[1.4fr_1fr] md:items-end sm:p-9">
        <div>
          <h1 className="text-[clamp(1.8rem,3.5vw,2.6rem)] font-extrabold">{t('student.welcome', { name: first })}</h1>
          {data.welcome?.[lang] && <p className="mt-3 max-w-[60ch] opacity-85">{data.welcome[lang]}</p>}
          {data.inProgress && <p className="mt-3 opacity-85">{t('student.inProgress')} : <b>{pick(data.inProgress.title, lang)}</b></p>}
        </div>
        <div className="flex flex-wrap gap-3 md:justify-end">
          {data.profileCompleted
            ? <Link to={resumeTo} className="inline-flex h-12 items-center rounded-[10px] bg-[var(--brand-accent)] px-6 font-bold text-[#14213d]">{data.stats.simulations ? t('student.resume') : t('student.start')}</Link>
            : <Link to="/app/profile" className="inline-flex h-12 items-center rounded-[10px] bg-[var(--brand-accent)] px-6 font-bold text-[#14213d]">{t('student.profileCta.button')}</Link>}
          <Link to="/app/analyzer" className="inline-flex h-12 items-center rounded-[10px] border border-paper/30 px-5 font-bold">{t('student.prepare')}</Link>
        </div>
      </section>

      {!data.profileCompleted && <div className="rounded-[14px] border border-saffron/60 bg-saffron-soft p-4">{t('student.profileCta')}</div>}

      <section className="grid grid-cols-2 gap-6 rounded-[var(--radius-card)] border border-line bg-surface p-6 md:grid-cols-4">
        <Stat label={t('student.stats.sims')} value={data.stats.simulations} />
        <Stat label={t('student.stats.avg')} value={data.stats.avg_score} />
        <Stat label={t('student.stats.last')} value={data.stats.last_score} />
        <Stat label={t('student.stats.best')} value={data.stats.best_score} />
      </section>

      <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
        <div className="space-y-6">
          {data.assignments.length > 0 && (
            <Panel title={t('student.assignments')}>
              <ul className="divide-y divide-line">
                {data.assignments.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <div><div className="font-bold">{pick(a.title, lang)}</div><div className="text-sm text-ink-soft">{t(`level.${a.level}`)}{a.due_at && ` · ${t('student.due', { date: formatDate(a.due_at, lang) })}`}</div>{a.note && <p className="mt-1 text-sm">{a.note}</p>}</div>
                    <Link to={`/app/practice?assignment=${a.id}`} className="inline-flex h-9 items-center rounded-md bg-[var(--brand)] px-4 text-sm font-bold text-white">{t('practice.start')}</Link>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          <Panel title={t('student.recent')} action={<Link to="/app/history" className="text-sm font-bold text-[var(--brand)]">{t('nav.history')}</Link>}>
            {data.recent.length === 0 ? <Empty>{t('student.empty')}</Empty> : (
              <ul className="divide-y divide-line">
                {data.recent.map((s) => (
                  <li key={s.id}>
                    <Link to={s.status === 'in_progress' ? `/app/sim/${s.id}` : `/app/report/${s.id}`} className="flex items-center justify-between gap-3 py-3 hover:text-[var(--brand)]">
                      <div className="min-w-0"><div className="truncate font-bold">{pick(s.title, lang)}</div><div className="text-sm text-ink-soft">{formatDate(s.started_at, lang)} · {t(`mode.${s.mode}`)} · {t(`level.${s.level}`)}</div></div>
                      {s.overall_score != null ? <span className="font-display text-xl font-extrabold tabular-nums">{s.overall_score}</span> : <Badge tone={s.status === 'in_progress' ? 'brand' : 'neutral'}>{t(`status.${s.evaluation_status ?? s.status}`)}</Badge>}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
        <Panel title={t('student.reco')}>
          <ul className="space-y-4">
            {data.recommendations.items.map((r, i) => (
              <li key={i} className="border-s-[3px] border-saffron ps-4">
                <p>{r.kind === 'start' ? t('student.reco.first') : t('student.reco.criterion', { label: r.criterion && r.criterion !== 'all' ? t(`crit.${r.criterion}`) : r.label ?? '', avg: r.avg ?? 0 })}</p>
                <Link to={`/app/practice?scenario=${r.scenario_code}`} className="mt-1 inline-block text-sm font-bold text-[var(--brand)]">{t('practice.start')}</Link>
              </li>
            ))}
          </ul>
          {data.recommendations.basedOn > 0 && <p className="mt-4 text-sm text-ink-soft">{t('student.reco.based', { n: Math.min(3, data.recommendations.basedOn) })}</p>}
        </Panel>
      </div>
    </div>
  );
}

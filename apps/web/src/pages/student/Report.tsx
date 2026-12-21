import { useEffect } from 'react';
import { Link, useParams } from 'react-router';
import { formatDate, useI18n } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useAsync } from '../../lib/useAsync';
import { Badge, Button, ErrorNotice, Loading, Notice, Panel, ScoreBar, ScoreDial, Spinner } from '../../components/ui';
import { pick, type Coaching, type Evaluation, type L10n, type Message } from '../../lib/types';
import { Logo } from '../../components/Logo';

interface Data {
  simulation: { id: string; status: string; mode: string; level: string; title: L10n; code: string; started_at: string; student_name: string; interviewer: { name: string } };
  messages: Message[]; evaluation: Evaluation | null; coaching: Coaching | null;
}

/** Indicateur chiffré du coaching oral */
function Stat({ label, value, unit }: { label: string; value: string | number | null; unit: string }) {
  return (
    <div className="rounded-[14px] border border-line bg-paper p-4 break-inside-avoid">
      <p className="text-sm font-bold text-ink-soft">{label}</p>
      <p className="mt-1 font-display text-2xl font-extrabold tabular-nums">{value ?? '—'}</p>
      <p className="text-xs text-ink-soft">{unit}</p>
    </div>
  );
}

function OralCoaching({ c }: { c: Coaching }) {
  const { t } = useI18n();
  const s = c.summary;
  return (
    <Panel title={t('report.oral')}>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={t('report.oral.wpm')} value={s.avg_wpm} unit={t('report.oral.wpm.u')} />
        <Stat label={t('report.oral.fillers')} value={s.fillers_per_100} unit={t('report.oral.fillers.u')} />
        <Stat label={t('report.oral.think')} value={s.avg_think_s} unit={t('report.oral.think.u')} />
        <Stat label={t('report.oral.words')} value={s.avg_words} unit={t('report.oral.words.u')} />
      </div>
      <ul className="mt-5 space-y-2">
        {c.tips.map((tip, i) => <li key={i} className="flex gap-2"><span className="text-[var(--brand)]">•</span>{t(`coach.${tip.code}`, tip.params)}</li>)}
      </ul>
      <details className="mt-5 print:hidden">
        <summary className="cursor-pointer font-bold">{t('report.oral.perAnswer')}</summary>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[520px] text-sm">
            <thead><tr className="text-start text-ink-soft"><th className="py-2 text-start">{t('report.oral.col.q')}</th><th>{t('report.oral.col.words')}</th><th>{t('report.oral.col.wpm')}</th><th>{t('report.oral.col.fillers')}</th><th>{t('report.oral.col.think')}</th></tr></thead>
            <tbody className="divide-y divide-line" lang="fr">
              {c.answers.map((a, i) => (
                <tr key={i}><td className="max-w-[34ch] truncate py-2 pe-3" title={a.question}>{a.question}</td><td className="text-center tabular-nums">{a.words}</td><td className="text-center tabular-nums">{a.wpm ?? '—'}</td><td className="text-center tabular-nums">{a.fillers}</td><td className="text-center tabular-nums">{a.think_s !== null ? `${a.think_s} s` : '—'}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <p className="mt-4 text-xs text-ink-soft">{t('report.oral.note')}</p>
    </Panel>
  );
}

export default function Report() {
  const { id } = useParams();
  const { t, lang } = useI18n();
  const { me } = useAuth();
  const { data, error, loading, reload } = useAsync(() => api.get<Data>(`/simulations/${id}`), [id]);
  const pending = data?.evaluation?.status === 'pending';
  useEffect(() => { if (!pending) return; const iv = setInterval(reload, 4000); return () => clearInterval(iv); }, [pending, reload]);

  if (loading && !data) return <Loading />;
  if (error || !data) return <ErrorNotice error={error} onRetry={reload} />;
  const { simulation: s, evaluation: ev } = data;
  const isStudent = me?.role === 'student';
  const r = ev?.report;

  return (
    <div className="space-y-8 print:space-y-5">
      {/* En-tête du document imprimé / PDF */}
      <div className="hidden items-center justify-between border-b border-line pb-3 print:flex"><Logo /><span className="text-sm text-ink-soft">{s.student_name}</span></div>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-ink-soft">{t('report.title')} · {formatDate(s.started_at, lang, true)}{!isStudent && ` · ${s.student_name}`}</p>
          <h1 className="mt-1 text-[clamp(1.6rem,3vw,2.2rem)] font-extrabold">{pick(s.title, lang)}</h1>
          <p className="text-ink-soft">{s.interviewer?.name} · {t(`mode.${s.mode}`)} · {t(`level.${s.level}`)}</p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          {ev?.status === 'ready' && <Button variant="secondary" onClick={() => window.print()}>{t('report.pdf')}</Button>}
          {isStudent && <Link to={`/app/practice?scenario=${s.code}`} className="inline-flex h-10 items-center rounded-md border border-line bg-surface px-4 font-bold hover:border-[var(--brand)]">{t('report.again')}</Link>}
        </div>
      </header>

      {s.status === 'abandoned' && <Notice tone="warn">{t('report.abandoned')}</Notice>}
      {ev?.status === 'pending' && <Notice><span className="flex items-center gap-3"><Spinner small />{t('report.pending')}</span></Notice>}
      {ev?.status === 'failed' && <Notice tone="error" action={isStudent && <Button size="sm" variant="secondary" onClick={async () => { await api.post(`/simulations/${id}/evaluation/retry`); reload(); }}>{t('report.retry')}</Button>}>{t('report.failed')}</Notice>}

      {ev?.status === 'ready' && r && (
        <>
          <section className="grid gap-8 rounded-[22px] border border-line bg-surface p-6 md:grid-cols-[auto_1fr] md:items-center sm:p-8">
            <div className="flex flex-col items-center gap-2"><ScoreDial score={ev.overall_score} label={t('report.overall')} /><span className="text-sm font-bold">{t('report.overall')}</span><span className="text-xs text-ink-soft">{t('report.coverage', r.coverage)}</span></div>
            <div><p className="max-w-[65ch] text-[1.05rem] leading-relaxed" lang="fr">{r.summary}</p><p className="mt-4 border-s-[3px] border-saffron ps-3 text-sm text-ink-soft">{t('landing.eval.disclaimer')}</p></div>
          </section>

          <Panel title={t('report.criteria')}>
            <ul className="divide-y divide-line">
              {ev.criteria.map((c) => (
                <li key={c.key} className="grid gap-3 py-4 first:pt-0 last:pb-0 md:grid-cols-[220px_1fr]">
                  <div>
                    <div className="flex items-baseline justify-between gap-2"><span className="font-bold">{t(`crit.${c.key}`)}</span><span className="font-display text-lg font-extrabold tabular-nums">{c.assessed ? c.score : '—'}</span></div>
                    <div className="mt-1.5"><ScoreBar value={c.score} muted={!c.assessed} /></div>
                    {!c.assessed && <Badge>{t('report.notAssessed')}</Badge>}
                  </div>
                  <div className="text-[0.95rem]" lang="fr">
                    <p className="text-ink-soft">{c.justification}</p>
                    {c.evidence.length > 0 && <div className="mt-2 space-y-1">{c.evidence.map((q, i) => <p key={i}><span className="me-2 text-xs font-bold text-ink-soft">{t('report.evidence')}</span><span className="mark">« {q} »</span></p>)}</div>}
                  </div>
                </li>
              ))}
            </ul>
          </Panel>

          {data.coaching && <OralCoaching c={data.coaching} />}

          <div className="grid gap-6 md:grid-cols-2">
            <Panel title={t('report.strengths')}>
              <ul className="space-y-3" lang="fr">{r.strengths.map((x, i) => <li key={i} className="border-s-[3px] border-mint ps-3"><p className="font-bold">{x.point}</p>{x.evidence && <p className="mt-1 text-sm"><span className="mark">« {x.evidence} »</span></p>}</li>)}</ul>
            </Panel>
            <Panel title={t('report.weaknesses')}>
              <ul className="space-y-3" lang="fr">{r.weaknesses.map((x, i) => <li key={i} className="border-s-[3px] border-rose ps-3"><p className="font-bold">{x.point}</p>{x.evidence && <p className="mt-1 text-sm"><span className="mark">« {x.evidence} »</span></p>}</li>)}</ul>
            </Panel>
          </div>

          {r.answers_to_improve.length > 0 && (
            <Panel title={t('report.improve')}>
              <div className="space-y-6" lang="fr">
                {r.answers_to_improve.map((a, i) => (
                  <article key={i} className="grid gap-4 md:grid-cols-2">
                    <div><p className="text-sm font-bold text-ink-soft">{a.question}</p><p className="mt-2 rounded-lg bg-paper p-3"><span className="block text-xs font-bold text-ink-soft">{t('report.yourAnswer')}</span>« {a.answer_excerpt} »</p><p className="mt-2 text-sm"><b>{t('report.issue')} :</b> {a.issue}</p></div>
                    <div className="rounded-lg border border-mint/40 bg-mint-soft p-3"><span className="block text-xs font-bold text-mint">{t('report.rephrase')}</span><p className="mt-1">{a.suggested_rephrasing}</p></div>
                  </article>
                ))}
              </div>
            </Panel>
          )}

          <div className="grid gap-6 md:grid-cols-2">
            <Panel title={t('report.advice')}><ul className="space-y-2" lang="fr">{r.personalized_advice.map((a, i) => <li key={i} className="flex gap-2"><span className="text-[var(--brand)]">•</span>{a}</li>)}</ul></Panel>
            <Panel title={t('report.plan')}><ol className="space-y-3" lang="fr">{r.progression_plan.map((p, i) => <li key={i} className="flex gap-3"><span className="grid size-7 shrink-0 place-items-center rounded-full bg-[var(--brand)] text-sm font-bold text-white">{i + 1}</span><div><p className="font-bold">{p.step}</p><p className="text-sm text-ink-soft">{p.exercise}</p></div></li>)}</ol></Panel>
          </div>
        </>
      )}

      <details className="rounded-[var(--radius-card)] border border-line bg-surface print:hidden">
        <summary className="cursor-pointer px-5 py-3.5 font-bold">{t('report.transcript')} ({data.messages.length})</summary>
        <div className="space-y-3 border-t border-line p-5" lang="fr">
          {data.messages.map((m) => <p key={m.id} className={m.role === 'student' ? 'ps-6' : ''}><b className={m.role === 'student' ? 'text-[var(--brand)]' : ''}>{m.role === 'student' ? (isStudent ? t('room.you') : s.student_name) : s.interviewer?.name} :</b> {m.content}</p>)}
        </div>
      </details>
    </div>
  );
}

import { useState } from 'react';
import { Link } from 'react-router';
import { formatDate, useI18n } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { Badge, Button, Empty, ErrorNotice, Loading, Modal, PageHeader, ScoreBar } from '../../components/ui';
import { pick, type Criterion, type L10n } from '../../lib/types';

interface Row { id: string; status: string; mode: string; level: string; started_at: string; title: L10n; code: string; overall_score: number | null; evaluation_status: string | null }

export default function History() {
  const { t, lang } = useI18n();
  const list = useAsync(() => api.get<Row[]>('/simulations'));
  const [sel, setSel] = useState<string[]>([]);
  const [cmp, setCmp] = useState<null | [{ title: L10n; date: string; score: number | null; criteria: Criterion[] }, { title: L10n; date: string; score: number | null; criteria: Criterion[] }]>(null);
  if (list.loading) return <Loading />;
  if (list.error) return <ErrorNotice error={list.error} onRetry={list.reload} />;
  const rows = list.data!;
  const toggle = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s.slice(-1), id]));
  const compare = async () => {
    const ds = await Promise.all(sel.map((id) => api.get<{ simulation: { title: L10n; started_at: string }; evaluation: { overall_score: number; criteria: Criterion[] } }>(`/simulations/${id}`)));
    const m = ds.map((d) => ({ title: d.simulation.title, date: d.simulation.started_at, score: d.evaluation.overall_score, criteria: d.evaluation.criteria }))
      .sort((a, b) => a.date.localeCompare(b.date));
    setCmp([m[0], m[1]]);
  };
  return (
    <div>
      <PageHeader title={t('history.title')} action={<Button variant="secondary" disabled={sel.length !== 2} onClick={compare}>{t('history.compare')} ({sel.length}/2)</Button>} />
      {rows.length === 0 ? <Empty action={<Link to="/app/practice" className="font-bold text-[var(--brand)]">{t('student.start')}</Link>}>{t('student.empty')}</Empty> : (
        <>
          <p className="mb-3 text-sm text-ink-soft">{t('history.compare.pick')}</p>
          <div className="overflow-x-auto rounded-[var(--radius-card)] border border-line bg-surface">
            <table className="w-full text-start text-[0.95rem]">
              <thead className="border-b border-line text-sm text-ink-soft"><tr><th className="w-10 p-3" /><th className="p-3 text-start">{t('nav.scenarios')}</th><th className="p-3 text-start">{t('common.date')}</th><th className="p-3 text-start">{t('practice.mode')}</th><th className="p-3 text-start">{t('common.status')}</th><th className="p-3 text-end">{t('common.score')}</th><th className="p-3" /></tr></thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="p-3"><input type="checkbox" aria-label={t('history.compare')} disabled={r.evaluation_status !== 'ready'} checked={sel.includes(r.id)} onChange={() => toggle(r.id)} className="accent-[var(--brand)]" /></td>
                    <td className="p-3 font-bold"><Link to={r.status === 'in_progress' ? `/app/sim/${r.id}` : `/app/report/${r.id}`} className="hover:text-[var(--brand)]">{pick(r.title, lang)}</Link><div className="text-sm font-normal text-ink-soft">{t(`level.${r.level}`)}</div></td>
                    <td className="p-3 text-ink-soft">{formatDate(r.started_at, lang, true)}</td>
                    <td className="p-3">{t(`mode.${r.mode}`)}</td>
                    <td className="p-3"><Badge tone={r.status === 'completed' ? 'mint' : r.status === 'in_progress' ? 'brand' : 'neutral'}>{t(`status.${r.status}`)}</Badge></td>
                    <td className="p-3 text-end font-display text-lg font-extrabold tabular-nums">{r.overall_score ?? '—'}</td>
                    <td className="p-3 text-end"><Button size="sm" variant="ghost" onClick={async () => { if (confirm(t('history.delete.confirm'))) { await api.del(`/simulations/${r.id}`); list.reload(); } }}>{t('common.delete')}</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <Modal open={!!cmp} onClose={() => setCmp(null)} title={t('compare.title')} wide>
        {cmp && (
          <div>
            <div className="mb-5 grid grid-cols-[1fr_auto_auto_auto] items-end gap-x-6 gap-y-1 text-sm">
              <span />{cmp.map((c, i) => <span key={i} className="text-end font-bold">{formatDate(c.date, lang)}<br /><span className="font-normal text-ink-soft">{pick(c.title, lang)}</span></span>)}<span className="text-end font-bold">{t('compare.delta')}</span>
            </div>
            <ul className="divide-y divide-line">
              {[{ key: 'overall', label: t('report.overall'), a: cmp[0].score, b: cmp[1].score }, ...cmp[1].criteria.map((c) => ({ key: c.key, label: t(`crit.${c.key}`), a: cmp[0].criteria.find((x) => x.key === c.key)?.score ?? null, b: c.score }))].map((row) => {
                const d = row.a != null && row.b != null ? row.b - row.a : null;
                return (
                  <li key={row.key} className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-x-6 py-2.5">
                    <div><span className={row.key === 'overall' ? 'font-bold' : ''}>{row.label}</span><div className="mt-1 max-w-48"><ScoreBar value={row.b} /></div></div>
                    <span className="w-10 text-end tabular-nums">{row.a ?? '—'}</span><span className="w-10 text-end font-bold tabular-nums">{row.b ?? '—'}</span>
                    <span className={`w-12 text-end font-bold tabular-nums ${d == null ? '' : d > 0 ? 'text-mint' : d < 0 ? 'text-rose' : 'text-ink-soft'}`}>{d == null ? '—' : d > 0 ? `+${d}` : d}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </Modal>
    </div>
  );
}

import { useState } from 'react';
import { Link } from 'react-router';
import { formatDate, useI18n } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { Button, Checkbox, Loading, Notice, PageHeader, Panel, useErrorText } from '../../components/ui';

interface Result { overview: string; transitions: { from: string; to: string; note: string }[]; coherence_points: string[]; to_clarify: string[]; likely_questions: string[]; improvement_tips: string[] }

export default function Analyzer() {
  const { t, lang } = useI18n(); const err = useErrorText();
  const prev = useAsync(() => api.get<{ id: string; result: Result; created_at: string }[]>('/student/analyzer'));
  const consents = useAsync(() => api.get<Record<string, boolean>>('/student/consents'));
  const [running, setRunning] = useState(false); const [error, setError] = useState(''); const [docs, setDocs] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  const run = async () => {
    setRunning(true); setError('');
    try { const r = await api.post<{ id: string }>('/student/analyzer', { include_documents: docs }); await prev.reload(); setShown(r.id); }
    catch (e) { setError(err(e)); } finally { setRunning(false); }
  };
  if (prev.loading) return <Loading />;
  const current = prev.data?.find((a) => a.id === shown) ?? prev.data?.[0];
  const List = ({ items, tone }: { items: string[]; tone: string }) => <ul className="space-y-2" lang="fr">{items.map((x, i) => <li key={i} className={`border-s-[3px] ${tone} ps-3`}>{x}</li>)}</ul>;
  return (
    <div className="space-y-6">
      <PageHeader title={t('analyzer.title')} lead={t('analyzer.lead')} action={
        <div className="flex flex-col items-end gap-2">
          <Button size="lg" onClick={run} loading={running}>{running ? t('analyzer.running') : t('analyzer.run')}</Button>
          {consents.data?.documents && <Checkbox checked={docs} onChange={setDocs} label={t('analyzer.includeDocs')} />}
        </div>} />
      {error && <Notice tone="error" action={error === t('error.profile_required') && <Link to="/app/profile" className="font-bold">{t('student.profileCta.button')}</Link>}>{error}</Notice>}
      <p className="border-s-[3px] border-saffron ps-3 text-ink-soft">{t('analyzer.note')}</p>
      {current && (
        <>
          <section className="rounded-[22px] bg-ink p-7 text-paper"><p className="text-sm opacity-70">{formatDate(current.created_at, lang, true)}</p><p className="mt-2 max-w-[70ch] text-[1.1rem] leading-relaxed" lang="fr">{current.result.overview}</p></section>
          {current.result.transitions.length > 0 && (
            <Panel title={t('analyzer.transitions')}>
              <ul className="space-y-4" lang="fr">
                {current.result.transitions.map((tr, i) => (
                  <li key={i} className="grid items-center gap-3 sm:grid-cols-[auto_auto_auto_1fr]">
                    <span className="rounded-md bg-paper px-3 py-1.5 font-bold">{tr.from}</span><span aria-hidden="true" className="text-saffron rtl:rotate-180">⟶</span><span className="rounded-md bg-[var(--brand)]/10 px-3 py-1.5 font-bold text-[var(--brand)]">{tr.to}</span><span className="text-ink-soft">{tr.note}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          <div className="grid gap-6 md:grid-cols-2">
            <Panel title={t('analyzer.coherence')}><List items={current.result.coherence_points} tone="border-mint" /></Panel>
            <Panel title={t('analyzer.clarify')}><List items={current.result.to_clarify} tone="border-rose" /></Panel>
            <Panel title={t('analyzer.questions')}><ol className="list-decimal space-y-2 ps-5" lang="fr">{current.result.likely_questions.map((q, i) => <li key={i}>{q}</li>)}</ol></Panel>
            <Panel title={t('analyzer.tips')}><List items={current.result.improvement_tips} tone="border-saffron" /></Panel>
          </div>
        </>
      )}
      {prev.data && prev.data.length > 1 && (
        <Panel title={t('analyzer.previous')}>
          <ul className="flex flex-wrap gap-2">{prev.data.map((a) => <li key={a.id}><Button size="sm" variant={a.id === current?.id ? 'primary' : 'secondary'} onClick={() => setShown(a.id)}>{formatDate(a.created_at, lang, true)}</Button></li>)}</ul>
        </Panel>
      )}
    </div>
  );
}

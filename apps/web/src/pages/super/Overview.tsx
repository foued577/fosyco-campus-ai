import { useI18n } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { Badge, ErrorNotice, Loading, PageHeader, Panel, Stat } from '../../components/ui';
import { Columns } from '../../components/charts';

interface S { totals: Record<string, number | null>; monthly: { month: string; simulations: number }[]; usage: { kind: string; quantity: number }[] }
interface Sys { ai: { available: boolean }; voice: { stt: boolean; tts: boolean }; details?: { ai: { reachable: boolean; model: string; modelInstalled: boolean; installed?: string[]; queue?: { active: number; queued: number } } } }

export default function SuperOverview() {
  const { t } = useI18n();
  const stats = useAsync(() => api.get<S>('/super/stats'));
  const sys = useAsync(() => api.get<Sys>('/system/status'));
  if (stats.loading) return <Loading />;
  if (stats.error || !stats.data) return <ErrorNotice error={stats.error} onRetry={stats.reload} />;
  const s = stats.data.totals;
  const Svc = ({ label, ok, extra }: { label: string; ok: boolean; extra?: string }) => (
    <li className="flex items-center justify-between gap-3 py-2.5"><span><b>{label}</b>{extra && <span className="block text-sm text-ink-soft">{extra}</span>}</span><Badge tone={ok ? 'mint' : 'rose'}>{ok ? t('super.system.ok') : t('super.system.down')}</Badge></li>
  );
  const ai = sys.data?.details?.ai;
  return (
    <div className="space-y-6">
      <PageHeader title={t('super.overview')} lead={t('brand.signature')} />
      <section className="grid grid-cols-2 gap-6 rounded-[var(--radius-card)] border border-line bg-surface p-6 md:grid-cols-3 xl:grid-cols-6">
        <Stat label={t('super.stats.tenants')} value={`${s.active_tenants}/${s.tenants}`} />
        <Stat label={t('super.stats.students')} value={s.students} />
        <Stat label={t('super.stats.sims')} value={s.simulations_this_month} sub={`${s.simulations} au total`} />
        <Stat label={t('super.stats.evals')} value={s.evaluations} />
        <Stat label={t('super.stats.avg')} value={s.avg_score} />
        <Stat label={t('super.stats.sales')} value={s.new_sales_requests} />
      </section>
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Panel title={t('super.monthly')}>{stats.data.monthly.length === 0 ? <p className="text-ink-soft">{t('common.none')}</p> : <Columns items={stats.data.monthly.map((m) => ({ label: m.month.slice(2), value: m.simulations }))} />}</Panel>
        <Panel title={t('nav.system')}>
          {sys.data && <ul className="divide-y divide-line">
            <Svc label={t('super.system.ai')} ok={sys.data.ai.available} extra={ai ? `${t('super.system.model')} : ${ai.model}${ai.reachable && !ai.modelInstalled ? ` (${t('super.system.missing')})` : ''}${ai.queue ? ` · ${ai.queue.active} actif(s), ${ai.queue.queued} en file` : ''}` : undefined} />
            <Svc label={t('super.system.stt')} ok={sys.data.voice.stt} />
            <Svc label={t('super.system.tts')} ok={sys.data.voice.tts} />
          </ul>}
          <h3 className="mb-2 mt-6 font-bold">{t('super.usage')}</h3>
          <ul className="space-y-1 text-sm">{stats.data.usage.map((u) => <li key={u.kind} className="flex justify-between"><span>{t(`usage.${u.kind}`)}</span><b className="tabular-nums">{Math.round(u.quantity).toLocaleString()}</b></li>)}</ul>
        </Panel>
      </div>
    </div>
  );
}

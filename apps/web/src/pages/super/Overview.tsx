import { useI18n } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { Badge, ErrorNotice, Loading, PageHeader, Panel, Stat } from '../../components/ui';
import { Columns } from '../../components/charts';

interface S { totals: Record<string, number | null>; monthly: { month: string; simulations: number }[]; usage: { kind: string; quantity: number }[] }
interface Sys {
  ai: { available: boolean; hosted?: boolean }; voice: { stt: boolean; tts: boolean };
  details?: {
    ai: { provider?: string; reachable: boolean; model: string; modelInstalled: boolean; installed?: string[]; queue?: { active: number; queued: number } };
    voice?: { hosted?: { stt: boolean; tts: boolean } };
  };
}
type SvcState = 'ok' | 'down' | 'off';
/** Un service non configuré (aucune URL / AI_PROVIDER=none) n'est pas « injoignable » : il n'est pas hébergé. */
const stateOf = (available: boolean, hosted: boolean | undefined): SvcState => (hosted === false ? 'off' : available ? 'ok' : 'down');

function Svc({ label, state, extra }: { label: string; state: SvcState; extra?: string }) {
  const { t } = useI18n();
  return (
    <li className="flex items-center justify-between gap-3 py-2.5"><span><b>{label}</b>{extra && <span className="block text-sm text-ink-soft">{extra}</span>}</span><Badge tone={state === 'ok' ? 'mint' : state === 'down' ? 'rose' : 'neutral'}>{t(`super.system.${state}`)}</Badge></li>
  );
}

export default function SuperOverview() {
  const { t } = useI18n();
  const stats = useAsync(() => api.get<S>('/super/stats'));
  const sys = useAsync(() => api.get<Sys>('/system/status'));
  if (stats.loading) return <Loading />;
  if (stats.error || !stats.data) return <ErrorNotice error={stats.error} onRetry={stats.reload} />;
  const s = stats.data.totals;
  const ai = sys.data?.details?.ai;
  const voiceHosted = sys.data?.details?.voice?.hosted;
  const aiState = sys.data ? stateOf(sys.data.ai.available, sys.data.ai.hosted) : 'down';
  const aiExtra = aiState === 'off'
    ? t('super.system.offHint')
    : ai ? [ai.provider && `${t('super.system.provider')} : ${ai.model?.startsWith('@cf/') ? 'Cloudflare Workers AI' : ai.provider}`, ai.model && `${t('super.system.model')} : ${ai.model}${ai.reachable && !ai.modelInstalled ? ` (${t('super.system.missing')})` : ''}`,
      ai.queue && `${ai.queue.active} actif(s), ${ai.queue.queued} en file`].filter(Boolean).join(' · ') : undefined;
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
            <Svc label={t('super.system.ai')} state={aiState} extra={aiExtra || undefined} />
            <Svc label={t('super.system.stt')} state={stateOf(sys.data.voice.stt, voiceHosted?.stt)} />
            <Svc label={t('super.system.tts')} state={stateOf(sys.data.voice.tts, voiceHosted?.tts)} />
          </ul>}
          <h3 className="mb-2 mt-6 font-bold">{t('super.usage')}</h3>
          {stats.data.usage.length === 0 && <p className="text-sm text-ink-soft">{t('common.none')}</p>}
          <ul className="space-y-1 text-sm">{stats.data.usage.map((u) => <li key={u.kind} className="flex justify-between"><span>{t(`usage.${u.kind}`)}</span><b className="tabular-nums">{Math.round(u.quantity).toLocaleString()}</b></li>)}</ul>
        </Panel>
      </div>
    </div>
  );
}

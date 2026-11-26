import { formatDate, useI18n } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { ErrorNotice, Loading, PageHeader } from '../../components/ui';

export default function Audit({ scope = 'tenant' }: { scope?: 'tenant' | 'super' }) {
  const { t, lang } = useI18n();
  const { data, error, loading, reload } = useAsync(() => api.get<{ action: string; target: string | null; meta: object; created_at: string; actor: string | null; tenant?: string | null }[]>(scope === 'super' ? '/super/audit' : '/tenant/audit'));
  if (loading) return <Loading />;
  if (error || !data) return <ErrorNotice error={error} onRetry={reload} />;
  return (
    <div>
      <PageHeader title={t('nav.audit')} />
      <div className="overflow-x-auto rounded-[var(--radius-card)] border border-line bg-surface">
        <table className="w-full text-sm">
          <thead className="border-b border-line text-ink-soft"><tr><th className="p-3 text-start">{t('common.date')}</th>{scope === 'super' && <th className="p-3 text-start">{t('nav.tenants')}</th>}<th className="p-3 text-start">{t('common.name')}</th><th className="p-3 text-start">{t('common.actions')}</th><th className="p-3 text-start">Détails</th></tr></thead>
          <tbody className="divide-y divide-line">
            {data.map((a, i) => (
              <tr key={i}><td className="whitespace-nowrap p-3 text-ink-soft">{formatDate(a.created_at, lang, true)}</td>{scope === 'super' && <td className="p-3">{a.tenant ?? '—'}</td>}<td className="p-3">{a.actor ?? '—'}</td><td className="p-3 font-bold"><code>{a.action}</code></td><td className="max-w-md truncate p-3 text-ink-soft"><code>{Object.keys(a.meta).length ? JSON.stringify(a.meta) : a.target ?? ''}</code></td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

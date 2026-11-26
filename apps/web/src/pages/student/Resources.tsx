import { useI18n } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useAsync } from '../../lib/useAsync';
import { Button, ErrorNotice, Field, Input, Loading, PageHeader, Panel, Textarea } from '../../components/ui';
import { useState } from 'react';

interface Res { id: string; is_global: boolean; kind: 'official' | 'pedagogical'; title: string; url: string | null; body: string; country: string | null }

export default function Resources() {
  const { t } = useI18n();
  const { me } = useAuth();
  const { data, error, loading, reload } = useAsync(() => api.get<Res[]>('/pedagogy/resources'));
  const [form, setForm] = useState({ title: '', url: '', body: '' });
  if (loading) return <Loading />;
  if (error || !data) return <ErrorNotice error={error} onRetry={reload} />;
  const Item = ({ r }: { r: Res }) => (
    <article className="py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-display text-lg font-bold">{r.title}</h3>
        <div className="flex gap-2">
          {r.url && <a href={r.url} target="_blank" rel="noopener noreferrer" className="text-sm font-bold text-[var(--brand)]">{t('resources.open')}</a>}
          {!r.is_global && me?.role === 'admin' && <button className="text-sm text-ink-soft hover:text-rose" onClick={async () => { await api.del(`/pedagogy/resources/${r.id}`); reload(); }}>{t('common.delete')}</button>}
        </div>
      </div>
      <p className="mt-1.5 max-w-[75ch] text-ink-soft" lang="fr">{r.body}</p>
    </article>
  );
  return (
    <div className="space-y-6">
      <PageHeader title={t('resources.title')} />
      <Panel title={t('resources.official')}>
        <p className="mb-4 text-sm text-ink-soft">{t('resources.officialNote')}</p>
        <div className="divide-y divide-line">{data.filter((r) => r.kind === 'official').map((r) => <Item key={r.id} r={r} />)}</div>
      </Panel>
      <Panel title={t('resources.pedagogical')}>
        <p className="mb-4 text-sm text-ink-soft">{t('resources.pedaNote')}</p>
        <div className="divide-y divide-line">{data.filter((r) => r.kind === 'pedagogical').map((r) => <Item key={r.id} r={r} />)}</div>
      </Panel>
      {me?.role === 'admin' && (
        <Panel title={t('staff.resources.add')}>
          <form className="grid gap-4" onSubmit={async (e) => { e.preventDefault(); await api.post('/pedagogy/resources', { title: form.title, url: form.url || null, body: form.body }); setForm({ title: '', url: '', body: '' }); reload(); }}>
            <Field label={t('scenario.title')} required>{(id) => <Input id={id} required minLength={2} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />}</Field>
            <Field label={t('staff.resources.url')}>{(id) => <Input id={id} type="url" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} />}</Field>
            <Field label={t('staff.resources.body')}>{(id) => <Textarea id={id} rows={4} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />}</Field>
            <div><Button type="submit">{t('common.create')}</Button></div>
          </form>
        </Panel>
      )}
    </div>
  );
}

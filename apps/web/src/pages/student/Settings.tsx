import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useI18n } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useAsync } from '../../lib/useAsync';
import { Button, Checkbox, Field, Input, Modal, Notice, PageHeader, Panel, Select, useErrorText } from '../../components/ui';
import type { Lang } from '../../lib/types';

export default function Settings() {
  const { t, setLang } = useI18n(); const err = useErrorText();
  const { me, refresh } = useAuth();
  const nav = useNavigate();
  const isStudent = me?.role === 'student';
  const consents = useAsync(() => (isStudent ? api.get<Record<string, boolean>>('/student/consents') : Promise.resolve({} as Record<string, boolean>)));
  const [name, setName] = useState(me?.user.display_name ?? '');
  const [locale, setLocale] = useState<Lang>(me?.user.locale ?? 'fr');
  const [msg, setMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [pw, setPw] = useState({ current: '', next: '' });
  const [delOpen, setDelOpen] = useState(false); const [delPw, setDelPw] = useState('');
  const [histOpen, setHistOpen] = useState(false);
  const ok = () => setMsg({ tone: 'success', text: t('common.saved') });
  const fail = (e: unknown) => setMsg({ tone: 'error', text: err(e) });

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title={t('settings.title')} />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <Panel title={t('settings.account')}>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={async (e) => { e.preventDefault(); try { await api.patch('/auth/me', { display_name: name, locale }); setLang(locale); await refresh(); ok(); } catch (x) { fail(x); } }}>
          <Field label={t('settings.displayName')}>{(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />}</Field>
          <Field label={t('lang.label')}>{(id) => <Select id={id} value={locale} onChange={(e) => setLocale(e.target.value as Lang)}><option value="fr">Français</option><option value="en">English</option><option value="ar">العربية</option></Select>}</Field>
          <div><Button type="submit">{t('common.save')}</Button></div>
        </form>
      </Panel>
      <Panel title={t('settings.password')}>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={async (e) => { e.preventDefault(); try { await api.post('/auth/me/password', pw); setPw({ current: '', next: '' }); ok(); } catch (x) { fail(x); } }}>
          <Field label={t('settings.currentPassword')}>{(id) => <Input id={id} type="password" autoComplete="current-password" required value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />}</Field>
          <Field label={t('settings.newPassword')} hint={t('auth.password.hint')}>{(id) => <Input id={id} type="password" autoComplete="new-password" minLength={10} required value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />}</Field>
          <div><Button type="submit">{t('settings.password')}</Button></div>
        </form>
      </Panel>
      <Panel title={t('settings.privacy')}>
        <div className="space-y-4">
          {isStudent && consents.data && (['microphone', 'documents'] as const).map((k) => (
            <Checkbox key={k} checked={Boolean(consents.data![k])} label={t(`settings.consent.${k}`)} onChange={async (v) => { await api.post('/student/consents', { kind: k, granted: v }); consents.reload(); }} />
          ))}
          <div className="flex flex-wrap gap-3 pt-2">
            <a href="/api/auth/me/export" className="inline-flex h-10 items-center rounded-[10px] border border-line bg-surface px-4 font-bold hover:border-[var(--brand)]">{t('settings.export')}</a>
            {isStudent && <Button variant="secondary" onClick={() => setHistOpen(true)}>{t('settings.deleteHistory')}</Button>}
            {!me?.isSuper && <Button variant="danger" onClick={() => setDelOpen(true)}>{t('settings.deleteAccount')}</Button>}
          </div>
        </div>
      </Panel>
      <Modal open={histOpen} onClose={() => setHistOpen(false)} title={t('settings.deleteHistory')}>
        <p>{t('settings.deleteHistory.confirm')}</p>
        <div className="mt-5 flex justify-end gap-2"><Button variant="ghost" onClick={() => setHistOpen(false)}>{t('common.cancel')}</Button><Button variant="danger" onClick={async () => { try { await api.del('/auth/me/history'); setHistOpen(false); ok(); } catch (x) { fail(x); } }}>{t('common.delete')}</Button></div>
      </Modal>
      <Modal open={delOpen} onClose={() => setDelOpen(false)} title={t('settings.deleteAccount')}>
        <p>{t('settings.deleteAccount.body')}</p>
        <div className="mt-4"><Field label={t('auth.password')}>{(id) => <Input id={id} type="password" value={delPw} onChange={(e) => setDelPw(e.target.value)} autoComplete="current-password" />}</Field></div>
        <div className="mt-5 flex justify-end gap-2"><Button variant="ghost" onClick={() => setDelOpen(false)}>{t('common.cancel')}</Button><Button variant="danger" disabled={!delPw} onClick={async () => { try { await api.del('/auth/me', { password: delPw }); await refresh(); nav('/'); } catch (x) { fail(x); setDelOpen(false); } }}>{t('settings.deleteAccount')}</Button></div>
      </Modal>
    </div>
  );
}

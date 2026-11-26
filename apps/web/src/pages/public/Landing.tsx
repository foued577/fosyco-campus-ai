import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useI18n } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { PublicHeader, Footer } from '../../components/Chrome';
import { Button, Field, Input, Select, Textarea, Notice, ScoreBar, useErrorText } from '../../components/ui';

/** Hero : un extrait d'entretien qui se joue une fois, annoté par l'évaluateur. Données fictives. */
function DemoInterview() {
  const { t } = useI18n();
  const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [step, setStep] = useState(reduce ? 6 : 0);
  useEffect(() => {
    if (reduce) return;
    const delays = [500, 1500, 1300, 1700, 1500, 1300];
    let i = 0; let id: ReturnType<typeof setTimeout>;
    const next = () => { i++; setStep(i); if (i < 6) id = setTimeout(next, delays[i]); };
    id = setTimeout(next, delays[0]);
    return () => clearTimeout(id);
  }, [reduce]);
  const Line = ({ who, text, show, mine }: { who: string; text: string; show: boolean; mine?: boolean }) => !show ? null : (
    <div className={`animate-rise ${mine ? 'ms-8' : 'me-8'}`}>
      <div className="mb-1 text-[0.8rem] font-bold text-ink-soft">{who}</div>
      <p className={`rounded-[14px] px-4 py-3 text-[0.98rem] leading-relaxed ${mine ? 'rounded-se-sm bg-[var(--brand)] text-white' : 'rounded-ss-sm border border-line bg-surface'}`} lang="fr">{text}</p>
    </div>
  );
  const Note = ({ text, tone, show }: { text: string; tone: 'saffron' | 'mint'; show: boolean }) => !show ? null : (
    <div className={`animate-rise flex items-center gap-2 text-[0.85rem] font-bold ${tone === 'saffron' ? 'text-[#8a5a00] dark:text-saffron' : 'text-mint'}`}>
      <span className={`inline-block h-[3px] w-6 rounded ${tone === 'saffron' ? 'bg-saffron' : 'bg-mint'}`} />{text}
    </div>
  );
  return (
    <figure className="relative rounded-[22px] border border-line bg-paper p-5 shadow-[0_30px_60px_-30px_rgba(20,33,61,.35)] sm:p-6" aria-label={t('landing.demo.label')}>
      <figcaption className="mb-4 flex items-center justify-between text-sm">
        <span className="flex items-center gap-2 font-bold"><span className="grid size-8 place-items-center rounded-full bg-ink font-display text-paper">C</span>Claire Morel</span>
        <span className="rounded-full border border-dashed border-ink-soft/50 px-2.5 py-0.5 text-[0.75rem] text-ink-soft">{t('landing.demo.label')}</span>
      </figcaption>
      <div className="space-y-3" aria-live="polite">
        <Line who="Claire Morel" text={t('landing.demo.q1')} show={step >= 1} />
        <Line who="Awa" text={t('landing.demo.a1')} show={step >= 2} mine />
        <Note text={t('landing.demo.note1')} tone="saffron" show={step >= 3} />
        <Line who="Claire Morel" text={t('landing.demo.q2')} show={step >= 4} />
        <Line who="Awa" text={t('landing.demo.a2')} show={step >= 5} mine />
        <Note text={t('landing.demo.note2')} tone="mint" show={step >= 6} />
        {step < 6 && <div className="h-6 text-ink-soft"><span className="caret" /></div>}
      </div>
    </figure>
  );
}

function ContactForm() {
  const { t } = useI18n();
  const err = useErrorText();
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState('');
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setError(''); setState('sending');
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    try {
      await api.post('/public/sales-requests', { ...f, students_estimate: f.students_estimate ? Number(f.students_estimate) : null, website: f.website || undefined });
      setState('sent');
    } catch (x) { setError(err(x)); setState('idle'); }
  };
  if (state === 'sent') return <Notice tone="success">{t('landing.contact.sent')}</Notice>;
  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <div className="sm:col-span-2"><Field label={t('landing.contact.kind')} required>{(id) => <Select id={id} name="kind" defaultValue="demo"><option value="demo">{t('landing.contact.kind.demo')}</option><option value="account">{t('landing.contact.kind.account')}</option><option value="other">{t('landing.contact.kind.other')}</option></Select>}</Field></div>
      <Field label={t('landing.contact.org')} required>{(id) => <Input id={id} name="organization" required minLength={2} maxLength={160} />}</Field>
      <Field label={t('landing.contact.name')} required>{(id) => <Input id={id} name="contact_name" required minLength={2} maxLength={120} autoComplete="name" />}</Field>
      <Field label={t('common.email')} required>{(id) => <Input id={id} name="email" type="email" required autoComplete="email" />}</Field>
      <Field label={t('landing.contact.phone')}>{(id) => <Input id={id} name="phone" type="tel" autoComplete="tel" maxLength={40} />}</Field>
      <Field label={t('landing.contact.country')}>{(id) => <Input id={id} name="country" maxLength={80} />}</Field>
      <Field label={t('landing.contact.students')}>{(id) => <Input id={id} name="students_estimate" type="number" min={0} />}</Field>
      <div className="sm:col-span-2"><Field label={t('landing.contact.message')}>{(id) => <Textarea id={id} name="message" rows={4} maxLength={3000} />}</Field></div>
      {/* Pot de miel anti-robots, invisible pour les humains */}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />
      {error && <div className="sm:col-span-2"><Notice tone="error">{error}</Notice></div>}
      <div className="sm:col-span-2"><Button type="submit" size="lg" loading={state === 'sending'}>{t('landing.contact.send')}</Button></div>
    </form>
  );
}

export default function Landing() {
  const { t } = useI18n();
  const plans = useAsync(() => api.get<{ code: string; name: string; description: string; limits: Record<string, number | null>; features: Record<string, boolean> }[]>('/public/plans'));
  const features = [['landing.f.engine', 'M4 5h16v11H8l-4 4z'], ['landing.f.scenarios', 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5'], ['landing.f.analyzer', 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15.5 8.5l-2 5-5 2 2-5z'], ['landing.f.progress', 'M4 20V10M10 20V4M16 20v-7M22 20H2']];
  const demoCriteria = [['crit.background_coherence', 82], ['crit.motivation', 74], ['crit.study_project', 58]] as const;

  return (
    <div>
      <PublicHeader />
      <main>
        {/* 1. Hero */}
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-20 pt-14 lg:grid-cols-[1.05fr_1fr] lg:pt-20">
          <div>
            <h1 className="max-w-[18ch] text-[clamp(2.2rem,5vw,3.6rem)] font-extrabold">{t('landing.hero.title')}</h1>
            <p className="mt-6 max-w-[56ch] text-[1.12rem] text-ink-soft">{t('landing.hero.lead')}</p>
            <div className="mt-8 grid max-w-xl gap-3 sm:grid-cols-2">
              <Link to="#students" className="group rounded-[14px] border border-line bg-surface p-4 hover:border-[var(--brand)]">
                <span className="block font-display text-lg font-bold">{t('landing.students')}</span>
                <span className="text-sm text-ink-soft">{t('landing.forStudents.1')}</span>
              </Link>
              <a href="#contact" className="group rounded-[14px] bg-ink p-4 text-paper hover:brightness-125">
                <span className="block font-display text-lg font-bold">{t('landing.institutions')}</span>
                <span className="text-sm opacity-80">{t('landing.hero.cta.institution')}</span>
              </a>
            </div>
            <p className="mt-6 font-display text-lg font-bold text-[var(--brand)]">{t('brand.tagline')}</p>
          </div>
          <DemoInterview />
        </section>

        {/* 2. Concept */}
        <section className="border-y border-line bg-surface">
          <div className="mx-auto grid max-w-6xl gap-8 px-5 py-16 md:grid-cols-[1fr_1.4fr]">
            <h2 className="text-[clamp(1.6rem,3vw,2.3rem)] font-extrabold">{t('landing.concept.title')}</h2>
            <p className="max-w-[62ch] text-[1.08rem] leading-relaxed text-ink-soft">{t('landing.concept.body')}</p>
          </div>
        </section>

        {/* 3–4. Fonctionnalités */}
        <section className="mx-auto max-w-6xl px-5 py-20">
          <h2 className="mb-10 text-[clamp(1.5rem,2.6vw,2rem)] font-extrabold">{t('landing.features.title')}</h2>
          <dl className="grid gap-x-12 gap-y-10 md:grid-cols-2">
            {features.map(([k, d]) => (
              <div key={k} className="flex gap-4">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--brand)]/10 text-[var(--brand)]"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg></span>
                <div><dt className="font-display text-lg font-bold">{t(k)}</dt><dd className="mt-1 max-w-[46ch] text-ink-soft">{t(`${k}.d`)}</dd></div>
              </div>
            ))}
          </dl>
        </section>

        {/* 5–6. Vocal & Avatar */}
        <section className="mx-auto grid max-w-6xl gap-6 px-5 pb-20 md:grid-cols-2">
          <article className="rounded-[22px] bg-ink p-8 text-paper">
            <svg viewBox="0 0 220 48" className="mb-6 h-12 w-full max-w-[220px]" aria-hidden="true">
              {Array.from({ length: 36 }).map((_, i) => { const h = 6 + Math.abs(Math.sin(i * 0.7) * 18 + Math.cos(i * 1.9) * 12); return <rect key={i} x={i * 6} y={24 - h / 2} width="3" height={h} rx="1.5" fill={i % 7 === 3 ? 'var(--brand-accent)' : 'currentColor'} opacity={i % 7 === 3 ? 1 : 0.7} />; })}
            </svg>
            <h2 className="text-2xl font-extrabold">{t('landing.voice.title')}</h2>
            <p className="mt-3 max-w-[50ch] opacity-85">{t('landing.voice.body')}</p>
          </article>
          <article className="rounded-[22px] border border-line bg-surface p-8">
            <svg viewBox="0 0 120 64" className="mb-6 h-12" aria-hidden="true">
              <ellipse cx="60" cy="30" rx="22" ry="26" fill="var(--color-line)" />
              <ellipse cx="51" cy="27" rx="3" ry="3.6" fill="var(--color-ink)" /><ellipse cx="69" cy="27" rx="3" ry="3.6" fill="var(--color-ink)" />
              <path d="M51 41q9 6 18 0" stroke="var(--color-ink)" strokeWidth="2.5" fill="none" strokeLinecap="round" />
              <path d="M20 62q40-22 80 0" fill="var(--brand)" />
            </svg>
            <h2 className="text-2xl font-extrabold">{t('landing.avatar.title')}</h2>
            <p className="mt-3 max-w-[50ch] text-ink-soft">{t('landing.avatar.body')}</p>
          </article>
        </section>

        {/* 7. Évaluation */}
        <section className="border-y border-line bg-surface">
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 py-20 lg:grid-cols-2">
            <div>
              <h2 className="text-[clamp(1.5rem,2.6vw,2rem)] font-extrabold">{t('landing.eval.title')}</h2>
              <p className="mt-4 max-w-[56ch] text-[1.05rem] text-ink-soft">{t('landing.eval.body')}</p>
              <p className="mt-5 max-w-[56ch] border-s-[3px] border-saffron ps-4 text-sm text-ink-soft">{t('landing.eval.disclaimer')}</p>
            </div>
            <div className="rounded-[18px] border border-line bg-paper p-6" aria-label={t('landing.demo.label')}>
              <div className="mb-4 flex items-center justify-between"><span className="font-display font-bold">{t('report.criteria')}</span><span className="rounded-full border border-dashed border-ink-soft/50 px-2.5 py-0.5 text-[0.75rem] text-ink-soft">{t('landing.demo.label')}</span></div>
              <ul className="space-y-4">
                {demoCriteria.map(([k, v]) => <li key={k}><div className="mb-1.5 flex justify-between text-sm"><span className="font-bold">{t(k)}</span><span className="tabular-nums">{v}</span></div><ScoreBar value={v} /></li>)}
              </ul>
              <blockquote className="mt-5 rounded-lg bg-surface p-4 text-[0.95rem]" lang="fr">
                <div className="mb-1 text-sm font-bold text-ink-soft">{t('report.evidence')}</div>
                <span className="mark">« En stage, j'ai automatisé le suivi des stocks avec un tableur »</span>
              </blockquote>
            </div>
          </div>
        </section>

        {/* 8–9. Étudiants / Établissements */}
        <section className="mx-auto grid max-w-6xl gap-12 px-5 py-20 md:grid-cols-2">
          <div id="students" className="scroll-mt-24">
            <h2 className="text-2xl font-extrabold">{t('landing.forStudents.title')}</h2>
            <ul className="mt-5 space-y-3">{[1, 2, 3, 4].map((i) => <li key={i} className="flex gap-3"><span className="mt-2 size-2 shrink-0 rounded-full bg-[var(--brand)]" />{t(`landing.forStudents.${i}`)}</li>)}</ul>
            <div className="mt-6 flex flex-wrap gap-3"><Link to="/login" className="inline-flex h-11 items-center rounded-[10px] bg-[var(--brand)] px-5 font-bold text-white">{t('nav.login')}</Link></div>
            <p className="mt-3 text-sm text-ink-soft">{t('landing.faq.a5')}</p>
          </div>
          <div>
            <h2 className="text-2xl font-extrabold">{t('landing.forInst.title')}</h2>
            <ul className="mt-5 space-y-3">{[1, 2, 3, 4].map((i) => <li key={i} className="flex gap-3"><span className="mt-2 size-2 shrink-0 rounded-full bg-saffron" />{t(`landing.forInst.${i}`)}</li>)}</ul>
            <h3 className="mt-10 font-display text-lg font-bold">{t('landing.journey.title')}</h3>
            <ol className="mt-4 space-y-3">{[1, 2, 3, 4].map((i) => <li key={i} className="flex gap-3"><span className="grid size-7 shrink-0 place-items-center rounded-full border border-line font-display text-sm font-bold">{i}</span><span className="pt-0.5">{t(`landing.journey.${i}`)}</span></li>)}</ol>
          </div>
        </section>

        {/* Offres (lues depuis l'API) */}
        {plans.data && plans.data.length > 0 && (
          <section className="mx-auto max-w-6xl px-5 pb-20">
            <h2 className="text-2xl font-extrabold">{t('landing.plans.title')}</h2>
            <p className="mt-2 text-ink-soft">{t('landing.plans.body')}</p>
            <div className="mt-8 grid gap-px overflow-hidden rounded-[18px] border border-line bg-line md:grid-cols-3">
              {plans.data.map((p) => (
                <div key={p.code} className="bg-surface p-6">
                  <h3 className="font-display text-xl font-extrabold">{p.name}</h3>
                  <p className="mt-2 min-h-12 text-sm text-ink-soft">{p.description}</p>
                  <ul className="mt-4 space-y-1.5 text-sm">
                    <li>{t('staff.quota.students')} : <b>{p.limits.max_students ?? t('common.unlimited')}</b></li>
                    <li>{t('staff.quota.staff')} : <b>{p.limits.max_staff ?? t('common.unlimited')}</b></li>
                    {Object.entries(p.features).map(([k, v]) => <li key={k} className={v ? '' : 'text-ink-soft line-through'}>{t(`feature.${k}`)}</li>)}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 10. FoSyCo */}
        <section className="bg-ink text-paper">
          <div className="mx-auto grid max-w-6xl gap-8 px-5 py-16 md:grid-cols-[auto_1fr] md:items-center">
            <div className="font-display text-[clamp(2.5rem,6vw,4.5rem)] font-extrabold leading-none tracking-tight">FoSyCo</div>
            <div><p className="max-w-[60ch] text-[1.05rem] opacity-90">{t('landing.about.body')}</p><p className="mt-3 font-display font-bold text-saffron">{t('brand.signature')}</p></div>
          </div>
        </section>

        {/* 11. FAQ */}
        <section className="mx-auto max-w-3xl px-5 py-20">
          <h2 className="text-2xl font-extrabold">{t('landing.faq.title')}</h2>
          <div className="mt-6 divide-y divide-line border-y border-line">
            {[1, 2, 3, 4, 5].map((i) => (
              <details key={i} className="group py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-bold">{t(`landing.faq.q${i}`)}<span className="text-xl text-ink-soft transition group-open:rotate-45">+</span></summary>
                <p className="mt-3 max-w-[65ch] text-ink-soft">{t(`landing.faq.a${i}`)}</p>
              </details>
            ))}
          </div>
        </section>

        {/* 12. Contact commercial */}
        <section id="contact" className="scroll-mt-20 border-t border-line bg-surface">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 lg:grid-cols-[1fr_1.5fr]">
            <div><h2 className="text-[clamp(1.5rem,2.6vw,2rem)] font-extrabold">{t('landing.contact.title')}</h2><p className="mt-3 max-w-[40ch] text-ink-soft">{t('landing.contact.body')}</p></div>
            <ContactForm />
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}

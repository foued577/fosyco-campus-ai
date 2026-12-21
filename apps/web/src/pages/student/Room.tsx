import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useI18n } from '../../lib/i18n';
import { api, ApiError, streamTurn } from '../../lib/api';
import { Recorder, Speaker } from '../../lib/speech';
import { HandsFreeMic } from '../../lib/handsfree';
import { Button, ErrorNotice, Loading, Modal, Notice, Spinner, Textarea, cx, useErrorText } from '../../components/ui';
import { pick, type L10n, type Message, type Mode } from '../../lib/types';
import type { AvatarState } from '../../components/Avatar3D';

const Avatar3D = lazy(() => import('../../components/Avatar3D').then((m) => ({ default: m.Avatar3D })));

interface SimData {
  simulation: { id: string; status: string; mode: Mode; level: string; title: L10n; max_questions: number; started_at: string; interviewer: { id: string; name: string; gender: 'female' | 'male' } };
  messages: Message[];
}
type Phase = 'loading' | 'ready' | 'ai' | 'student' | 'recording' | 'transcribing' | 'ended';
type Metrics = { think_ms?: number; speak_ms?: number };
/** Durée visée selon le niveau (minutes), identique au serveur */
const TIME_BUDGET: Record<string, number> = { beginner: 15, intermediate: 18, advanced: 20, expert: 20 };
const HF_KEY = 'fosyco.handsfree';
const fmt = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** Niveau du micro en direct (barre animée hors de React pour rester fluide) */
function MicMeter({ level }: { level: () => number }) {
  const bar = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0; let v = 0;
    const tick = () => { v += (level() - v) * 0.35; if (bar.current) bar.current.style.transform = `scaleX(${Math.max(0.04, v)})`; raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [level]);
  return <span className="block h-1.5 w-24 overflow-hidden rounded-full bg-line"><span ref={bar} className="block h-full origin-left rounded-full bg-[var(--brand)]" /></span>;
}

export default function Room() {
  const { id } = useParams();
  const { t, lang } = useI18n(); const err = useErrorText();
  const nav = useNavigate();
  const [data, setData] = useState<SimData | null>(null);
  const [loadErr, setLoadErr] = useState<ApiError | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [streaming, setStreaming] = useState('');
  const [phase, setPhase] = useState<Phase>('loading');
  const [draft, setDraft] = useState('');
  const [draftFromVoice, setDraftFromVoice] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState('');
  const [voicePrep, setVoicePrep] = useState<number | null>(null);
  const [speaking, setSpeaking] = useState(false);
  /** Voix occupée (phrase en préparation ou en lecture) */
  const [voiceActive, setVoiceActive] = useState(false);
  /** Texte de la réplique déjà prononcé : en mode oral, le texte s'affiche au rythme de la voix */
  const [revealed, setRevealed] = useState(0);
  /** Réplique terminée côté serveur mais encore en cours de lecture */
  const [live, setLive] = useState<{ id: number; text: string } | null>(null);
  const [muted, setMuted] = useState(false);
  const [needsStart, setNeedsStart] = useState(false);
  const [micConsent, setMicConsent] = useState<boolean | null>(null);
  const [askConsent, setAskConsent] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [handsFree, setHandsFree] = useState(() => { try { return localStorage.getItem(HF_KEY) === '1'; } catch { return false; } });
  const [micOn, setMicOn] = useState(false);
  /** Saisie au clavier en cours (mobile) : l'avatar se fait plus petit pour laisser la place au clavier */
  const [typing, setTyping] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  /** Début de la réponse en cours (affichage du chronomètre) */
  const [answerStart, setAnswerStart] = useState<number | null>(null);
  const mic = useRef<HandsFreeMic | null>(null);
  /** Moment où c'est à l'étudiant de répondre (fin de la voix de l'interlocuteur) : base du temps de réflexion */
  const turnReadyAt = useRef<number | null>(null);
  const recStart = useRef(0);
  const voiceMetrics = useRef<Metrics | null>(null);
  const phaseRef = useRef<Phase>('loading');
  const speaker = useRef<Speaker | null>(null);
  const recorder = useRef<Recorder | null>(null);
  const abort = useRef<AbortController | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  const mode = data?.simulation.mode ?? 'text';
  const oral = mode !== 'text';
  const name = data?.simulation.interviewer.name ?? '';

  /**
   * Recale l'écran sur l'état enregistré par le serveur (après une coupure réseau ou un refus 409) :
   * le serveur conserve ce que l'interlocuteur a déjà dit, l'écran doit le refléter.
   * Renvoie qui doit parler ensuite.
   */
  const resync = useCallback(async (): Promise<'ai' | 'student' | 'ended'> => {
    const d = await api.get<SimData>(`/simulations/${id}`);
    setMessages(d.messages);
    if (d.simulation.status !== 'in_progress') { setPhase('ended'); return 'ended'; }
    const last = d.messages[d.messages.length - 1];
    if (!last || last.role === 'student') return 'ai';
    setPhase('student');
    return 'student';
  }, [id]);

  const runTurn = useCallback(async (body: { content?: string; input_mode?: 'text' | 'voice'; end?: boolean; metrics?: Metrics }) => {
    setError(null); setPhase('ai'); setStreaming(''); setLive(null); setRevealed(0);
    speaker.current?.beginReply();
    const ctrl = new AbortController(); abort.current = ctrl;
    let said = '';
    try {
      const r = await streamTurn(id!, body, (tok) => { said += tok; setStreaming((s) => s + tok); speaker.current?.feed(tok); }, ctrl.signal);
      speaker.current?.flush();
      if (r.reply) {
        const msgId = Date.now();
        setMessages((m) => [...m, { id: msgId, role: 'interviewer', content: r.reply, created_at: new Date().toISOString() }]);
        // La voix n'a pas fini : la bulle continue de se remplir au rythme de la parole
        if (speaker.current?.active) setLive({ id: msgId, text: said || r.reply });
      }
      setStreaming('');
      setPhase(r.ended ? 'ended' : 'student');
    } catch (e) {
      setStreaming('');
      const apiErr = e instanceof ApiError ? e : new ApiError(0, 'stream_interrupted');
      if (!(e instanceof ApiError)) console.warn('[FoSyCo] flux de l\'entretien interrompu', e);
      // Coupure en cours de réponse ou état désynchronisé : on reprend là où le serveur en est.
      if (apiErr.status === 0 || apiErr.status === 409) {
        try {
          const next = await resync();
          if (next === 'ended') return;
          if (next === 'student') { setNotice(t('room.resynced')); return; }
        } catch { /* on affiche l'erreur d'origine */ }
      }
      setError(apiErr);
      setPhase('ready');
    } finally { abort.current = null; }
  }, [id, resync, t]);

  /** « Reprendre » : vérifie d'abord l'état réel, puis ne redemande une réplique que si c'est à l'IA de parler. */
  const resume = async () => {
    setError(null);
    try {
      const next = await resync();
      if (next === 'ai') await runTurn({});
    } catch (e) { setError(e instanceof ApiError ? e : new ApiError(0, 'network_error')); setPhase('ready'); }
  };

  // Chargement
  useEffect(() => {
    let live = true;
    Promise.all([
      api.get<SimData>(`/simulations/${id}`),
      api.get<{ tts?: boolean }>('/voice/status').catch(() => ({ tts: false })),
    ]).then(([d, voiceStatus]) => {
      if (!live) return;
      if (d.simulation.status !== 'in_progress') { nav(`/app/report/${id}`, { replace: true }); return; }
      setData(d); setMessages(d.messages);
      // Voix serveur si elle est hébergée ; sinon Piper dans le navigateur (sans message d'erreur :
      // c'est le fonctionnement prévu), avec la voix du système en attendant le téléchargement.
      const sp = new Speaker(d.simulation.interviewer.gender, { server: Boolean(voiceStatus.tts) });
      sp.onSpeakingChange = setSpeaking;
      sp.onActiveChange = (a) => { setVoiceActive(a); if (!a) setLive(null); };
      sp.onReveal = setRevealed;
      sp.onFallback = () => setNotice(t('error.tts_unavailable'));
      sp.onLocalProgress = (r) => live && setVoicePrep(r);
      sp.muted = d.simulation.mode === 'text';
      if (d.simulation.mode !== 'text') sp.prepareNaturalVoice();
      speaker.current = sp;
      const last = d.messages[d.messages.length - 1];
      const needAi = !last || last.role === 'student';
      if (d.simulation.mode !== 'text') { setNeedsStart(true); setPhase('ready'); }
      else if (needAi) { setPhase('ready'); if (!last) runTurn({}); }
      else setPhase('student');
    }).catch((e) => live && setLoadErr(e));
    if (Recorder.supported()) api.get<Record<string, boolean>>('/student/consents').then((c) => live && setMicConsent(Boolean(c.microphone))).catch(() => {});
    return () => { live = false; speaker.current?.stop(); recorder.current?.cancel(); abort.current?.abort(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages.length, streaming, phase, revealed]);
  // Mode texte : aucune voix ; bouton « couper le son » : la voix s'arrête et le texte s'affiche en entier
  useEffect(() => { if (speaker.current) speaker.current.muted = muted || mode === 'text'; if (muted) speaker.current?.stop(); }, [muted, mode]);

  const begin = () => {
    speaker.current?.unlock(); setNeedsStart(false);
    const last = messages[messages.length - 1];
    if (!last || last.role === 'student') runTurn({});
    else {
      setPhase('student'); setRevealed(0); speaker.current?.beginReply();
      speaker.current?.feed(last.content); speaker.current?.flush();
      if (speaker.current?.active) setLive({ id: last.id, text: last.content });
    }
  };

  const send = async (content: string, inputMode: 'text' | 'voice', metrics?: Metrics) => {
    const c = content.trim(); if (!c) return;
    speaker.current?.stop(); mic.current?.pause();
    setMessages((m) => [...m, { id: Date.now(), role: 'student', content: c, input_mode: inputMode, created_at: new Date().toISOString() }]);
    setDraft(''); setDraftFromVoice(false); voiceMetrics.current = null; turnReadyAt.current = null; setAnswerStart(null);
    await runTurn({ content: c, input_mode: inputMode, metrics: inputMode === 'voice' ? metrics : undefined });
  };
  const sendDraft = () => send(draft, draftFromVoice ? 'voice' : 'text', voiceMetrics.current ?? undefined);
  const thinkMs = () => (turnReadyAt.current ? Math.round(Math.max(0, performance.now() - turnReadyAt.current)) : undefined);

  const interrupt = () => { speaker.current?.stop(); abort.current?.abort(); };

  const startRecording = async () => {
    if (!micConsent) { setAskConsent(true); return; }
    speaker.current?.stop(); setError(null);
    try {
      const think = thinkMs();
      const r = new Recorder(); await r.start(); recorder.current = r; setPhase('recording');
      recStart.current = performance.now(); voiceMetrics.current = { think_ms: voiceMetrics.current?.think_ms ?? think };
    }
    catch { setNotice(t('room.mic.denied')); }
  };
  const stopRecording = async () => {
    const r = recorder.current; if (!r) return;
    setPhase('transcribing');
    const spoke = Math.round(performance.now() - recStart.current);
    voiceMetrics.current = { ...voiceMetrics.current, speak_ms: (voiceMetrics.current?.speak_ms ?? 0) + spoke };
    const blob = await r.stop(); recorder.current = null;
    const ext = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm';
    const fd = new FormData(); fd.append('audio', blob, `answer.${ext}`);
    try {
      const { text } = await api.upload<{ text: string }>('/voice/stt', fd);
      setDraft((d) => (d ? `${d} ${text}` : text)); setDraftFromVoice(true);
    } catch (e) { setNotice(err(e)); }
    setPhase('student');
  };
  const grantMic = async () => {
    await api.post('/student/consents', { kind: 'microphone', granted: true });
    setMicConsent(true); setAskConsent(false);
    // Consentement demandé en activant « mains libres » : on l'active dans la foulée
    if (wantHandsFree.current) { wantHandsFree.current = false; setHandsFree(true); try { localStorage.setItem(HF_KEY, '1'); } catch { /* non mémorisé */ } }
  };
  const wantHandsFree = useRef(false);

  // --- Mains libres --------------------------------------------------------------------------
  useEffect(() => { phaseRef.current = phase; }, [phase]);
  const toggleHandsFree = () => {
    if (!handsFree && !micConsent) { wantHandsFree.current = true; setAskConsent(true); return; }
    const v = !handsFree; setHandsFree(v);
    try { localStorage.setItem(HF_KEY, v ? '1' : '0'); } catch { /* préférence non mémorisée */ }
  };
  // Le temps de réflexion commence quand l'interlocuteur a fini de parler
  useEffect(() => {
    if (phase === 'student' && !voiceActive && turnReadyAt.current === null) { turnReadyAt.current = performance.now(); setAnswerStart(Date.now()); }
  }, [phase, voiceActive]);
  // Ouverture du micro (une fois, il reste ouvert pendant l'entretien) et fermeture
  const hfWanted = handsFree && oral && micConsent === true && !needsStart && phase !== 'ended' && HandsFreeMic.supported();
  useEffect(() => {
    if (!hfWanted) return;
    const m = new HandsFreeMic();
    m.isPlayback = () => Boolean(speaker.current?.active) && phaseRef.current === 'student';
    m.onStart = (barge) => {
      if (barge) { speaker.current?.stop(); turnReadyAt.current = performance.now(); setAnswerStart(Date.now()); }
      voiceMetrics.current = { think_ms: barge ? 0 : thinkMs() };
      setPhase('recording');
    };
    m.onUtterance = async (wav, speechMs) => {
      setPhase('transcribing');
      const fd = new FormData(); fd.append('audio', wav, 'answer.wav');
      try {
        const { text } = await api.upload<{ text: string }>('/voice/stt', fd);
        if (text.trim()) { await send(text, 'voice', { ...voiceMetrics.current, speak_ms: speechMs }); return; }
        setNotice(t('room.hf.nothing'));
      } catch (e) { setNotice(err(e)); }
      setPhase('student');
    };
    let live = true;
    m.start().then(() => { if (live) { mic.current = m; setMicOn(true); } else m.stop(); })
      .catch(() => { if (!live) return; setNotice(t('room.hf.failed')); setHandsFree(false); });
    return () => { live = false; m.stop(); if (mic.current === m) mic.current = null; setMicOn(false); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hfWanted]);
  // Écoute armée quand c'est à l'étudiant et que l'interlocuteur s'est tu
  useEffect(() => {
    const m = mic.current; if (!m || !micOn) return;
    if (phase === 'student' && !voiceActive) m.listen();
    else if (phase !== 'recording') m.pause();
  }, [phase, voiceActive, micOn]);
  // Chronomètres (réponse en cours, durée totale)
  useEffect(() => { const iv = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(iv); }, []);
  const micLevel = useCallback(() => mic.current?.level() ?? 0, []);

  const finish = async () => {
    setConfirmEnd(false); interrupt();
    try { await runTurn({ end: true }); }
    catch { /* géré dans runTurn */ }
  };
  const forceFinish = async () => { try { await api.post(`/simulations/${id}/finish`); setPhase('ended'); } catch (e) { setNotice(err(e)); } };

  if (loadErr) return <ErrorNotice error={loadErr} />;
  if (!data) return <Loading />;

  const answered = messages.filter((m) => m.role === 'student').length;
  const budget = TIME_BUDGET[data.simulation.level] ?? 18;
  const elapsedMin = Math.max(0, Math.floor((now - new Date(data.simulation.started_at).getTime()) / 60000));
  const answerMs = (phase === 'student' || phase === 'recording') && !voiceActive && answerStart !== null ? Math.max(0, now - answerStart) : null;
  const hfActive = handsFree && micOn;
  const hfStatus = phase === 'recording' ? t('room.hf.speaking') : phase === 'transcribing' ? t('room.mic.transcribing')
    : phase === 'ai' ? t('room.thinking', { name }) : voiceActive ? t('room.hf.wait') : t('room.hf.listening');
  const micIcon = <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>;
  // Tant que la voix prépare sa phrase, l'avatar « réfléchit » (il n'écoute pas encore)
  const avatarState: AvatarState = speaking ? 'speaking' : phase === 'ai' || voiceActive ? 'thinking' : phase === 'recording' || phase === 'student' ? 'listening' : 'idle';
  const lastIsStudent = messages[messages.length - 1]?.role === 'student';
  const showAvatar = mode === 'avatar' && !avatarFailed;
  // Mode oral avec le son : le texte suit la voix (sous-titres), il ne la devance plus
  const followVoice = oral && !muted;
  const thinkingLine = <span className="flex items-center gap-2 text-ink-soft"><Spinner small />{t('room.thinking', { name })}</span>;

  const transcript = (
    <div className="space-y-4" aria-live="polite">
      {messages.map((m) => (
        <div key={m.id} className={cx('animate-rise', m.role === 'student' ? 'ms-10' : 'me-10')}>
          <div className="mb-1 text-xs font-bold text-ink-soft">{m.role === 'student' ? t('room.you') : name}</div>
          <p lang="fr" className={cx('whitespace-pre-wrap rounded-[14px] px-4 py-3 leading-relaxed', m.role === 'student' ? 'rounded-se-sm bg-[var(--brand)] text-white' : 'rounded-ss-sm border border-line bg-surface')}>
            {live?.id === m.id ? (live.text.slice(0, revealed).trim() ? <span className="caret">{live.text.slice(0, revealed).trim()}</span> : thinkingLine) : m.content}
          </p>
        </div>
      ))}
      {phase === 'ai' && (
        <div className="me-10">
          <div className="mb-1 text-xs font-bold text-ink-soft">{name}</div>
          <p lang="fr" className="rounded-[14px] rounded-ss-sm border border-line bg-surface px-4 py-3 leading-relaxed">{(() => { const shown = (followVoice ? streaming.slice(0, revealed) : streaming).trim(); return shown ? <span className="caret">{shown}</span> : thinkingLine; })()}</p>
        </div>
      )}
      <div ref={bottom} />
    </div>
  );

  return (
    <div className="flex min-h-[calc(100dvh-8rem)] flex-col">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold">{pick(data.simulation.title, lang)}</h1>
          <p className="text-sm text-ink-soft">{name} · {t(`mode.${mode}`)} · {t(`level.${data.simulation.level}`)} · {t('room.question', { n: Math.min(answered + 1, data.simulation.max_questions) })} / {data.simulation.max_questions}
            {phase !== 'ended' && <> · <span className="tabular-nums">{t('room.timer.total', { m: elapsedMin, b: budget })}</span></>}</p>
        </div>
        <div className="flex gap-2">
          {oral && <Button size="sm" variant="secondary" onClick={() => setMuted((m) => !m)}>{muted ? t('room.unmute') : t('room.mute')}</Button>}
          {phase !== 'ended' && <Button size="sm" variant="secondary" onClick={() => setConfirmEnd(true)} disabled={answered === 0 && phase === 'ai'}>{t('room.end')}</Button>}
        </div>
      </header>

      <div className={cx('grid flex-1 gap-6', showAvatar && 'lg:grid-cols-[minmax(320px,1fr)_1.1fr]')}>
        {showAvatar && (
          <div className={cx('sticky top-14 z-10 overflow-hidden rounded-[22px] bg-gradient-to-b from-[#24325f] to-[#14213d] transition-[height] duration-300 sm:static lg:sticky lg:top-6 lg:h-[calc(100dvh-12rem)]',
            typing ? 'h-[20svh] min-h-[140px] sm:h-[42vh] sm:min-h-[280px]' : 'h-[34svh] min-h-[220px] sm:h-[42vh] sm:min-h-[280px]')}>
            <Suspense fallback={<div className="grid h-full place-items-center text-paper"><Spinner />{t('room.avatar.loading')}</div>}>
              <Avatar3D persona={{ id: data.simulation.interviewer.id, gender: data.simulation.interviewer.gender }} state={avatarState} level={() => speaker.current?.level() ?? 0} viseme={() => speaker.current?.viseme() ?? -2} question={() => speaker.current?.question ?? false} onError={() => { setAvatarFailed(true); setNotice(t('room.avatar.failed')); }} />
            </Suspense>
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent p-4 text-paper"><span className="font-bold">{name}</span></div>
          </div>
        )}
        <div className="flex min-w-0 flex-col">
          <div className="flex-1">{transcript}</div>

          <div className="sticky bottom-0 mt-6 space-y-3 bg-paper pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-3">
            {voicePrep !== null && <p className="text-sm text-ink-soft" role="status">{t('room.voice.preparing', { pct: Math.round(voicePrep * 100) })}</p>}
            {notice && <Notice tone="warn" action={<button className="text-sm font-bold" onClick={() => setNotice('')}>{t('common.close')}</button>}>{notice}</Notice>}
            {error && (
              <Notice tone="error" action={<div className="flex gap-2"><Button size="sm" variant="secondary" onClick={resume}>{t('room.resume')}</Button>{answered >= 2 && <Button size="sm" variant="ghost" onClick={forceFinish}>{t('room.end')}</Button>}</div>}>
                {err(error)}
              </Notice>
            )}

            {phase === 'ended' ? (
              <div className="rounded-[14px] border border-mint/40 bg-mint-soft p-5">
                <p className="font-bold">{t('room.ended')}</p>
                <Link to={`/app/report/${id}`} className="mt-3 inline-flex h-10 items-center rounded-md bg-[var(--brand)] px-4 font-bold text-white">{t('room.seeReport')}</Link>
              </div>
            ) : needsStart ? (
              <Button size="lg" className="w-full" onClick={begin}>{messages.length ? t('room.resume') : t('practice.start')}</Button>
            ) : phase === 'ready' && lastIsStudent && !error ? (
              <Button onClick={resume}>{t('room.resume')}</Button>
            ) : (
              <>
                {(speaking || phase === 'ai') && oral && <Button size="sm" variant="secondary" onClick={interrupt}>{t('room.interrupt')}</Button>}
                {oral && HandsFreeMic.supported() && (
                  <label className="flex cursor-pointer items-start gap-3 text-sm">
                    <input type="checkbox" role="switch" checked={handsFree} onChange={toggleHandsFree} className="mt-0.5 size-4 accent-[var(--brand)]" />
                    <span><span className="font-bold">{t('room.handsfree')}</span><span className="block text-ink-soft">{handsFree ? t('room.hf.headset') : t('room.handsfree.d')}</span></span>
                  </label>
                )}
                {answerMs !== null && (
                  <p className={cx('text-sm tabular-nums', answerMs > 150_000 ? 'font-bold text-rose' : 'text-ink-soft')} role="timer">
                    {t('room.timer.answer', { t: fmt(answerMs) })}{answerMs > 150_000 && ` · ${t('room.timer.long')}`}
                  </p>
                )}
                {hfActive ? (
                  <div className="flex items-center gap-3 rounded-[14px] border border-line bg-surface px-4 py-3" role="status" aria-live="polite">
                    <span className={cx('grid size-12 shrink-0 place-items-center rounded-full text-white', phase === 'recording' ? 'recording bg-rose' : 'bg-[var(--brand)]', (phase === 'ai' || phase === 'transcribing') && 'opacity-50')}>{micIcon}</span>
                    <div className="min-w-0 flex-1">
                      <p className="font-bold">{hfStatus}</p>
                      {(phase === 'student' || phase === 'recording') && <div className="mt-1.5"><MicMeter level={micLevel} /></div>}
                    </div>
                  </div>
                ) : oral && Recorder.supported() && (
                  <div className="flex items-center gap-3">
                    {phase === 'recording'
                      ? <button onClick={stopRecording} className="recording grid size-16 place-items-center rounded-full bg-rose text-white" aria-label={t('room.mic.stop')}><span className="size-5 rounded-sm bg-white" /></button>
                      : <button onClick={startRecording} disabled={phase !== 'student'} className="grid size-16 place-items-center rounded-full bg-[var(--brand)] text-white disabled:opacity-40" aria-label={t('room.mic.start')}>
                          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
                        </button>}
                    <span className="text-sm text-ink-soft">{phase === 'recording' ? t('room.mic.stop') : phase === 'transcribing' ? t('room.mic.transcribing') : t('room.mic.start')}</span>
                  </div>
                )}
                {oral && !Recorder.supported() && <p className="text-sm text-ink-soft">{t('room.mic.unsupported')}</p>}
                {draftFromVoice && <p className="text-sm font-bold">{t('room.editTranscript')}</p>}
                <form onSubmit={(e) => { e.preventDefault(); sendDraft(); }} className="flex items-end gap-2">
                  <label className="sr-only" htmlFor="answer">{t('room.placeholder')}</label>
                  <Textarea id="answer" lang="fr" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={t('room.placeholder')} rows={oral ? 2 : 3} maxLength={4000} disabled={phase !== 'student'}
                    onFocus={() => setTyping(true)} onBlur={() => setTyping(false)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); sendDraft(); } }} className="flex-1 resize-none" />
                  <Button type="submit" disabled={phase !== 'student' || !draft.trim()}>{t('room.send')}</Button>
                </form>
                {!oral && <p className="text-xs text-ink-soft">{t('room.tips')}</p>}
              </>
            )}
          </div>
        </div>
      </div>

      <Modal open={askConsent} onClose={() => setAskConsent(false)} title={t('room.mic.consent.title')}>
        <p>{t('room.mic.consent.body')}</p>
        <div className="mt-5 flex justify-end gap-2"><Button variant="ghost" onClick={() => setAskConsent(false)}>{t('common.cancel')}</Button><Button onClick={async () => { await grantMic(); }}>{t('room.mic.consent.accept')}</Button></div>
      </Modal>
      <Modal open={confirmEnd} onClose={() => setConfirmEnd(false)} title={t('room.end')}>
        <p>{t('room.end.confirm')}</p>
        <div className="mt-5 flex justify-end gap-2"><Button variant="ghost" onClick={() => setConfirmEnd(false)}>{t('common.cancel')}</Button><Button onClick={finish}>{t('common.confirm')}</Button></div>
      </Modal>
      {micConsent === null && null}
    </div>
  );
}

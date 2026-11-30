/** Envoi d'e-mails via l'API Brevo (HTTPS) : Render Free bloque les ports SMTP. */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { config } from '../src/config.js';
import { sendMail, mailEnabled, mailTransport, parseAddress, BREVO_ENDPOINT } from '../src/lib/mailer.js';

type Cfg = { BREVO_API_KEY?: string; MAIL_FROM: string; MAIL_REPLY_TO?: string; SMTP_URL?: string };
const cfg = config as unknown as Cfg;
const saved = { ...cfg };
afterEach(() => { Object.assign(cfg, saved); vi.restoreAllMocks(); });

describe('adresses', () => {
  it('analyse « Nom <adresse> » et une adresse seule', () => {
    expect(parseAddress('FoSyCo Campus AI <no-reply@exemple.test>')).toEqual({ name: 'FoSyCo Campus AI', email: 'no-reply@exemple.test' });
    expect(parseAddress('"Foued & Sylvie" <a@b.test>')).toEqual({ name: 'Foued & Sylvie', email: 'a@b.test' });
    expect(parseAddress(' a@b.test ')).toEqual({ email: 'a@b.test' });
  });
});

describe('transport Brevo', () => {
  it('sans clé ni SMTP : désactivé, aucun appel réseau', async () => {
    cfg.BREVO_API_KEY = undefined; cfg.SMTP_URL = undefined;
    const f = vi.spyOn(globalThis, 'fetch');
    expect(mailEnabled()).toBe(false);
    expect(await sendMail('x@y.test', 'Sujet', 'Texte')).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });
  it('envoie par l\'API HTTPS avec la clé en en-tête, l\'expéditeur et la réponse-à', async () => {
    cfg.BREVO_API_KEY = 'xkeysib-test-0123456789'; cfg.MAIL_FROM = 'FoSyCo Campus AI <envoi@exemple.test>'; cfg.MAIL_REPLY_TO = 'contact@exemple.test';
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"messageId":"<1@relay>"}', { status: 201 }));
    expect(mailTransport()).toBe('brevo');
    expect(await sendMail('etudiant@exemple.test', 'Invitation', 'Votre lien : https://x/invite/abc')).toBe(true);
    const [url, init] = f.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(BREVO_ENDPOINT);
    expect(new Headers(init.headers).get('api-key')).toBe('xkeysib-test-0123456789');
    expect(JSON.parse(String(init.body))).toEqual({
      sender: { name: 'FoSyCo Campus AI', email: 'envoi@exemple.test' },
      to: [{ email: 'etudiant@exemple.test' }], subject: 'Invitation',
      textContent: 'Votre lien : https://x/invite/abc', replyTo: { email: 'contact@exemple.test' },
    });
  });
  it('refus de Brevo (clé invalide, quota du jour) : false, sans exception', async () => {
    cfg.BREVO_API_KEY = 'xkeysib-test-0123456789';
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"code":"unauthorized"}', { status: 401 }));
    expect(await sendMail('a@b.test', 's', 't')).toBe(false);
  });
  it('réseau indisponible : false, sans exception', async () => {
    cfg.BREVO_API_KEY = 'xkeysib-test-0123456789';
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('ECONNRESET'));
    expect(await sendMail('a@b.test', 's', 't')).toBe(false);
  });
});

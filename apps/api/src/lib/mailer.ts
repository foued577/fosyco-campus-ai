import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { logger } from './logger.js';

/**
 * Envoi d'e-mails. Deux transports, au choix par configuration :
 *  - Brevo (API HTTPS, offre gratuite de 300 e-mails/jour sans carte) : BREVO_API_KEY.
 *    À utiliser sur Render Free, qui bloque les ports SMTP 25/465/587 depuis septembre 2025.
 *  - SMTP (votre serveur ou votre messagerie) : SMTP_URL, pour un hébergement qui l'autorise.
 * Sans transport, aucun e-mail n'est envoyé : l'API le signale (`delivered: false`) et
 * l'interface affiche le lien à transmettre manuellement. Un échec d'envoi n'interrompt jamais
 * l'action en cours (création d'établissement, invitation…) : le lien reste affiché.
 */
export const BREVO_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';

/** « Nom <adresse> » ou « adresse » → { name, email } */
export function parseAddress(value: string): { name?: string; email: string } {
  const m = /^\s*(?:"?([^"<]*?)"?\s*)?<\s*([^>\s]+@[^>\s]+)\s*>\s*$/.exec(value);
  if (m) return { ...(m[1]?.trim() ? { name: m[1].trim() } : {}), email: m[2] };
  return { email: value.trim() };
}

type Transport = 'brevo' | 'smtp' | 'none';
export const mailTransport = (): Transport => (config.BREVO_API_KEY ? 'brevo' : config.SMTP_URL ? 'smtp' : 'none');
export const mailEnabled = () => mailTransport() !== 'none';

const smtp = config.SMTP_URL ? nodemailer.createTransport(config.SMTP_URL) : null;

async function sendBrevo(to: string, subject: string, text: string) {
  const sender = parseAddress(config.MAIL_FROM);
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const res = await fetch(BREVO_ENDPOINT, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json', 'api-key': config.BREVO_API_KEY! },
      body: JSON.stringify({
        sender, to: [{ email: to }], subject, textContent: text,
        ...(config.MAIL_REPLY_TO ? { replyTo: parseAddress(config.MAIL_REPLY_TO) } : {}),
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      // Jamais le destinataire ni le contenu dans les journaux : seulement le code et le message de Brevo
      const detail = (await res.text().catch(() => '')).slice(0, 300);
      throw new Error(`brevo ${res.status} ${detail}`);
    }
  } finally { clearTimeout(timer); }
}

export async function sendMail(to: string, subject: string, text: string): Promise<boolean> {
  const transport = mailTransport();
  if (transport === 'none') return false;
  try {
    if (transport === 'brevo') await sendBrevo(to, subject, text);
    else await smtp!.sendMail({ from: config.MAIL_FROM, to, subject, text, ...(config.MAIL_REPLY_TO ? { replyTo: config.MAIL_REPLY_TO } : {}) });
    return true;
  } catch (err) {
    logger.warn({ transport, err: (err as Error).message }, 'mail delivery failed');
    return false;
  }
}

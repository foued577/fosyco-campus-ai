import nodemailer from 'nodemailer';
import { config } from '../config.js';
import { logger } from './logger.js';

/**
 * Envoi d'e-mails via le SMTP de votre choix (votre propre serveur ou celui de votre
 * messagerie existante). Sans SMTP configuré, aucun e-mail n'est envoyé : l'API le signale
 * (`delivered: false`) et l'interface affiche le lien à transmettre manuellement.
 */
const transport = config.SMTP_URL ? nodemailer.createTransport(config.SMTP_URL) : null;
export const mailEnabled = () => transport !== null;

export async function sendMail(to: string, subject: string, text: string): Promise<boolean> {
  if (!transport) return false;
  try {
    await transport.sendMail({ from: config.MAIL_FROM, to, subject, text });
    return true;
  } catch (err) {
    logger.warn({ err }, 'mail delivery failed');
    return false;
  }
}

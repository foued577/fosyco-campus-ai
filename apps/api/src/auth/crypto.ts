import crypto from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';

export const newToken = () => crypto.randomBytes(32).toString('base64url');
export const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');

// Paramètres argon2id recommandés (OWASP) : 19 Mio, 2 itérations
const opts = { memoryCost: 19456, timeCost: 2, parallelism: 1 };
export const hashPassword = (pw: string) => hash(pw, opts);
export const verifyPassword = async (h: string, pw: string) => {
  try { return await verify(h, pw); } catch { return false; }
};
// Hash factice pour égaliser le temps de réponse quand l'e-mail n'existe pas
let dummy: string | null = null;
export const dummyVerify = async (pw: string) => {
  dummy ??= await hashPassword('dummy-password-for-timing');
  await verifyPassword(dummy, pw);
  return false;
};

export const passwordSchemaRules = { min: 10, max: 200 };

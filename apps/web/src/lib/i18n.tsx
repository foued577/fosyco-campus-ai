import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Lang } from './types';
import { fr } from './locales/fr';
import { en } from './locales/en';
import { ar } from './locales/ar';

/**
 * Internationalisation : FR (référence), EN, AR (droite à gauche).
 * Ajouter une langue = ajouter un fichier dans locales/ et l'enregistrer ici.
 * Une clé absente d'une traduction retombe sur le français.
 */
export type Dict = Record<string, string>;
const DICTS: Record<Lang, Dict> = { fr, en, ar };
export const LANGS: { code: Lang; label: string; dir: 'ltr' | 'rtl' }[] = [
  { code: 'fr', label: 'Français', dir: 'ltr' },
  { code: 'en', label: 'English', dir: 'ltr' },
  { code: 'ar', label: 'العربية', dir: 'rtl' },
];

type T = (key: string, vars?: Record<string, string | number>) => string;
const Ctx = createContext<{ lang: Lang; setLang: (l: Lang) => void; t: T; dir: 'ltr' | 'rtl' }>(null!);

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem('fsc_lang');
    if (saved === 'fr' || saved === 'en' || saved === 'ar') return saved;
  } catch { /* stockage indisponible */ }
  const nav = navigator.language.slice(0, 2);
  return nav === 'ar' || nav === 'en' ? nav : 'fr';
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const dir = LANGS.find((l) => l.code === lang)!.dir;
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = dir;
  }, [lang, dir]);
  const value = useMemo(() => {
    const t: T = (key, vars) => {
      let s = DICTS[lang][key] ?? fr[key] ?? key;
      if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
      return s;
    };
    const setLang = (l: Lang) => { setLangState(l); try { localStorage.setItem('fsc_lang', l); } catch { /* ignore */ } };
    return { lang, setLang, t, dir };
  }, [lang, dir]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export const useI18n = () => useContext(Ctx);

export function formatDate(d: string | Date, lang: Lang, withTime = false) {
  const loc = lang === 'ar' ? 'ar-MA' : lang === 'en' ? 'en-GB' : 'fr-FR';
  return new Intl.DateTimeFormat(loc, withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' }).format(new Date(d));
}

import { useEffect, useState } from 'react';
import type { Branding } from './types';

export function useTheme() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try { const s = localStorage.getItem('fsc_theme'); if (s === 'light' || s === 'dark') return s; } catch { /* ignore */ }
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('fsc_theme', theme); } catch { /* ignore */ }
  }, [theme]);
  return { theme, toggle: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')) };
}

/** Marque blanche : couleurs de l'établissement appliquées aux variables CSS --brand */
export function applyBranding(b?: Branding | null) {
  const r = document.documentElement.style;
  if (b?.primary_color) r.setProperty('--brand', b.primary_color); else r.removeProperty('--brand');
  if (b?.accent_color) r.setProperty('--brand-accent', b.accent_color); else r.removeProperty('--brand-accent');
}

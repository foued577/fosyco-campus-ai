import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, ApiError } from './api';
import type { Me } from './types';
import { useI18n } from './i18n';

const Ctx = createContext<{ me: Me | null; loading: boolean; refresh: () => Promise<void>; logout: () => Promise<void> }>(null!);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const { setLang } = useI18n();
  const refresh = useCallback(async () => {
    try {
      const m = await api.get<Me>('/auth/me');
      setMe(m && typeof m === 'object' && 'user' in m ? m : null);
    } catch (e) {
      // Session absente ou API injoignable : on affiche l'application en mode déconnecté
      setMe(null);
      if (!(e instanceof ApiError)) console.error(e);
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { refresh().catch(() => setLoading(false)); }, [refresh]);
  // Langue préférée du compte appliquée à la connexion
  useEffect(() => { if (me?.user?.locale) { try { if (!localStorage.getItem('fsc_lang')) setLang(me.user.locale); } catch { /* ignore */ } } }, [me?.user.locale, setLang]);
  const logout = async () => { await api.post('/auth/logout'); setMe(null); };
  return <Ctx.Provider value={{ me, loading, refresh, logout }}>{children}</Ctx.Provider>;
}
export const useAuth = () => useContext(Ctx);

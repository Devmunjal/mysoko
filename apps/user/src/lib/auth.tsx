import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, APP, onForcedLogout, tokens } from './api';

type Ctx<P> = {
  me: P | null | undefined; // undefined = still loading
  login: (phone: string, code: string) => Promise<{ isNew: boolean; duesBlocked?: boolean }>;
  logout: () => Promise<void>;
  reload: () => Promise<void>;
};
const AuthCtx = createContext<Ctx<any>>(null as any);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<any>(undefined);

  const reload = useCallback(async () => {
    if (!(await tokens.get())) return setMe(null);
    try { setMe(await api(`/${APP}/me`)); } catch (e: any) { if (e.status === 401 || e.status === 403) setMe(null); else setMe((m: any) => m ?? null); }
  }, []);

  useEffect(() => { reload(); return onForcedLogout(() => setMe(null)); }, [reload]);

  const login = async (phone: string, code: string) => {
    const d = await api('/auth/otp/verify', { body: { phone, code, app: APP } });
    await tokens.set(d.tokens);
    await reload();
    return { isNew: d.isNew, duesBlocked: d.duesBlocked };
  };
  const logout = async () => {
    try { await api(`/${APP}/logout`, { method: 'POST' }); } catch { /* session may already be revoked */ }
    await tokens.set(null);
    setMe(null);
  };
  return <AuthCtx.Provider value={{ me, login, logout, reload }}>{children}</AuthCtx.Provider>;
}

export function useAuth<P = any>() { return useContext(AuthCtx) as Ctx<P>; }

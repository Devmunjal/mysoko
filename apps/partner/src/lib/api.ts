import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';

// Which app this bundle is. Decides the API namespace and config.
export const APP = 'partner' as 'user' | 'partner' | 'rider';

export const API_URL: string = (process.env.EXPO_PUBLIC_API_URL || (Constants.expoConfig?.extra as any)?.apiUrl || 'http://localhost:8080').replace(/\/$/, '');

type Tokens = { accessToken: string; refreshToken: string; expiresAt: string };
const KEY = `mysoko_${APP}_tokens`;

// Tokens live in the device keychain / keystore, never in AsyncStorage.
let cached: Tokens | null | undefined;
export const tokens = {
  async get(): Promise<Tokens | null> {
    if (cached !== undefined) return cached;
    try { cached = JSON.parse((await SecureStore.getItemAsync(KEY)) || 'null'); } catch { cached = null; }
    return cached ?? null;
  },
  async set(t: Tokens | null) {
    cached = t;
    if (t) await SecureStore.setItemAsync(KEY, JSON.stringify(t));
    else await SecureStore.deleteItemAsync(KEY);
  },
};

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

type Listener = () => void;
const logoutListeners = new Set<Listener>();
export const onForcedLogout = (l: Listener) => { logoutListeners.add(l); return () => { logoutListeners.delete(l); }; };

let refreshing: Promise<boolean> | null = null;
async function tryRefresh(): Promise<boolean> {
  const t = await tokens.get();
  if (!t) return false;
  refreshing ??= (async () => {
    try {
      const r = await fetch(`${API_URL}/api/v1/auth/refresh`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: t.refreshToken }) });
      if (!r.ok) return false;
      await tokens.set((await r.json()).tokens);
      return true;
    } catch { return false; } finally { setTimeout(() => (refreshing = null), 0); }
  })();
  return refreshing;
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; form?: FormData } = {}, retry = true): Promise<T> {
  const t = await tokens.get();
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (t) headers.Authorization = `Bearer ${t.accessToken}`;
  let body: any;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opts.body); }
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/v1${path}`, { method: opts.method || (body ? 'POST' : 'GET'), headers, body });
  } catch {
    throw new ApiError(0, 'No internet connection. Please try again.');
  }
  if (res.status === 401 && retry && t) {
    if (await tryRefresh()) return api<T>(path, opts, false);
    await tokens.set(null);
    logoutListeners.forEach((l) => l());
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Blocked or session revoked by admin → sign out locally.
    if (res.status === 403 && t && /blocked/i.test(data.error || '')) { await tokens.set(null); logoutListeners.forEach((l) => l()); }
    throw new ApiError(res.status, data.error || `Something went wrong (${res.status})`);
  }
  return data as T;
}

export const rupees = (p?: number | null) => '₹' + ((p || 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
export const timeAgo = (s: string) => {
  const m = Math.round((Date.now() - new Date(s).getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} h ago`;
  return new Date(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

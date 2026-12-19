export const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') || 'http://localhost:8080';

type Tokens = { accessToken: string; refreshToken: string; expiresAt: string };
const KEY = 'mysoko_admin_tokens';

// sessionStorage: tokens disappear when the tab closes, limiting exposure on shared computers.
export const tokens = {
  get(): Tokens | null {
    try {
      return JSON.parse(sessionStorage.getItem(KEY) || 'null');
    } catch {
      return null;
    }
  },
  set(t: Tokens | null) {
    if (t) sessionStorage.setItem(KEY, JSON.stringify(t));
    else sessionStorage.removeItem(KEY);
  },
};

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

let refreshing: Promise<boolean> | null = null;

async function tryRefresh(): Promise<boolean> {
  const t = tokens.get();
  if (!t) return false;
  refreshing ??= (async () => {
    try {
      const r = await fetch(`${API_URL}/api/v1/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: t.refreshToken }),
      });
      if (!r.ok) return false;
      const d = await r.json();
      tokens.set(d.tokens);
      return true;
    } catch {
      return false;
    } finally {
      setTimeout(() => (refreshing = null), 0);
    }
  })();
  return refreshing;
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; form?: FormData } = {}, retry = true): Promise<T> {
  const t = tokens.get();
  const headers: Record<string, string> = {};
  if (t) headers.Authorization = `Bearer ${t.accessToken}`;
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(`${API_URL}/api/v1${path}`, { method: opts.method || (body ? 'POST' : 'GET'), headers, body });
  if (res.status === 401 && retry && t && !path.startsWith('/admin/auth')) {
    if (await tryRefresh()) return api<T>(path, opts, false);
    tokens.set(null);
    window.dispatchEvent(new Event('mysoko:logout'));
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error || `Request failed (${res.status})`);
  return data as T;
}

export async function uploadImage(file: File): Promise<string> {
  const form = new FormData();
  form.append('file', file);
  const d = await api<{ url: string }>('/admin/uploads', { method: 'POST', form });
  return d.url;
}

export const rupees = (paise: number | null | undefined) =>
  '₹' + ((paise || 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });

export const fmtDate = (s?: string | null) =>
  s ? new Date(s).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

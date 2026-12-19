import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState, useColorScheme } from 'react-native';
import { api, APP } from './api';

// Server-driven app config: everything here is editable from the admin panel.
export type AppConfig = {
  appName: string;
  tagline: string;
  logoUrl: string;
  splashUrl: string;
  theme: {
    mode: 'light' | 'dark'; primary: string; secondary: string; accent: string; background: string; surface: string;
    text: string; muted: string; success: string; danger: string; radius: number; fontScale?: number;
  };
  features: Record<string, boolean>;
  home: { sections: string[]; greeting: string; searchHint: string };
  delivery?: { slabs?: { minPaise: number; feePaise: number }[]; platformFeePaise?: number; platformFeeFreeAbovePaise?: number; foodGstPct?: number; cities: string[] };
  tiffin?: { deliveryPerMealPaise: number; longPassOffers?: { minDays: number; pct: number }[]; allowCod: boolean; maxBreakDays: number; cancelFeePct: number; cutoffs: Record<string, string> };
  referral?: { enabled: boolean; referrerRewardPaise: number; friendRewardPaise: number; minOrderPaise: number; validDays: number; maxPerMonth: number };
  support?: { phone: string; whatsapp: string; email: string };
  maintenance?: { enabled: boolean; message: string };
  billing?: { monthlyFeePaise: number; graceDays: number; autoBlock: boolean };
  minVersion?: string;
};

export const FALLBACK: AppConfig = {
  appName: APP === 'user' ? 'My Soko' : APP === 'rider' ? 'My Soko Rider' : 'My Soko Partner',
  tagline: APP === 'user' ? 'Ghar jaisa khana, roz ka saath' : APP === 'rider' ? 'Deliver karo, kamao' : 'Apni rasoi, apna business',
  logoUrl: '', splashUrl: '',
  theme: {
    mode: 'light', primary: APP === 'user' ? '#FF6B35' : APP === 'rider' ? '#3A86FF' : '#2E7D5B', secondary: '#2EC4B6', accent: '#FFB703', background: '#FFF8F2',
    surface: '#FFFFFF', text: '#1F1A17', muted: '#8C8279', success: '#2BB673', danger: '#E63946', radius: 18, fontScale: 1,
  },
  features: { tiffin: true, restaurants: true, recipes: true, stories: true, marketplace: true, supportChat: true, cod: true, onlinePayment: false, liveTracking: true },
  home: { sections: ['stories', 'banners', 'categories', 'tiffin', 'restaurants', 'recipes', 'stores'], greeting: 'Aaj kya khaoge?', searchHint: 'Search food, kitchens…' },
};

export type Theme = AppConfig['theme'] & { line: string; soft: string; isDark: boolean; fs: (n: number) => number };

type Ctx = { config: AppConfig; theme: Theme; paymentsEnabled: boolean; loaded: boolean; refresh: () => Promise<void> };
const ConfigCtx = createContext<Ctx>(null as any);
const CACHE = `mysoko_${APP}_config`;

function withAlpha(hex: string, a: number) {
  const h = Math.round(a * 255).toString(16).padStart(2, '0');
  return /^#[0-9a-f]{6}$/i.test(hex) ? hex + h : hex;
}

export function ConfigProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<AppConfig>(FALLBACK);
  const [paymentsEnabled, setPaymentsEnabled] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const scheme = useColorScheme();

  const refresh = async () => {
    try {
      const d = await api<{ config: AppConfig; paymentsEnabled: boolean }>(`/config/${APP}`);
      const merged = { ...FALLBACK, ...d.config, theme: { ...FALLBACK.theme, ...d.config.theme }, features: { ...FALLBACK.features, ...d.config.features }, home: { ...FALLBACK.home, ...d.config.home } };
      setConfig(merged);
      setPaymentsEnabled(!!d.paymentsEnabled);
      AsyncStorage.setItem(CACHE, JSON.stringify({ config: merged, paymentsEnabled: d.paymentsEnabled }));
    } catch { /* offline: keep cached */ }
  };

  useEffect(() => {
    (async () => {
      try {
        const c = JSON.parse((await AsyncStorage.getItem(CACHE)) || 'null');
        if (c) { setConfig(c.config); setPaymentsEnabled(c.paymentsEnabled); }
      } catch { /* ignore */ }
      await Promise.race([refresh(), new Promise((r) => setTimeout(r, 2500))]);
      setLoaded(true);
    })();
    // Re-fetch when the app returns to foreground so admin changes show up quickly.
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => sub.remove();
  }, []);

  const theme = useMemo<Theme>(() => {
    const t = config.theme;
    const isDark = t.mode === 'dark' || (t.mode as string) === 'system' && scheme === 'dark';
    const scale = t.fontScale || 1;
    return { ...t, isDark, line: withAlpha(t.text, 0.08), soft: withAlpha(t.primary, 0.1), fs: (n: number) => Math.round(n * scale) };
  }, [config.theme, scheme]);

  return <ConfigCtx.Provider value={{ config, theme, paymentsEnabled, loaded, refresh }}>{children}</ConfigCtx.Provider>;
}

export const useConfig = () => useContext(ConfigCtx);
export const useTheme = () => useContext(ConfigCtx).theme;
export { withAlpha };

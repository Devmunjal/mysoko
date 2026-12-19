import { AnimatePresence, motion } from 'motion/react';
import { LayoutDashboard, UtensilsCrossed, Salad, Wallet, LifeBuoy, Store, LogOut, History } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { api, tokens } from './api';
import { ToastProvider, Toggle, useToast } from './components/ui';
import Login from './pages/Login';
import Profile from './pages/Profile';
import LiveOrders, { OrderHistory } from './pages/Orders';
import Menu from './pages/Menu';
import Tiffin from './pages/Tiffin';
import Billing from './pages/Billing';
import Support from './pages/Support';

export type Partner = {
  id: number; phone: string; owner_name: string; business_name: string; type: string; description: string; logo_url: string; cover_url: string;
  address: string; city: string; cuisines: string; is_pure_veg: boolean; fssai: string; status: 'pending' | 'approved' | 'rejected' | 'blocked';
  block_reason: string; blocked_for_dues: boolean; is_open: boolean; rating: number; commission_pct: number; avg_prep_min: number;
  monthly_fee_paise: number; paid_until: string; billing_days_left: number; lat: number | null; lng: number | null;
  billing_plan: 'standard' | 'pro'; commission_cap_paise: number;
};

// Theme comes from the admin-controlled partner config.
function applyTheme(t: any) {
  const r = document.documentElement.style;
  if (t?.primary) { r.setProperty('--primary', t.primary); r.setProperty('--primary-600', t.primary); r.setProperty('--primary-50', t.primary + '18'); }
  if (t?.accent) r.setProperty('--amber', t.accent);
  if (t?.radius) r.setProperty('--radius', `${t.radius}px`);
}

function Shell({ me, reload, logout, cfg }: { me: Partner; reload: () => void; logout: () => void; cfg: any }) {
  const toast = useToast();
  const loc = useLocation();
  const [open, setOpen] = useState(me.is_open);
  useEffect(() => setOpen(me.is_open), [me.is_open]);
  const nav = [
    { to: '/', label: 'Live orders', icon: <LayoutDashboard size={18} /> },
    { to: '/history', label: 'Order history', icon: <History size={18} /> },
    { to: '/menu', label: 'Menu', icon: <UtensilsCrossed size={18} /> },
    ...(cfg?.features?.tiffin !== false ? [{ to: '/tiffin', label: 'Tiffin service', icon: <Salad size={18} /> }] : []),
    { to: '/billing', label: 'Plan & billing', icon: <Wallet size={18} /> },
    { to: '/support', label: 'Help & support', icon: <LifeBuoy size={18} /> },
    { to: '/profile', label: 'Store profile', icon: <Store size={18} /> },
  ];
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-logo">{cfg?.logoUrl ? <img src={cfg.logoUrl} /> : me.logo_url ? <img src={me.logo_url} /> : 'MS'}</div>
          <div><b>{me.business_name}</b><small>{cfg?.appName || 'My Soko Partner'}</small></div>
        </div>
        <motion.div className="card" style={{ background: open ? 'rgba(43,182,115,.14)' : 'rgba(255,255,255,.05)', border: 'none', padding: 14, margin: '0 4px 8px', color: '#fff' }} animate={{ scale: [0.98, 1] }} key={String(open)}>
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <div className="grow"><b>{open ? 'Online' : 'Offline'}</b><div style={{ fontSize: 12, color: '#a89c92' }}>{open ? 'Accepting orders' : 'Customers can’t order'}</div></div>
            <Toggle on={open} onChange={async (v) => {
              setOpen(v);
              try { await api('/partner/open', { method: 'PATCH', body: { is_open: v } }); toast(v ? 'You are online 🎉' : 'You are offline'); } catch (e: any) { setOpen(!v); toast(e.message, true); }
            }} />
          </div>
        </motion.div>
        {nav.map((i) => (
          <NavLink key={i.to} to={i.to} end={i.to === '/'} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>{i.icon} {i.label}</NavLink>
        ))}
        <div className="sidebar-foot">
          <div style={{ color: '#fff', fontWeight: 600 }}>{me.owner_name || 'Partner'}</div>
          <div style={{ color: '#a89c92', fontSize: 12, marginBottom: 10 }}>+91 {me.phone} · ★ {me.rating}</div>
          <button className="btn sm" style={{ background: 'transparent', color: '#e9e1da', borderColor: '#3a322d' }} onClick={logout}><LogOut size={14} /> Log out</button>
        </div>
      </aside>
      <main className="main">
        {me.billing_plan === 'pro' && me.billing_days_left <= 5 && (
          <motion.div className="card row" style={{ marginBottom: 18, background: me.billing_days_left < 0 ? 'var(--bad-50)' : 'var(--warn-50)', border: 'none' }}>
            <Wallet size={18} />
            <span className="grow small"><b>{me.billing_days_left < 0 ? 'Pro fee not paid —' : `Pro fee renews in ${me.billing_days_left} days.`}</b> {me.billing_days_left < 0 ? `orders are charged the Standard rate until you pay.` : 'Pay now to keep your lower Pro rate.'}</span>
            <NavLink to="/billing" className="btn sm primary">Pay now</NavLink>
          </motion.div>
        )}
        <AnimatePresence mode="wait">
          <motion.div key={loc.pathname} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}>
            <Routes location={loc}>
              <Route path="/" element={<LiveOrders />} />
              <Route path="/history" element={<OrderHistory />} />
              <Route path="/menu" element={<Menu />} />
              <Route path="/tiffin" element={<Tiffin />} />
              <Route path="/billing" element={<Billing me={me} reload={reload} />} />
              <Route path="/support" element={<Support />} />
              <Route path="/profile" element={<Profile me={me} onSaved={reload} />} />
              <Route path="*" element={<Navigate to="/" />} />
            </Routes>
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}

function Gate({ me, reload, logout, cfg }: { me: Partner; reload: () => void; logout: () => void; cfg: any }) {
  // Dues-blocked: only billing is reachable so they can pay and get unblocked.
  if (me.status === 'blocked' && me.blocked_for_dues) {
    return (
      <div className="login-wrap" style={{ alignItems: 'start', paddingTop: 60 }}>
        <div style={{ width: 'min(760px,100%)' }}>
          <div className="row" style={{ marginBottom: 16 }}><h2 className="grow">{me.business_name}</h2><button className="btn sm" onClick={logout}><LogOut size={14} /> Log out</button></div>
          <Billing me={me} reload={reload} blocked />
        </div>
      </div>
    );
  }
  if (me.status !== 'approved' || !me.business_name) {
    return (
      <div className="login-wrap" style={{ alignItems: 'start', paddingTop: 40 }}>
        <div style={{ width: 'min(860px,100%)' }}>
          <div className="row" style={{ marginBottom: 16 }}><h2 className="grow">Set up your store on {cfg?.appName || 'My Soko'}</h2><button className="btn sm" onClick={logout}><LogOut size={14} /> Log out</button></div>
          <Profile me={me} onSaved={reload} onboarding />
        </div>
      </div>
    );
  }
  return <BrowserRouter><Shell me={me} reload={reload} logout={logout} cfg={cfg} /></BrowserRouter>;
}

export default function App() {
  const [me, setMe] = useState<Partner | null | undefined>(undefined);
  const [cfg, setCfg] = useState<any>(null);

  useEffect(() => {
    api('/config/partner').then((d) => { setCfg(d.config); applyTheme(d.config.theme); document.title = d.config.appName || 'My Soko Partner'; }).catch(() => {});
  }, []);

  const reload = useCallback(() => {
    if (!tokens.get()) return setMe(null);
    api<Partner>('/partner/me').then(setMe).catch(() => setMe(null));
  }, []);

  useEffect(() => {
    reload();
    const onLogout = () => setMe(null);
    window.addEventListener('mysoko:logout', onLogout);
    return () => window.removeEventListener('mysoko:logout', onLogout);
  }, [reload]);

  const logout = async () => {
    try { await api('/partner/logout', { method: 'POST' }); } catch { /* already gone */ }
    tokens.set(null);
    setMe(null);
  };

  if (cfg?.maintenance?.enabled) {
    return <div className="login-wrap"><div className="card login-card" style={{ textAlign: 'center' }}><div style={{ fontSize: 48 }}>🛠️</div><h2>{cfg.appName}</h2><p className="muted">{cfg.maintenance.message}</p></div></div>;
  }
  if (me === undefined) return <div className="login-wrap"><div className="skeleton" style={{ width: 320, height: 220 }} /></div>;
  return <ToastProvider>{me ? <Gate me={me} reload={reload} logout={logout} cfg={cfg} /> : <Login cfg={cfg} onDone={reload} />}</ToastProvider>;
}

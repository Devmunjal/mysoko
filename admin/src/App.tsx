import { AnimatePresence, motion } from 'motion/react';
import {
  LayoutDashboard, Users, Store, ShoppingBag, CalendarClock, Ticket, Image, Tags, Sparkles, ChefHat, UtensilsCrossed,
  Salad, LifeBuoy, Palette, ShieldCheck, ScrollText, LogOut, Wallet, CreditCard, Bike, MapPinned, Percent,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { api, tokens } from './api';
import { ToastProvider } from './components/ui';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import UsersPage from './pages/Users';
import PartnersPage from './pages/Partners';
import OrdersPage from './pages/Orders';
import SubscriptionsPage from './pages/Subscriptions';
import SupportPage from './pages/Support';
import AppSettings from './pages/AppSettings';
import BillingPage from './pages/Billing';
import PaymentsPage from './pages/Payments';
import { AdminsPage, AuditPage } from './pages/Admins';
import CrudPage, { bannersCfg, categoriesCfg, couponsCfg, menuCfg, plansCfg, storiesCfg } from './pages/Crud';
import RecipesPage from './pages/Recipes';
import RidersPage from './pages/Riders';
import PlansPage from './pages/Plans';

const LiveMapPage = lazy(() => import('./pages/LiveMap')); // leaflet only loads when the map is opened

export type Me = { id: number; email: string; name: string; role: 'super' | 'ops' | 'support' };

type NavItem = { to: string; label: string; icon: ReactNode; roles?: Me['role'][] };
const NAV: { group: string; items: NavItem[] }[] = [
  { group: 'Overview', items: [{ to: '/', label: 'Dashboard', icon: <LayoutDashboard size={18} /> }] },
  {
    group: 'Operations',
    items: [
      { to: '/orders', label: 'Orders', icon: <ShoppingBag size={18} /> },
      { to: '/live-map', label: 'Live rider map', icon: <MapPinned size={18} /> },
      { to: '/subscriptions', label: 'Tiffin subscriptions', icon: <CalendarClock size={18} /> },
      { to: '/support', label: 'Support', icon: <LifeBuoy size={18} /> },
      { to: '/payments', label: 'Online payments', icon: <CreditCard size={18} /> },
    ],
  },
  {
    group: 'People',
    items: [
      { to: '/users', label: 'Customers', icon: <Users size={18} /> },
      { to: '/partners', label: 'Partners', icon: <Store size={18} /> },
      { to: '/riders', label: 'Delivery riders', icon: <Bike size={18} /> },
      { to: '/plans-commission', label: 'Plans & commission', icon: <Percent size={18} /> },
      { to: '/billing', label: 'Pro plan fees', icon: <Wallet size={18} /> },
    ],
  },
  {
    group: 'Catalogue',
    items: [
      { to: '/menu', label: 'Menu & products', icon: <UtensilsCrossed size={18} /> },
      { to: '/plans', label: 'Tiffin plans', icon: <Salad size={18} /> },
      { to: '/categories', label: 'Categories', icon: <Tags size={18} /> },
      { to: '/recipes', label: 'Recipes', icon: <ChefHat size={18} /> },
    ],
  },
  {
    group: 'Marketing',
    items: [
      { to: '/coupons', label: 'Offers & coupons', icon: <Ticket size={18} /> },
      { to: '/banners', label: 'Banners', icon: <Image size={18} /> },
      { to: '/stories', label: 'Stories', icon: <Sparkles size={18} /> },
    ],
  },
  {
    group: 'Settings',
    items: [
      { to: '/app-settings', label: 'App look & features', icon: <Palette size={18} />, roles: ['super'] },
      { to: '/admins', label: 'Admin team', icon: <ShieldCheck size={18} />, roles: ['super'] },
      { to: '/audit', label: 'Audit log', icon: <ScrollText size={18} />, roles: ['super'] },
    ],
  },
];

function Shell({ me, onLogout }: { me: Me; onLogout: () => void }) {
  const loc = useLocation();
  const [badges, setBadges] = useState<{ openTickets: number; pendingPartners: number }>({ openTickets: 0, pendingPartners: 0 });
  useEffect(() => {
    const load = () => api('/admin/dashboard').then((d) => setBadges({ openTickets: d.openTickets, pendingPartners: d.pendingPartners })).catch(() => {});
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, []);
  const badgeFor = (to: string) => (to === '/support' ? badges.openTickets : to === '/partners' ? badges.pendingPartners : 0);

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-logo">MS</div>
          <div>
            <b>My Soko</b>
            <small>Admin console</small>
          </div>
        </div>
        {NAV.map((g) => {
          const items = g.items.filter((i) => !i.roles || i.roles.includes(me.role));
          if (!items.length) return null;
          return (
            <div key={g.group}>
              <div className="nav-group">{g.group}</div>
              {items.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.to === '/'} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                  {i.icon} {i.label}
                  {badgeFor(i.to) > 0 && <span className="nav-badge">{badgeFor(i.to)}</span>}
                </NavLink>
              ))}
            </div>
          );
        })}
        <div className="sidebar-foot">
          <div style={{ fontWeight: 600, color: '#fff' }}>{me.name || me.email}</div>
          <div style={{ color: '#a89c92', fontSize: 12, marginBottom: 10 }}>{me.email} · {me.role}</div>
          <button className="btn sm" style={{ background: 'transparent', color: '#e9e1da', borderColor: '#3a322d' }} onClick={onLogout}>
            <LogOut size={14} /> Log out
          </button>
        </div>
      </aside>
      <main className="main">
        <AnimatePresence mode="wait">
          <motion.div key={loc.pathname} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}>
            <Routes location={loc}>
              <Route path="/" element={<Dashboard />} />
              <Route path="/orders" element={<OrdersPage />} />
              <Route path="/subscriptions" element={<SubscriptionsPage />} />
              <Route path="/support" element={<SupportPage me={me} />} />
              <Route path="/payments" element={<PaymentsPage />} />
              <Route path="/users" element={<UsersPage />} />
              <Route path="/partners" element={<PartnersPage />} />
              <Route path="/billing" element={<BillingPage />} />
              <Route path="/riders" element={<RidersPage />} />
              <Route path="/live-map" element={<Suspense fallback={<div className="skeleton" style={{ height: 480 }} />}><LiveMapPage /></Suspense>} />
              <Route path="/plans-commission" element={<PlansPage />} />
              <Route path="/menu" element={<CrudPage cfg={menuCfg} />} />
              <Route path="/plans" element={<CrudPage cfg={plansCfg} />} />
              <Route path="/categories" element={<CrudPage cfg={categoriesCfg} />} />
              <Route path="/recipes" element={<RecipesPage />} />
              <Route path="/coupons" element={<CrudPage cfg={couponsCfg} />} />
              <Route path="/banners" element={<CrudPage cfg={bannersCfg} />} />
              <Route path="/stories" element={<CrudPage cfg={storiesCfg} />} />
              {me.role === 'super' && <Route path="/app-settings" element={<AppSettings />} />}
              {me.role === 'super' && <Route path="/admins" element={<AdminsPage me={me} />} />}
              {me.role === 'super' && <Route path="/audit" element={<AuditPage />} />}
              <Route path="*" element={<Navigate to="/" />} />
            </Routes>
          </motion.div>
        </AnimatePresence>
      </main>
    </div>
  );
}

export default function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);

  useEffect(() => {
    if (!tokens.get()) return setMe(null);
    api<Me>('/admin/me').then(setMe).catch(() => setMe(null));
    const onLogout = () => setMe(null);
    window.addEventListener('mysoko:logout', onLogout);
    return () => window.removeEventListener('mysoko:logout', onLogout);
  }, []);

  const logout = async () => {
    try { await api('/admin/logout', { method: 'POST' }); } catch { /* session may already be gone */ }
    tokens.set(null);
    setMe(null);
  };

  if (me === undefined) return <div className="login-wrap"><div className="skeleton" style={{ width: 300, height: 200 }} /></div>;
  return (
    <ToastProvider>
      <BrowserRouter>{me ? <Shell me={me} onLogout={logout} /> : <Login onDone={setMe} />}</BrowserRouter>
    </ToastProvider>
  );
}

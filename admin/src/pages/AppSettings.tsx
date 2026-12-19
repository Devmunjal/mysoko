import { motion, Reorder } from 'motion/react';
import { GripVertical, Loader2, RotateCcw, Save, Search, Home, ShoppingBag, User, Code2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { ColorInput, Field, ImageInput, PageHead, Tabs, Toggle, fadeUp, useToast } from '../components/ui';

type App = 'user' | 'partner' | 'rider';

const FEATURE_LABELS: Record<string, string> = {
  tiffin: 'Tiffin subscriptions', restaurants: 'Restaurants', recipes: 'Recipes & cook at home', stories: 'Stories', marketplace: 'Local marketplace',
  supportChat: 'In-app support chat', cod: 'Cash on delivery', onlinePayment: 'Online payment (Razorpay)', liveTracking: 'Live order tracking',
};
const SECTION_LABELS: Record<string, string> = {
  stories: 'Stories', banners: 'Banners', categories: 'Categories', tiffin: 'Tiffin plans', restaurants: 'Restaurants', recipes: 'Recipes', stores: 'Local stores', stats: 'Stats', orders: 'Live orders',
};
const ALL_SECTIONS: Record<App, string[]> = {
  user: ['stories', 'banners', 'categories', 'tiffin', 'restaurants', 'recipes', 'stores'],
  partner: ['banners', 'stats', 'orders'],
  rider: ['orders'],
};
const COLOR_KEYS: [string, string][] = [
  ['primary', 'Primary'], ['secondary', 'Secondary'], ['accent', 'Accent'], ['background', 'Background'], ['surface', 'Cards'],
  ['text', 'Text'], ['muted', 'Muted text'], ['success', 'Success'], ['danger', 'Danger'],
];
const PRESETS: { name: string; theme: Record<string, string> }[] = [
  { name: 'Masala', theme: { primary: '#FF6B35', secondary: '#2EC4B6', accent: '#FFB703', background: '#FFF8F2', surface: '#FFFFFF', text: '#1F1A17', muted: '#8C8279' } },
  { name: 'Haldi', theme: { primary: '#E9A100', secondary: '#3A7D44', accent: '#D1495B', background: '#FFFBEF', surface: '#FFFFFF', text: '#2B2416', muted: '#8A7F69' } },
  { name: 'Pudina', theme: { primary: '#2E7D5B', secondary: '#F2A541', accent: '#E76F51', background: '#F3FAF6', surface: '#FFFFFF', text: '#14261D', muted: '#6E8579' } },
  { name: 'Jamun', theme: { primary: '#7B2CBF', secondary: '#FF7AA2', accent: '#FFC857', background: '#F8F4FF', surface: '#FFFFFF', text: '#1E1431', muted: '#857A99' } },
  { name: 'Raat', theme: { primary: '#FF8A4C', secondary: '#4ED1C5', accent: '#FFC93C', background: '#14110F', surface: '#221D1A', text: '#F5EFEA', muted: '#A1968D' } },
];

function PhonePreview({ cfg, app }: { cfg: any; app: App }) {
  const t = cfg.theme;
  const r = Number(t.radius) || 16;
  const sections: string[] = cfg.home?.sections || [];
  return (
    <div className="phone">
      <div className="phone-screen" style={{ background: t.background, color: t.text }}>
        {cfg.maintenance?.enabled ? (
          <div style={{ margin: 'auto', textAlign: 'center', padding: 24 }}>
            <div style={{ fontSize: 44 }}>🛠️</div>
            <b>{cfg.appName}</b>
            <p style={{ color: t.muted, fontSize: 13 }}>{cfg.maintenance.message}</p>
          </div>
        ) : <>
          <div style={{ padding: '30px 16px 12px', background: `linear-gradient(160deg, ${t.primary}, ${t.accent})`, color: '#fff', borderRadius: `0 0 ${r + 8}px ${r + 8}px` }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ width: 30, height: 30, borderRadius: 10, background: '#fff', overflow: 'hidden', display: 'grid', placeItems: 'center', color: t.primary, fontWeight: 800, fontSize: 12 }}>
                {cfg.logoUrl ? <img src={cfg.logoUrl} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : 'MS'}
              </div>
              <div style={{ lineHeight: 1.1 }}><b style={{ fontSize: 14 }}>{cfg.appName}</b><div style={{ fontSize: 10, opacity: 0.85 }}>{cfg.tagline}</div></div>
            </div>
            <div style={{ fontSize: 17, fontWeight: 800, margin: '12px 0 8px' }}>{cfg.home?.greeting}</div>
            {app === 'user' && <div style={{ background: '#fff', color: t.muted, borderRadius: r, padding: '8px 10px', fontSize: 11, display: 'flex', gap: 6, alignItems: 'center' }}><Search size={12} />{cfg.home?.searchHint}</div>}
          </div>
          <div style={{ flex: 1, overflow: 'hidden', padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {sections.slice(0, 5).map((s) => (
              <motion.div layout key={s}>
                <div style={{ fontSize: 11, fontWeight: 700, marginBottom: 5 }}>{SECTION_LABELS[s]}</div>
                {s === 'stories' ? (
                  <div style={{ display: 'flex', gap: 8 }}>{[t.primary, t.secondary, t.accent, t.danger].map((c, i) => <div key={i} style={{ width: 34, height: 34, borderRadius: '50%', border: `2px solid ${c}`, background: t.surface }} />)}</div>
                ) : s === 'banners' ? (
                  <div style={{ height: 54, borderRadius: r, background: `linear-gradient(120deg, ${t.primary}, ${t.secondary})` }} />
                ) : s === 'categories' ? (
                  <div style={{ display: 'flex', gap: 6 }}>{['🍛', '🍕', '🥟', '🥞', '🍳'].map((e) => <div key={e} style={{ width: 38, height: 38, borderRadius: r * 0.7, background: t.surface, display: 'grid', placeItems: 'center', fontSize: 16 }}>{e}</div>)}</div>
                ) : (
                  <div style={{ display: 'flex', gap: 8 }}>{[0, 1].map((i) => <div key={i} style={{ flex: 1, height: 46, borderRadius: r, background: t.surface, boxShadow: '0 2px 8px rgba(0,0,0,.06)', padding: 6 }}><div style={{ height: 6, width: '60%', background: t.text, opacity: 0.7, borderRadius: 3 }} /><div style={{ height: 5, width: '40%', background: t.muted, borderRadius: 3, marginTop: 5 }} /><div style={{ height: 12, width: 34, background: t.primary, borderRadius: 6, marginTop: 6 }} /></div>)}</div>
                )}
              </motion.div>
            ))}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-around', padding: '10px 0 16px', background: t.surface, borderTop: '1px solid rgba(0,0,0,.06)' }}>
            {[Home, ShoppingBag, User].map((I, i) => <I key={i} size={18} color={i === 0 ? t.primary : t.muted} />)}
          </div>
        </>}
      </div>
    </div>
  );
}

export default function AppSettings() {
  const toast = useToast();
  const [app, setApp] = useState<App>('user');
  const [cfg, setCfg] = useState<any | null>(null);
  const [orig, setOrig] = useState('');
  const [busy, setBusy] = useState(false);
  const [raw, setRaw] = useState<string | null>(null);

  useEffect(() => {
    setCfg(null);
    api(`/admin/config/${app}`).then((d) => { setCfg(d.config); setOrig(JSON.stringify(d.config)); });
  }, [app]);

  const set = (path: string, v: any) => {
    setCfg((c: any) => {
      const next = structuredClone(c);
      const keys = path.split('.');
      let o = next;
      keys.slice(0, -1).forEach((k) => { o[k] ??= {}; o = o[k]; });
      o[keys[keys.length - 1]] = v;
      return next;
    });
  };
  const dirty = cfg && JSON.stringify(cfg) !== orig;

  const save = async () => {
    setBusy(true);
    try {
      let body = cfg;
      if (raw !== null) body = JSON.parse(raw);
      const d = await api(`/admin/config/${app}`, { method: 'PUT', body });
      setCfg(d.config); setOrig(JSON.stringify(d.config)); setRaw(null);
      toast('Published! Apps pick this up on next open / refresh.');
    } catch (e: any) { toast(e instanceof SyntaxError ? 'Invalid JSON' : e.message, true); } finally { setBusy(false); }
  };

  if (!cfg) return <div className="skeleton" style={{ height: 500 }} />;
  const sections: string[] = cfg.home?.sections || [];

  return (
    <>
      <PageHead title="App look & features" sub="Change logos, colours, features and home layout of each app — live, without an app update.">
        <Tabs id="app" value={app} onChange={setApp} options={[{ value: 'user', label: '📱 Customer app' }, { value: 'partner', label: '🏪 Partner app & web' }, { value: 'rider', label: '🛵 Rider app' }]} />
        <button className="btn" disabled={!dirty} onClick={() => { setCfg(JSON.parse(orig)); setRaw(null); }}><RotateCcw size={15} /> Discard</button>
        <button className="btn primary" disabled={(!dirty && raw === null) || busy} onClick={save}>{busy ? <Loader2 size={15} className="spin" /> : <Save size={15} />} Publish</button>
      </PageHead>

      <div style={{ display: 'flex', gap: 24, alignItems: 'flex-start' }}>
        <div className="grow" style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
          <motion.div className="card" {...fadeUp(0)}>
            <h3>Branding</h3>
            <div className="form-grid">
              <Field label="App name"><input className="input" value={cfg.appName} onChange={(e) => set('appName', e.target.value)} /></Field>
              <Field label="Tagline"><input className="input" value={cfg.tagline} onChange={(e) => set('tagline', e.target.value)} /></Field>
              <Field label="Logo" hint="Square PNG, 512×512 recommended"><ImageInput value={cfg.logoUrl} onChange={(v) => set('logoUrl', v)} /></Field>
              <Field label="Splash image" hint="Shown while the app loads"><ImageInput value={cfg.splashUrl} onChange={(v) => set('splashUrl', v)} /></Field>
              <Field label="Home greeting"><input className="input" value={cfg.home?.greeting || ''} onChange={(e) => set('home.greeting', e.target.value)} /></Field>
              <Field label="Search hint"><input className="input" value={cfg.home?.searchHint || ''} onChange={(e) => set('home.searchHint', e.target.value)} /></Field>
            </div>
          </motion.div>

          <motion.div className="card" {...fadeUp(1)}>
            <h3>Theme</h3>
            <div className="row" style={{ marginBottom: 14 }}>
              {PRESETS.map((p) => (
                <motion.button key={p.name} className="btn sm" onClick={() => set('theme', { ...cfg.theme, ...p.theme, mode: p.name === 'Raat' ? 'dark' : 'light' })}>
                  <span style={{ display: 'flex' }}>{[p.theme.primary, p.theme.secondary, p.theme.accent].map((c) => <span key={c} style={{ width: 12, height: 12, borderRadius: 6, background: c, marginLeft: -3, border: '2px solid #fff' }} />)}</span>
                  {p.name}
                </motion.button>
              ))}
            </div>
            <div className="form-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
              {COLOR_KEYS.map(([k, label]) => <Field key={k} label={label}><ColorInput value={cfg.theme[k] || ''} onChange={(v) => set(`theme.${k}`, v)} /></Field>)}
              <Field label={`Corner radius · ${cfg.theme.radius}px`}><input type="range" min={4} max={28} value={cfg.theme.radius} onChange={(e) => set('theme.radius', Number(e.target.value))} /></Field>
              <Field label={`Text size · ${cfg.theme.fontScale ?? 1}×`}><input type="range" min={0.9} max={1.2} step={0.05} value={cfg.theme.fontScale ?? 1} onChange={(e) => set('theme.fontScale', Number(e.target.value))} /></Field>
              <Field label="Mode"><select className="input" value={cfg.theme.mode} onChange={(e) => set('theme.mode', e.target.value)}><option value="light">Light</option><option value="dark">Dark</option></select></Field>
            </div>
          </motion.div>

          <motion.div className="card" {...fadeUp(2)}>
            <h3>Features</h3>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10 }}>
              {Object.keys(FEATURE_LABELS).map((k) => (
                <label key={k} className="row" style={{ padding: '10px 12px', border: '1px solid var(--line)', borderRadius: 12, flexWrap: 'nowrap' }}>
                  <span className="grow small" style={{ fontWeight: 600 }}>{FEATURE_LABELS[k]}</span>
                  <Toggle on={!!cfg.features?.[k]} onChange={(v) => set(`features.${k}`, v)} />
                </label>
              ))}
            </div>
          </motion.div>

          <motion.div className="card" {...fadeUp(3)}>
            <h3>Home screen layout <span className="muted small">— drag to reorder</span></h3>
            <Reorder.Group axis="y" values={sections} onReorder={(v) => set('home.sections', v)} style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {sections.map((s) => (
                <Reorder.Item key={s} value={s} style={{ background: '#fff', border: '1px solid var(--line)', borderRadius: 12, padding: '10px 12px', display: 'flex', alignItems: 'center', gap: 10, cursor: 'grab' }} whileDrag={{ scale: 1.02, boxShadow: '0 10px 30px rgba(0,0,0,.12)' }}>
                  <GripVertical size={16} className="muted" /><b className="grow small">{SECTION_LABELS[s] || s}</b>
                  <Toggle on onChange={() => set('home.sections', sections.filter((x) => x !== s))} />
                </Reorder.Item>
              ))}
            </Reorder.Group>
            <div className="row" style={{ marginTop: 10 }}>
              {ALL_SECTIONS[app].filter((s) => !sections.includes(s)).map((s) => <button key={s} className="btn sm" onClick={() => set('home.sections', [...sections, s])}>+ {SECTION_LABELS[s]}</button>)}
            </div>
          </motion.div>

          {app === 'user' && (
            <motion.div className="card" {...fadeUp(4)}>
              <h3>Customer fees</h3>
              <p className="muted small" style={{ marginTop: -6 }}>Delivery fee by cart value. The highest slab the cart reaches applies (set a slab's fee to 0 for free delivery).</p>
              <div className="form-grid">
                {(cfg.delivery?.slabs ?? []).map((sl: any, i: number) => (
                  <Field key={i} label={`Slab ${i + 1} · cart from (₹) → fee (₹)`}>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input className="input" type="number" min={0} value={sl.minPaise / 100} onChange={(e) => set(`delivery.slabs.${i}.minPaise`, Math.round(Number(e.target.value) * 100))} />
                      <input className="input" type="number" min={0} value={sl.feePaise / 100} onChange={(e) => set(`delivery.slabs.${i}.feePaise`, Math.round(Number(e.target.value) * 100))} />
                      <button className="btn ghost" onClick={() => set('delivery.slabs', cfg.delivery.slabs.filter((_: any, j: number) => j !== i))}>✕</button>
                    </div>
                  </Field>
                ))}
                <Field label="Add slab"><button className="btn ghost" onClick={() => set('delivery.slabs', [...(cfg.delivery?.slabs ?? []), { minPaise: 0, feePaise: 0 }])}>+ Add slab</button></Field>
                <Field label="Platform fee per order (₹)"><input className="input" type="number" min={0} value={(cfg.delivery?.platformFeePaise ?? 0) / 100} onChange={(e) => set('delivery.platformFeePaise', Math.round(Number(e.target.value) * 100))} /></Field>
                <Field label="No platform fee from cart value (₹)" hint="0 = always charge"><input className="input" type="number" min={0} value={(cfg.delivery?.platformFeeFreeAbovePaise ?? 0) / 100} onChange={(e) => set('delivery.platformFeeFreeAbovePaise', Math.round(Number(e.target.value) * 100))} /></Field>
                <Field label="GST on food (%)" hint="Added to the bill as its own line"><input className="input" type="number" min={0} max={28} step="0.5" value={cfg.delivery?.foodGstPct ?? 5} onChange={(e) => set('delivery.foodGstPct', Number(e.target.value))} /></Field>
                <Field label="Service cities" full hint="Comma separated"><input className="input" value={(cfg.delivery?.cities || []).join(', ')} onChange={(e) => set('delivery.cities', e.target.value.split(',').map((x) => x.trim()).filter(Boolean))} /></Field>
              </div>
            </motion.div>
          )}

          {app === 'user' && (
            <motion.div className="card" {...fadeUp(4)}>
              <h3>Tiffin pass rules</h3>
              <div className="form-grid">
                <Field label="Delivery per meal (₹)" hint="Added to the pass price"><input className="input" type="number" min={0} value={(cfg.tiffin?.deliveryPerMealPaise ?? 1500) / 100} onChange={(e) => set('tiffin.deliveryPerMealPaise', Math.round(Number(e.target.value) * 100))} /></Field>
                <Field label="Max break days per pass" hint="Skip + pause days together"><input className="input" type="number" min={0} value={cfg.tiffin?.maxBreakDays ?? 15} onChange={(e) => set('tiffin.maxBreakDays', Number(e.target.value))} /></Field>
                {(cfg.tiffin?.longPassOffers ?? []).map((o: any, i: number) => (
                  <Field key={'o' + i} label={`Long-pass offer ${i + 1} · from (days) → % off`} hint="Off the kitchen's price (kitchen-funded)">
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input className="input" type="number" min={1} value={o.minDays} onChange={(e) => set(`tiffin.longPassOffers.${i}.minDays`, Number(e.target.value))} />
                      <input className="input" type="number" min={0} max={50} step="0.5" value={o.pct} onChange={(e) => set(`tiffin.longPassOffers.${i}.pct`, Number(e.target.value))} />
                      <button className="btn ghost" onClick={() => set('tiffin.longPassOffers', cfg.tiffin.longPassOffers.filter((_: any, j: number) => j !== i))}>✕</button>
                    </div>
                  </Field>
                ))}
                <Field label="Add long-pass offer"><button className="btn ghost" onClick={() => set('tiffin.longPassOffers', [...(cfg.tiffin?.longPassOffers ?? []), { minDays: 30, pct: 5 }])}>+ Add offer</button></Field>
                <Field label="Cancellation fee %" hint="Taken from the refund of unused meals"><input className="input" type="number" min={0} max={50} step="0.5" value={cfg.tiffin?.cancelFeePct ?? 5} onChange={(e) => set('tiffin.cancelFeePct', Number(e.target.value))} /></Field>
                <Field label="Allow cash on delivery" hint="Off = passes are prepaid online"><div><Toggle on={!!cfg.tiffin?.allowCod} onChange={(v) => set('tiffin.allowCod', v)} /></div></Field>
                {(['breakfast', 'lunch', 'dinner'] as const).map((sl) => (
                  <Field key={sl} label={`${sl[0].toUpperCase() + sl.slice(1)} cutoff`} hint={sl === 'breakfast' ? 'The evening before' : 'Same day — skip/pause/cancel until then'}>
                    <input className="input" type="time" value={cfg.tiffin?.cutoffs?.[sl] ?? ''} onChange={(e) => set(`tiffin.cutoffs.${sl}`, e.target.value)} />
                  </Field>
                ))}
              </div>
            </motion.div>
          )}

          {app === 'user' && (
            <motion.div className="card" {...fadeUp(4)}>
              <h3>Referrals</h3>
              <p className="muted small" style={{ marginTop: -6 }}>Both people get a personal coupon when the new customer's first order is delivered. First-order and other offers: Coupons page (you can target phone numbers, cities or customers inactive for N days).</p>
              <div className="form-grid">
                <Field label="Referrals on"><div><Toggle on={cfg.referral?.enabled !== false} onChange={(v) => set('referral.enabled', v)} /></div></Field>
                <Field label="Reward to inviter (₹)"><input className="input" type="number" min={0} value={(cfg.referral?.referrerRewardPaise ?? 3000) / 100} onChange={(e) => set('referral.referrerRewardPaise', Math.round(Number(e.target.value) * 100))} /></Field>
                <Field label="Reward to friend (₹)"><input className="input" type="number" min={0} value={(cfg.referral?.friendRewardPaise ?? 3000) / 100} onChange={(e) => set('referral.friendRewardPaise', Math.round(Number(e.target.value) * 100))} /></Field>
                <Field label="Reward usable on orders from (₹)"><input className="input" type="number" min={0} value={(cfg.referral?.minOrderPaise ?? 14900) / 100} onChange={(e) => set('referral.minOrderPaise', Math.round(Number(e.target.value) * 100))} /></Field>
                <Field label="Reward valid for (days)"><input className="input" type="number" min={1} value={cfg.referral?.validDays ?? 30} onChange={(e) => set('referral.validDays', Number(e.target.value))} /></Field>
                <Field label="Max friends per person per 30 days" hint="Stops abuse"><input className="input" type="number" min={0} value={cfg.referral?.maxPerMonth ?? 20} onChange={(e) => set('referral.maxPerMonth', Number(e.target.value))} /></Field>
              </div>
            </motion.div>
          )}

          {app === 'rider' && (
            <motion.div className="card" {...fadeUp(4)}>
              <h3>Rider pay</h3>
              <div className="form-grid">
                <Field label="Base pay per order (₹)"><input className="input" type="number" min={0} value={(cfg.rider?.basePayPaise ?? 2500) / 100} onChange={(e) => set('rider.basePayPaise', Math.round(Number(e.target.value) * 100))} /></Field>
                <Field label="Base covers up to (km)"><input className="input" type="number" min={0} step="0.5" value={cfg.rider?.baseKm ?? 3} onChange={(e) => set('rider.baseKm', Number(e.target.value))} /></Field>
                <Field label="Each extra km (₹)" hint="Road distance ≈ 1.3 × straight line"><input className="input" type="number" min={0} value={(cfg.rider?.perKmPaise ?? 600) / 100} onChange={(e) => set('rider.perKmPaise', Math.round(Number(e.target.value) * 100))} /></Field>
                <Field label="Peak bonus per order (₹)"><input className="input" type="number" min={0} value={(cfg.rider?.peakBonusPaise ?? 500) / 100} onChange={(e) => set('rider.peakBonusPaise', Math.round(Number(e.target.value) * 100))} /></Field>
                <Field label="Peak hours (from – to, 24h)">
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input className="input" type="number" min={0} max={24} value={cfg.rider?.peakStartHour ?? 19} onChange={(e) => set('rider.peakStartHour', Number(e.target.value))} />
                    <input className="input" type="number" min={0} max={24} value={cfg.rider?.peakEndHour ?? 22} onChange={(e) => set('rider.peakEndHour', Number(e.target.value))} />
                  </div>
                </Field>
                <Field label="Daily target (orders) → bonus (₹)">
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input className="input" type="number" min={0} value={cfg.rider?.dailyTarget ?? 15} onChange={(e) => set('rider.dailyTarget', Number(e.target.value))} />
                    <input className="input" type="number" min={0} value={(cfg.rider?.dailyBonusPaise ?? 5000) / 100} onChange={(e) => set('rider.dailyBonusPaise', Math.round(Number(e.target.value) * 100))} />
                  </div>
                </Field>
                <Field label="Tiffin batch: pickup (₹) + per drop (₹)">
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input className="input" type="number" min={0} value={(cfg.rider?.tiffinPickupPaise ?? 2000) / 100} onChange={(e) => set('rider.tiffinPickupPaise', Math.round(Number(e.target.value) * 100))} />
                    <input className="input" type="number" min={0} value={(cfg.rider?.tiffinDropPaise ?? 1000) / 100} onChange={(e) => set('rider.tiffinDropPaise', Math.round(Number(e.target.value) * 100))} />
                  </div>
                </Field>
                <Field label="Max tiffins per batch"><input className="input" type="number" min={1} max={50} value={cfg.rider?.maxBatchDrops ?? 15} onChange={(e) => set('rider.maxBatchDrops', Number(e.target.value))} /></Field>
                <Field label="COD cash limit (₹)" hint="Above this, no new cash orders until deposited. 0 = off"><input className="input" type="number" min={0} value={(cfg.rider?.codCashLimitPaise ?? 200000) / 100} onChange={(e) => set('rider.codCashLimitPaise', Math.round(Number(e.target.value) * 100))} /></Field>
                <Field label="Max jobs at a time" hint="Orders + tiffin batches"><input className="input" type="number" min={1} max={10} value={cfg.rider?.maxActiveOrders ?? 3} onChange={(e) => set('rider.maxActiveOrders', Number(e.target.value))} /></Field>
                <Field label="Location update every (sec)" hint="Lower = smoother map, more battery"><input className="input" type="number" min={5} max={120} value={cfg.rider?.locationIntervalSec ?? 10} onChange={(e) => set('rider.locationIntervalSec', Number(e.target.value))} /></Field>
              </div>
            </motion.div>
          )}

          {app === 'rider' && (
            <motion.div className="card" {...fadeUp(4)}>
              <h3>City-wise rider pay</h3>
              <p className="muted small" style={{ marginTop: -6 }}>Orders and tiffin batches use the pay of the city they are picked up in. Leave a box empty to use the default above. Cities not listed use the defaults.</p>
              <div className="table-wrap"><table>
                <thead><tr><th>City</th><th>Base pay (₹)</th><th>Base covers (km)</th><th>Each extra km (₹)</th><th>Peak bonus (₹)</th><th>Tiffin pickup (₹)</th><th>Tiffin per drop (₹)</th><th /></tr></thead>
                <tbody>
                  {(cfg.rider?.cityPay ?? []).map((row: any, i: number) => {
                    const money = (key: string) => (
                      <input className="input" type="number" min={0} placeholder={String((cfg.rider?.[key] ?? 0) / 100)} value={row[key] === undefined || row[key] === null ? '' : row[key] / 100}
                        onChange={(e) => set(`rider.cityPay.${i}.${key}`, e.target.value === '' ? undefined : Math.round(Number(e.target.value) * 100))} />
                    );
                    return (
                      <tr key={i}>
                        <td><input className="input" value={row.city ?? ''} placeholder="Hisar" onChange={(e) => set(`rider.cityPay.${i}.city`, e.target.value)} /></td>
                        <td>{money('basePayPaise')}</td>
                        <td><input className="input" type="number" min={0} step="0.5" placeholder={String(cfg.rider?.baseKm ?? 3)} value={row.baseKm ?? ''} onChange={(e) => set(`rider.cityPay.${i}.baseKm`, e.target.value === '' ? undefined : Number(e.target.value))} /></td>
                        <td>{money('perKmPaise')}</td>
                        <td>{money('peakBonusPaise')}</td>
                        <td>{money('tiffinPickupPaise')}</td>
                        <td>{money('tiffinDropPaise')}</td>
                        <td><button className="btn ghost" onClick={() => set('rider.cityPay', cfg.rider.cityPay.filter((_: any, j: number) => j !== i))}>✕</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table></div>
              <button className="btn" style={{ marginTop: 10 }} onClick={() => set('rider.cityPay', [...(cfg.rider?.cityPay ?? []), { city: '' }])}>+ Add city</button>
            </motion.div>
          )}

          {app === 'partner' && (
            <motion.div className="card" {...fadeUp(4)}>
              <h3>Partner plans</h3>
              <p className="muted small" style={{ marginTop: -6 }}>Standard is the default. Pro is for partners with enough monthly orders; an unpaid Pro partner is charged the Standard rate. Rates are saved on each order when it's placed.</p>
              <div className="form-grid">
                <Field label="Standard · commission %" hint="Delivery included, no fee"><input className="input" type="number" step="0.5" min={0} max={50} value={cfg.billing?.standardCommissionPct ?? 15} onChange={(e) => set('billing.standardCommissionPct', Number(e.target.value))} /></Field>
                <Field label="Pro · monthly fee (₹)"><input className="input" type="number" min={0} value={(cfg.billing?.proFeePaise ?? 250000) / 100} onChange={(e) => set('billing.proFeePaise', Math.round(Number(e.target.value) * 100))} /></Field>
                <Field label="Pro · commission %"><input className="input" type="number" step="0.5" min={0} max={50} value={cfg.billing?.proCommissionPct ?? 10} onChange={(e) => set('billing.proCommissionPct', Number(e.target.value))} /></Field>
                <Field label="Pro · min delivered orders last month" hint="2 months below this → back to Standard"><input className="input" type="number" min={0} value={cfg.billing?.proMinOrders ?? 200} onChange={(e) => set('billing.proMinOrders', Number(e.target.value))} /></Field>
                <Field label="Tiffin commission %" hint="On every tiffin meal, any plan"><input className="input" type="number" step="0.5" min={0} max={50} value={cfg.billing?.tiffinCommissionPct ?? 12} onChange={(e) => set('billing.tiffinCommissionPct', Number(e.target.value))} /></Field>
                <Field label="Plan switch allowed every (days)"><input className="input" type="number" min={0} value={cfg.billing?.switchEveryDays ?? 30} onChange={(e) => set('billing.switchEveryDays', Number(e.target.value))} /></Field>
                <Field label="Block Pro partners with unpaid fee" hint="Off (recommended): they just pay 15% until they pay"><div><Toggle on={!!cfg.billing?.autoBlock} onChange={(v) => set('billing.autoBlock', v)} /></div></Field>
                <Field label="Grace days after due date"><input className="input" type="number" min={0} value={cfg.billing?.graceDays ?? 3} onChange={(e) => set('billing.graceDays', Number(e.target.value))} /></Field>
              </div>
            </motion.div>
          )}

          <motion.div className="card" {...fadeUp(5)}>
            <h3>Support & maintenance</h3>
            <div className="form-grid">
              <Field label="Support phone"><input className="input" value={cfg.support?.phone || ''} onChange={(e) => set('support.phone', e.target.value)} /></Field>
              <Field label="WhatsApp"><input className="input" value={cfg.support?.whatsapp || ''} onChange={(e) => set('support.whatsapp', e.target.value)} /></Field>
              <Field label="Email"><input className="input" value={cfg.support?.email || ''} onChange={(e) => set('support.email', e.target.value)} /></Field>
              <Field label="Minimum app version" hint="Older versions are asked to update"><input className="input" value={cfg.minVersion || ''} onChange={(e) => set('minVersion', e.target.value)} /></Field>
              <Field label="Maintenance mode" hint="Shows a friendly screen & pauses ordering"><div><Toggle on={!!cfg.maintenance?.enabled} onChange={(v) => set('maintenance.enabled', v)} /></div></Field>
              <Field label="Maintenance message"><input className="input" value={cfg.maintenance?.message || ''} onChange={(e) => set('maintenance.message', e.target.value)} /></Field>
            </div>
          </motion.div>

          <motion.div className="card" {...fadeUp(6)}>
            <div className="row"><h3 className="grow" style={{ margin: 0 }}><Code2 size={15} /> Advanced: raw JSON</h3>
              <button className="btn sm" onClick={() => setRaw(raw === null ? JSON.stringify(cfg, null, 2) : null)}>{raw === null ? 'Edit JSON' : 'Back to form'}</button></div>
            {raw !== null && <textarea className="input mono" style={{ minHeight: 360, marginTop: 12 }} value={raw} onChange={(e) => setRaw(e.target.value)} />}
          </motion.div>
        </div>
        <PhonePreview cfg={cfg} app={app} />
      </div>
    </>
  );
}

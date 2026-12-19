import { AnimatePresence, motion } from 'motion/react';
import { BellRing, Check, ChefHat, PackageCheck, Bike, X, MapPin, IndianRupee, Users, ShoppingBag } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, fmtDate, fmtTime, rupees } from '../api';
import { Badge, Drawer, Field, PageHead, SkeletonRows, Tabs, fadeUp, useToast } from '../components/ui';

const COLUMNS = [
  { key: 'placed', label: 'New', color: 'var(--primary)' },
  { key: 'accepted', label: 'Accepted', color: '#2ec4b6' },
  { key: 'preparing', label: 'Preparing', color: '#ffb703' },
  { key: 'ready', label: 'Ready', color: '#7b2cbf' },
  { key: 'out_for_delivery', label: 'On the way', color: '#2bb673' },
];
const NEXT: Record<string, { status: string; label: string; icon: any }> = {
  accepted: { status: 'preparing', label: 'Start preparing', icon: ChefHat },
  preparing: { status: 'ready', label: 'Mark ready', icon: PackageCheck },
  ready: { status: 'out_for_delivery', label: 'Send for delivery', icon: Bike },
  out_for_delivery: { status: 'delivered', label: 'Delivered', icon: Check },
};

function beep() {
  try {
    const ctx = new AudioContext();
    [0, 0.25, 0.5].forEach((t) => {
      const o = ctx.createOscillator(); const g = ctx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.25, ctx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.2);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.2);
    });
  } catch { /* audio blocked until user interacts */ }
}

export default function LiveOrders() {
  const toast = useToast();
  const [orders, setOrders] = useState<any[] | null>(null);
  const [stats, setStats] = useState<any>(null);
  const [rider, setRider] = useState<any | null>(null);
  const seen = useRef<Set<number> | null>(null);

  const load = useCallback(async () => {
    try {
      const [o, s] = await Promise.all([api('/partner/orders?status=active'), api('/partner/stats')]);
      const newOnes = o.filter((x: any) => x.status === 'placed' && seen.current && !seen.current.has(x.id));
      if (newOnes.length) { beep(); toast(`🔔 ${newOnes.length} new order${newOnes.length > 1 ? 's' : ''}!`); }
      seen.current = new Set(o.map((x: any) => x.id));
      setOrders(o); setStats(s);
    } catch (e: any) { toast(e.message, true); }
  }, [toast]);
  useEffect(() => { load(); const t = setInterval(load, 8000); return () => clearInterval(t); }, [load]);

  const move = async (o: any, status: string, extra: any = {}) => {
    setOrders((os) => os!.map((x) => (x.id === o.id ? { ...x, status } : x)).filter((x) => !['delivered', 'rejected', 'cancelled'].includes(x.status)));
    try { await api(`/partner/orders/${o.id}/status`, { body: { status, ...extra } }); load(); } catch (e: any) { toast(e.message, true); load(); }
  };

  return (
    <>
      <PageHead title="Live orders" sub="New orders ring a bell. Refreshes automatically." />
      {stats && (
        <div className="grid g4" style={{ marginBottom: 18 }}>
          {[[<ShoppingBag size={16} />, 'Orders today', stats.todayOrders], [<IndianRupee size={16} />, 'Delivered sales today', rupees(stats.todayRevenuePaise)], [<BellRing size={16} />, 'Waiting to accept', stats.pendingOrders], [<Users size={16} />, 'Tiffin subscribers', stats.activeSubscribers]].map(([icon, label, value], i) => (
            <motion.div key={i} className="card stat" {...fadeUp(i)}><div className="label"><span className="icon">{icon}</span>{label}</div><div className="value">{value}</div></motion.div>
          ))}
        </div>
      )}
      {orders === null ? <SkeletonRows /> : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(190px, 1fr))', gap: 12, overflowX: 'auto', alignItems: 'start' }}>
          {COLUMNS.map((c) => {
            const list = orders.filter((o) => o.status === c.key);
            return (
              <div key={c.key} style={{ background: '#f4efea', borderRadius: 16, padding: 10, minHeight: 300 }}>
                <div className="row" style={{ padding: '4px 6px 10px' }}><span className="dot" style={{ color: c.color }} /><b className="grow small">{c.label}</b><span className="badge">{list.length}</span></div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <AnimatePresence>
                    {list.map((o) => (
                      <motion.div layout key={o.id} className="card" style={{ padding: 14, borderTop: `3px solid ${c.color}` }}
                        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                        <div className="row"><b className="mono grow">{o.code}</b><span className="muted small">{fmtTime(o.created_at)}</span></div>
                        <div style={{ margin: '8px 0', fontSize: 14 }}>{o.items.map((it: any, i: number) => <div key={i}>{it.qty} × {it.name}</div>)}</div>
                        {o.notes && <div className="badge warn" style={{ whiteSpace: 'normal', marginBottom: 6 }}>📝 {o.notes}</div>}
                        <div className="muted small"><MapPin size={11} /> {o.address.line1}, {o.address.city}</div>
                        <div className="row" style={{ marginTop: 10 }}><b className="grow">{rupees(o.total_paise)}</b><span className="badge">{o.payment_method === 'cod' ? 'Cash' : 'Paid online'}</span></div>
                        {o.rider_id ? <div className="badge info" style={{ marginTop: 8, whiteSpace: 'normal' }}><Bike size={12} /> {o.rider_name} · {o.rider_phone}</div>
                          : ['accepted', 'preparing', 'ready'].includes(o.status) && <div className="muted small" style={{ marginTop: 8 }}>⏳ Finding a My Soko rider…</div>}
                        <div className="row" style={{ marginTop: 10 }}>
                          {o.status === 'placed' ? <>
                            <motion.button className="btn sm primary grow" onClick={() => move(o, 'accepted')}><Check size={14} /> Accept</motion.button>
                            <button className="btn sm danger" onClick={() => move(o, 'rejected', { note: 'Rejected by kitchen' })}><X size={14} /></button>
                          </> : o.rider_id && (o.status === 'ready' || o.status === 'out_for_delivery') ? <span className="muted small">{o.status === 'ready' ? 'Rider will pick up 🛵' : 'Rider is delivering'}</span> : NEXT[o.status] && (() => {
                            const n = NEXT[o.status]; const I = n.icon;
                            return <motion.button className="btn sm grow" onClick={() => (n.status === 'out_for_delivery' ? setRider({ order: o, rider_name: '', rider_phone: '' }) : move(o, n.status))}><I size={14} /> {n.label}</motion.button>;
                          })()}
                        </div>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                  {!list.length && <div className="muted small" style={{ textAlign: 'center', padding: 20 }}>—</div>}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <Drawer open={!!rider} onClose={() => setRider(null)} title="Send for delivery" footer={<button className="btn primary" onClick={() => { move(rider.order, 'out_for_delivery', { rider_name: rider.rider_name, rider_phone: rider.rider_phone }); setRider(null); }}><Bike size={15} /> Send</button>}>
        {rider && <div className="form-grid">
          <Field label="Rider name"><input className="input" value={rider.rider_name} onChange={(e) => setRider({ ...rider, rider_name: e.target.value })} /></Field>
          <Field label="Rider mobile"><input className="input" inputMode="numeric" value={rider.rider_phone} onChange={(e) => setRider({ ...rider, rider_phone: e.target.value })} /></Field>
          <p className="muted small full">Use this only if you deliver with your own staff. Orders taken by a My Soko rider are tracked automatically.</p>
        </div>}
      </Drawer>
    </>
  );
}

export function OrderHistory() {
  const [status, setStatus] = useState('delivered');
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => { setRows(null); api(`/partner/orders?status=${status}`).then(setRows).catch(() => setRows([])); }, [status]);
  const total = (rows || []).reduce((a, o) => a + o.total_paise, 0);
  return (
    <>
      <PageHead title="Order history" sub={rows ? `${rows.length} orders · ${rupees(total)}` : ''}>
        <Tabs id="hist" value={status} onChange={setStatus} options={[{ value: 'delivered', label: 'Delivered' }, { value: 'cancelled,rejected', label: 'Cancelled' }, { value: 'all', label: 'All' }]} />
      </PageHead>
      <motion.div className="card" style={{ padding: 0 }} {...fadeUp()}>
        {rows === null ? <SkeletonRows /> : !rows.length ? <div className="empty">No orders yet.</div> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Order</th><th>Items</th><th>Customer area</th><th>Payment</th><th>Total</th><th>Status</th><th>Time</th></tr></thead>
            <tbody>{rows.map((o, i) => (
              <motion.tr key={o.id} {...fadeUp(i)}>
                <td className="mono"><b>{o.code}</b></td>
                <td className="small">{o.items.map((it: any) => `${it.qty}× ${it.name}`).join(', ')}</td>
                <td className="small">{o.address.city}</td>
                <td><span className="badge">{o.payment_method}</span></td>
                <td><b>{rupees(o.total_paise)}</b></td>
                <td><Badge v={o.status} /></td>
                <td className="muted small">{fmtDate(o.created_at)}</td>
              </motion.tr>
            ))}</tbody>
          </table></div>
        )}
      </motion.div>
    </>
  );
}

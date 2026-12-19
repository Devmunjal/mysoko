import { motion } from 'motion/react';
import { MapPin, Search, Phone, Bike } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, fmtDate, rupees } from '../api';
import { Badge, Drawer, PageHead, SkeletonRows, fadeUp, useToast } from '../components/ui';

const STATUSES = ['payment_pending', 'placed', 'accepted', 'preparing', 'ready', 'out_for_delivery', 'delivered', 'cancelled', 'rejected'];

export default function OrdersPage() {
  const toast = useToast();
  const [rows, setRows] = useState<any[] | null>(null);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [detail, setDetail] = useState<any | null>(null);
  const [riders, setRiders] = useState<any[]>([]);
  useEffect(() => { if (detail) api('/admin/riders/live').then((d) => setRiders(d.riders)).catch(() => {}); }, [detail?.id]);
  const assign = async (riderId: string) => {
    try { setDetail(await api(`/admin/orders/${detail.id}/assign`, { body: { rider_id: riderId ? Number(riderId) : null } })); toast(riderId ? 'Rider assigned' : 'Rider removed'); load(); }
    catch (e: any) { toast(e.message, true); }
  };

  const load = useCallback(() => {
    const p = new URLSearchParams({ limit: '100' });
    if (q) p.set('q', q);
    if (status) p.set('status', status);
    api(`/admin/orders?${p}`).then((d) => { setRows(d.items); setTotal(d.total); }).catch(() => setRows([]));
  }, [q, status]);
  useEffect(() => { const t = setTimeout(load, 200); const i = setInterval(load, 15000); return () => { clearTimeout(t); clearInterval(i); }; }, [load]);

  const setOrderStatus = async (s: string, payment_status?: string) => {
    try {
      const d = await api(`/admin/orders/${detail.id}/status`, { body: { status: s, payment_status, note: 'Changed by admin' } });
      setDetail(d);
      toast('Order updated');
      load();
    } catch (e: any) { toast(e.message, true); }
  };

  return (
    <>
      <PageHead title="Orders" sub={`${total} orders · auto-refreshes every 15s`}>
        <select className="input" style={{ width: 'auto' }} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ')}</option>)}
        </select>
        <div className="search"><Search size={16} /><input className="input" placeholder="Order code or customer mobile…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </PageHead>
      <motion.div className="card" style={{ padding: 0 }} {...fadeUp()}>
        {rows === null ? <SkeletonRows /> : !rows.length ? <div className="empty">No orders.</div> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Order</th><th>Customer</th><th>Store</th><th>Status</th><th>Payment</th><th>Total</th><th>Placed</th></tr></thead>
            <tbody>
              {rows.map((o, i) => (
                <motion.tr key={o.id} className="clickable" onClick={() => api(`/admin/orders/${o.id}`).then(setDetail)} {...fadeUp(i)}>
                  <td className="mono"><b>{o.code}</b></td>
                  <td>{o.user_name || '—'}<div className="muted small mono">+91 {o.user_phone}</div></td>
                  <td>{o.partner_name}</td>
                  <td><Badge v={o.status} /></td>
                  <td><span className="badge">{o.payment_method}</span> <Badge v={o.payment_status} /></td>
                  <td><b>{rupees(o.total_paise)}</b>{o.coupon_code && <div className="muted small">{o.coupon_code} −{rupees(o.discount_paise)}</div>}</td>
                  <td className="muted small">{fmtDate(o.created_at)}</td>
                </motion.tr>
              ))}
            </tbody>
          </table></div>
        )}
      </motion.div>

      <Drawer open={!!detail} onClose={() => setDetail(null)} title={<span className="mono">{detail?.code}</span>}>
        {detail && <>
          <div className="card">
            <div className="row"><Badge v={detail.status} /><span className="badge">{detail.payment_method}</span><Badge v={detail.payment_status} /><span className="grow" /><b style={{ fontSize: 22 }}>{rupees(detail.total_paise)}</b></div>
            <div className="small" style={{ marginTop: 12 }}><MapPin size={13} /> {detail.address.name} · +91 {detail.address.phone}<br />{detail.address.line1}, {detail.address.line2} {detail.address.city} {detail.address.pincode}</div>
            <div className="small" style={{ marginTop: 8 }}><Phone size={13} /> Store: {detail.partner_name} · +91 {detail.partner_phone}</div>
            {detail.rider_name && <div className="small" style={{ marginTop: 8 }}><Bike size={13} /> Rider {detail.rider_name} {detail.rider_phone} {detail.rider_lat && `· last at ${detail.rider_lat.toFixed(4)}, ${detail.rider_lng.toFixed(4)}`}</div>}
            {detail.notes && <div className="badge warn" style={{ marginTop: 10 }}>Note: {detail.notes}</div>}
          </div>
          <div className="card"><h3>Items</h3>
            <table><tbody>
              {detail.items.map((it: any) => <tr key={it.id}><td>{it.qty} × {it.name}</td><td style={{ textAlign: 'right' }}>{rupees(it.price_paise * it.qty)}</td></tr>)}
              <tr><td className="muted">Subtotal</td><td style={{ textAlign: 'right' }}>{rupees(detail.subtotal_paise)}</td></tr>
              {detail.gst_paise > 0 && <tr><td className="muted">GST</td><td style={{ textAlign: 'right' }}>{rupees(detail.gst_paise)}</td></tr>}
              <tr><td className="muted">Delivery</td><td style={{ textAlign: 'right' }}>{rupees(detail.delivery_paise)}</td></tr>
              {detail.platform_fee_paise > 0 && <tr><td className="muted">Platform fee</td><td style={{ textAlign: 'right' }}>{rupees(detail.platform_fee_paise)}</td></tr>}
              {detail.discount_paise > 0 && <tr><td className="muted">Coupon {detail.coupon_code}</td><td style={{ textAlign: 'right', color: 'var(--good)' }}>−{rupees(detail.discount_paise)}</td></tr>}
            </tbody></table>
          </div>
          <div className="card"><h3>Timeline</h3>
            {detail.events.map((e: any, i: number) => (
              <motion.div key={e.id} className="row small" style={{ padding: '6px 0' }} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.05 }}>
                <span className="dot" style={{ color: 'var(--primary)' }} /><b>{e.status.replace(/_/g, ' ')}</b><span className="muted">by {e.actor}{e.note ? ` — ${e.note}` : ''}</span><span className="grow" /><span className="muted">{fmtDate(e.created_at)}</span>
              </motion.div>
            ))}
          </div>
          {['placed', 'accepted', 'preparing', 'ready', 'out_for_delivery'].includes(detail.status) && (
            <div className="card"><h3><Bike size={16} /> Delivery rider</h3>
              <div className="row">
                <select className="input" style={{ maxWidth: 320 }} value={detail.rider_id ?? ''} onChange={(e) => assign(e.target.value)}>
                  <option value="">{detail.rider_id ? 'Remove rider' : 'Not assigned — riders pick it from the app'}</option>
                  {riders.map((r) => <option key={r.id} value={r.id}>{r.name || r.phone} · {r.city} · {r.is_online ? `online, ${r.orders.length} active` : 'offline'}</option>)}
                </select>
              </div>
            </div>
          )}
          <div className="card"><h3>Admin override</h3>
            <div className="row">
              {STATUSES.filter((s) => s !== detail.status).map((s) => <button key={s} className={`btn sm ${s === 'cancelled' || s === 'rejected' ? 'danger' : ''}`} onClick={() => setOrderStatus(s)}>{s.replace(/_/g, ' ')}</button>)}
            </div>
            <div className="row" style={{ marginTop: 12 }}>
              <button className="btn sm good" onClick={() => setOrderStatus(detail.status, 'paid')}>Mark paid</button>
              <button className="btn sm" onClick={() => setOrderStatus(detail.status, 'refunded')}>Mark refunded</button>
            </div>
          </div>
        </>}
      </Drawer>
    </>
  );
}

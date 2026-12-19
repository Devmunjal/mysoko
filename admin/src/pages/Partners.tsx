import { motion } from 'motion/react';
import { Ban, Check, LogOut, Search, ShieldCheck, X, Star, Wallet } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, fmtDate, rupees } from '../api';
import { Badge, Drawer, Field, ImageInput, PageHead, SkeletonRows, Tabs, Toggle, fadeUp, useToast } from '../components/ui';
import { useAccountAction } from './Users';
import { RecordPayment } from './Billing';

const TYPES: Record<string, string> = { restaurant: 'Restaurant', home_kitchen: 'Home kitchen', store: 'Store', grocery: 'Grocery' };

export default function PartnersPage() {
  const toast = useToast();
  const [rows, setRows] = useState<any[] | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<string>('');
  const [detail, setDetail] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);
  const [payFor, setPayFor] = useState<any | null>(null);

  const load = useCallback(() => {
    const p = new URLSearchParams({ limit: '200' });
    if (q) p.set('q', q);
    if (status) p.set('f_status', status);
    api(`/admin/r/partners?${p}`).then((d) => setRows(d.items)).catch(() => setRows([]));
  }, [q, status]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);

  const open = (id: number) => api(`/admin/partners/${id}`).then(setDetail);
  const { ask, dialog } = useAccountAction(() => { load(); if (detail) open(detail.id); });

  const save = async () => {
    setSaving(true);
    try {
      const keys = ['business_name', 'owner_name', 'type', 'description', 'logo_url', 'cover_url', 'address', 'city', 'cuisines', 'is_pure_veg', 'fssai', 'featured', 'commission_pct', 'commission_cap_paise', 'avg_prep_min', 'monthly_fee_paise', 'rating'];
      const body = Object.fromEntries(keys.map((k) => [k, k === 'commission_pct' || k === 'rating' ? Number(detail[k]) : detail[k]]));
      await api(`/admin/r/partners/${detail.id}`, { method: 'PUT', body });
      toast('Partner updated');
      load();
    } catch (e: any) { toast(e.message, true); } finally { setSaving(false); }
  };

  const actions = (p: any) => (
    <>
      {p.status === 'pending' && <>
        <button className="btn sm good" onClick={() => ask({ kind: 'partners', id: p.id, action: 'approve', title: 'Approve partner', message: `${p.business_name || p.phone} will go live and can receive orders.` })}><Check size={14} /> Approve</button>
        <button className="btn sm danger" onClick={() => ask({ kind: 'partners', id: p.id, action: 'reject', title: 'Reject application', message: 'They can edit their profile and re-apply.', danger: true, reason: true })}><X size={14} /> Reject</button>
      </>}
      {p.status === 'approved' && <button className="btn sm danger" onClick={() => ask({ kind: 'partners', id: p.id, action: 'block', title: 'Block partner', message: 'Store goes offline and they are logged out of the partner app & website.', danger: true, reason: true })}><Ban size={14} /> Block</button>}
      {(p.status === 'blocked' || p.status === 'rejected') && <button className="btn sm good" onClick={() => ask({ kind: 'partners', id: p.id, action: 'unblock', title: 'Unblock partner', message: 'They will be approved and can go online again.' })}><ShieldCheck size={14} /> Unblock</button>}
    </>
  );

  return (
    <>
      <PageHead title="Partners" sub="Restaurants, home kitchens and stores. Approve new sign-ups, see their plan, block or log them out.">
        <Tabs id="pstatus" value={status} onChange={setStatus} options={[{ value: '', label: 'All' }, { value: 'pending', label: 'Pending' }, { value: 'approved', label: 'Live' }, { value: 'blocked', label: 'Blocked' }]} />
        <div className="search"><Search size={16} /><input className="input" placeholder="Search name, mobile, city…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </PageHead>
      <motion.div className="card" style={{ padding: 0 }} {...fadeUp()}>
        {rows === null ? <SkeletonRows /> : !rows.length ? <div className="empty">No partners found.</div> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Partner</th><th>Type</th><th>City</th><th>Status</th><th>Plan</th><th>Pro fee</th><th /></tr></thead>
            <tbody>
              {rows.map((p, i) => {
                const overdue = new Date(p.paid_until) < new Date(new Date().toDateString());
                return (
                  <motion.tr key={p.id} className="clickable" onClick={() => open(p.id)} {...fadeUp(i)}>
                    <td><div className="row" style={{ flexWrap: 'nowrap' }}>{p.logo_url ? <img className="thumb" src={p.logo_url} /> : <span className="thumb">🏪</span>}<div><b>{p.business_name || 'Not set up yet'}</b> {p.featured && <Star size={13} fill="#FFB703" color="#FFB703" />}<div className="muted small mono">+91 {p.phone}</div></div></div></td>
                    <td><span className="badge">{TYPES[p.type]}</span></td>
                    <td>{p.city || '—'}</td>
                    <td><Badge v={p.status}>{p.blocked_for_dues ? 'blocked · dues' : undefined}</Badge></td>
                    <td>{p.billing_plan === 'pro' ? <span className="badge brand">Pro · {p.commission_pct}%</span> : <span className="badge info">Standard · {p.commission_pct}%</span>}</td>
                    <td>{p.billing_plan === 'pro' ? <span className={`badge ${overdue ? 'bad' : 'good'}`}>{overdue ? 'Overdue' : 'Paid'} till {p.paid_until}</span> : <span className="muted small">no fee</span>}</td>
                    <td onClick={(e) => e.stopPropagation()}><div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>{actions(p)}</div></td>
                  </motion.tr>
                );
              })}
            </tbody>
          </table></div>
        )}
      </motion.div>

      <Drawer open={!!detail} onClose={() => setDetail(null)} title={detail?.business_name || 'Partner'}
        footer={<><button className="btn" onClick={() => setDetail(null)}>Close</button><button className="btn primary" disabled={saving} onClick={save}>Save changes</button></>}>
        {detail && (
          <>
            <div className="card">
              <div className="row">
                <div className="grow"><b>{detail.owner_name || '—'}</b><div className="muted small mono">+91 {detail.phone} · joined {fmtDate(detail.created_at)}</div></div>
                <Badge v={detail.status} />
              </div>
              {detail.block_reason && <p className="badge bad" style={{ marginTop: 12, whiteSpace: 'normal' }}>{detail.block_reason}</p>}
              <div className="grid g4" style={{ marginTop: 14, gridTemplateColumns: 'repeat(4,1fr)' }}>
                <div><div className="muted small">Menu items</div><b>{detail.menu_count}</b></div>
                <div><div className="muted small">Orders</div><b>{detail.order_count}</b></div>
                <div><div className="muted small">Delivered GMV</div><b>{rupees(detail.delivered_paise)}</b></div>
                <div><div className="muted small">Sessions</div><b>{detail.active_sessions}</b></div>
              </div>
              <div className="row" style={{ marginTop: 16 }}>
                {actions(detail)}
                {detail.status === 'approved' && <button className="btn sm danger" onClick={() => ask({ kind: 'partners', id: detail.id, action: 'block_dues', title: 'Block for unpaid subscription', message: 'They can still log in to pay; paying unblocks them automatically.', danger: true })}><Wallet size={14} /> Block for dues</button>}
                <button className="btn sm" onClick={() => setPayFor(detail)}><Wallet size={14} /> Record payment</button>
                <button className="btn sm" onClick={() => ask({ kind: 'partners', id: detail.id, action: 'logout', title: 'Logout from all devices', message: 'Ends all partner app & website sessions.' })}><LogOut size={14} /> Logout everywhere</button>
              </div>
            </div>
            <div className="form-grid">
              <Field label="Business name"><input className="input" value={detail.business_name} onChange={(e) => setDetail({ ...detail, business_name: e.target.value })} /></Field>
              <Field label="Owner name"><input className="input" value={detail.owner_name} onChange={(e) => setDetail({ ...detail, owner_name: e.target.value })} /></Field>
              <Field label="Type"><select className="input" value={detail.type} onChange={(e) => setDetail({ ...detail, type: e.target.value })}>{Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
              <Field label="City"><input className="input" value={detail.city} onChange={(e) => setDetail({ ...detail, city: e.target.value })} /></Field>
              <Field label="Address" full><input className="input" value={detail.address} onChange={(e) => setDetail({ ...detail, address: e.target.value })} /></Field>
              <Field label="Description" full><textarea className="input" value={detail.description} onChange={(e) => setDetail({ ...detail, description: e.target.value })} /></Field>
              <Field label="Cuisines"><input className="input" value={detail.cuisines} onChange={(e) => setDetail({ ...detail, cuisines: e.target.value })} /></Field>
              <Field label="FSSAI licence"><input className="input" value={detail.fssai} onChange={(e) => setDetail({ ...detail, fssai: e.target.value })} /></Field>
              <Field label="Logo"><ImageInput value={detail.logo_url} onChange={(v) => setDetail({ ...detail, logo_url: v })} /></Field>
              <Field label="Cover"><ImageInput value={detail.cover_url} onChange={(v) => setDetail({ ...detail, cover_url: v })} /></Field>
              <Field label="Plan" hint="Change it on Plans & commission (keeps terms public & fair)"><div><span className={`badge ${detail.billing_plan === 'pro' ? 'brand' : 'info'}`}>{detail.billing_plan === 'pro' ? 'Pro (monthly fee + lower %)' : 'Standard (commission only)'}</span></div></Field>
              <Field label="Commission %" hint="This partner's own rate (set automatically from the plan)"><input className="input" type="number" step="0.5" value={detail.commission_pct} onChange={(e) => setDetail({ ...detail, commission_pct: e.target.value })} /></Field>
              <Field label="Pro monthly fee (₹)" hint="Used only on the Pro plan"><input className="input" type="number" value={detail.monthly_fee_paise / 100} onChange={(e) => setDetail({ ...detail, monthly_fee_paise: Math.round(Number(e.target.value) * 100) })} /></Field>
              <Field label="Avg prep time (min)"><input className="input" type="number" value={detail.avg_prep_min} onChange={(e) => setDetail({ ...detail, avg_prep_min: Number(e.target.value) })} /></Field>
              <Field label="Rating"><input className="input" type="number" step="0.1" min="0" max="5" value={detail.rating} onChange={(e) => setDetail({ ...detail, rating: e.target.value })} /></Field>
              <Field label="Pure veg"><div><Toggle on={detail.is_pure_veg} onChange={(v) => setDetail({ ...detail, is_pure_veg: v })} /></div></Field>
              <Field label="Featured on home"><div><Toggle on={detail.featured} onChange={(v) => setDetail({ ...detail, featured: v })} /></div></Field>
            </div>
          </>
        )}
      </Drawer>
      <RecordPayment partner={payFor} onClose={() => setPayFor(null)} onDone={() => { load(); if (detail) open(detail.id); }} />
      {dialog}
    </>
  );
}

import { motion } from 'motion/react';
import { Ban, Bike, Check, LogOut, Search, ShieldCheck, Wallet, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, fmtDate, rupees } from '../api';
import { Badge, Drawer, Field, PageHead, SkeletonRows, Tabs, fadeUp, useToast } from '../components/ui';
import { useAccountAction } from './Users';

const VEHICLES: Record<string, string> = { bike: '🏍️ Bike', scooter: '🛵 Scooter', cycle: '🚲 Cycle', ev: '⚡ EV', other: 'Other' };

export function ago(sec?: number | null) {
  if (sec == null) return 'never';
  if (sec < 60) return `${sec}s ago`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
  return `${Math.floor(sec / 86400)}d ago`;
}

function Settle({ rider, onDone }: { rider: any; onDone: (d: any) => void }) {
  const toast = useToast();
  const [kind, setKind] = useState<'cash_deposit' | 'payout'>('cash_deposit');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const suggested = kind === 'cash_deposit' ? rider.cash_in_hand_paise : rider.payout_due_paise;
  const save = async () => {
    const paise = Math.round(Number(amount || suggested / 100) * 100);
    if (!(paise > 0)) return toast('Enter an amount', true);
    setBusy(true);
    try {
      const d = await api(`/admin/riders/${rider.id}/settlements`, { body: { kind, amount_paise: paise, note } });
      toast(kind === 'payout' ? 'Payout recorded' : 'Cash deposit recorded');
      setAmount(''); setNote(''); onDone(d);
    } catch (e: any) { toast(e.message, true); } finally { setBusy(false); }
  };
  return (
    <div className="card">
      <h3>Settle money</h3>
      <Tabs id="settle" value={kind} onChange={setKind} options={[{ value: 'cash_deposit', label: 'Rider handed in COD cash' }, { value: 'payout', label: 'We paid the rider' }]} />
      <div className="form-grid" style={{ marginTop: 12 }}>
        <Field label="Amount (₹)" hint={`Outstanding: ${rupees(suggested)}`}><input className="input" type="number" min={0} placeholder={String(Math.max(0, suggested / 100))} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
        <Field label="Note"><input className="input" placeholder="UPI ref, cash at office…" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
      <button className="btn primary" disabled={busy} onClick={save} style={{ marginTop: 10 }}><Wallet size={14} /> Record</button>
    </div>
  );
}

export default function RidersPage() {
  const toast = useToast();
  const [rows, setRows] = useState<any[] | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [detail, setDetail] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    const p = new URLSearchParams({ limit: '200' });
    if (q) p.set('q', q);
    if (status) p.set('f_status', status);
    api(`/admin/r/riders?${p}`).then((d) => setRows(d.items)).catch(() => setRows([]));
  }, [q, status]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
  const open = (id: number) => api(`/admin/riders/${id}`).then(setDetail);
  const { ask, dialog } = useAccountAction(() => { load(); if (detail) open(detail.id); });

  const save = async () => {
    setSaving(true);
    try {
      await api(`/admin/r/riders/${detail.id}`, { method: 'PUT', body: { name: detail.name, city: detail.city, vehicle: detail.vehicle, vehicle_no: detail.vehicle_no, photo_url: detail.photo_url } });
      toast('Rider updated'); load();
    } catch (e: any) { toast(e.message, true); } finally { setSaving(false); }
  };
  const actions = (r: any) => (
    <>
      {r.status === 'pending' && <>
        <button className="btn sm good" onClick={() => ask({ kind: 'riders', id: r.id, action: 'approve', title: 'Approve rider', message: `${r.name || r.phone} can go online and take deliveries.` })}><Check size={14} /> Approve</button>
        <button className="btn sm danger" onClick={() => ask({ kind: 'riders', id: r.id, action: 'reject', title: 'Reject rider', message: 'They will not be able to take deliveries.', danger: true, reason: true })}><X size={14} /> Reject</button>
      </>}
      {r.status === 'approved' && <button className="btn sm danger" onClick={() => ask({ kind: 'riders', id: r.id, action: 'block', title: 'Block rider', message: 'Logs them out immediately. Orders not yet picked up go back to the pool.', danger: true, reason: true })}><Ban size={14} /> Block</button>}
      {(r.status === 'blocked' || r.status === 'rejected') && <button className="btn sm good" onClick={() => ask({ kind: 'riders', id: r.id, action: 'unblock', title: 'Unblock rider', message: 'They can log in and deliver again.' })}><ShieldCheck size={14} /> Unblock</button>}
    </>
  );

  return (
    <>
      <PageHead title="Delivery riders" sub="Riders sign up in the My Soko Rider app (Android). Approve them, track cash they collect and record payouts.">
        <Tabs id="rstatus" value={status} onChange={setStatus} options={[{ value: '', label: 'All' }, { value: 'pending', label: 'Pending' }, { value: 'approved', label: 'Active' }, { value: 'blocked', label: 'Blocked' }]} />
        <div className="search"><Search size={16} /><input className="input" placeholder="Name, mobile, city, vehicle no…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </PageHead>
      <motion.div className="card" style={{ padding: 0 }} {...fadeUp()}>
        {rows === null ? <SkeletonRows /> : !rows.length ? <div className="empty">No riders yet. Share the rider app with your delivery team.</div> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Rider</th><th>City</th><th>Vehicle</th><th>Status</th><th>Online</th><th>Last seen</th><th /></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <motion.tr key={r.id} className="clickable" onClick={() => open(r.id)} {...fadeUp(i)}>
                  <td><div className="row" style={{ flexWrap: 'nowrap' }}>{r.photo_url ? <img className="thumb" src={r.photo_url} /> : <span className="thumb"><Bike size={16} /></span>}<div><b>{r.name || 'Profile not filled'}</b><div className="muted small mono">+91 {r.phone}</div></div></div></td>
                  <td>{r.city || '—'}</td>
                  <td>{VEHICLES[r.vehicle]}<div className="muted small mono">{r.vehicle_no}</div></td>
                  <td><Badge v={r.status} /></td>
                  <td>{r.is_online ? <span className="badge good"><span className="dot" /> online</span> : <span className="badge">offline</span>}</td>
                  <td className="muted small">{r.last_seen_at ? fmtDate(r.last_seen_at) : '—'}</td>
                  <td onClick={(e) => e.stopPropagation()}><div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>{actions(r)}</div></td>
                </motion.tr>
              ))}
            </tbody>
          </table></div>
        )}
      </motion.div>

      <Drawer open={!!detail} onClose={() => setDetail(null)} title={detail?.name || 'Rider'}
        footer={<><button className="btn" onClick={() => setDetail(null)}>Close</button><button className="btn primary" disabled={saving} onClick={save}>Save changes</button></>}>
        {detail && <>
          <div className="card">
            <div className="row">
              <div className="grow"><b>+91 {detail.phone}</b><div className="muted small">joined {fmtDate(detail.created_at)} · {detail.active_sessions} active session(s)</div></div>
              <Badge v={detail.status} />
            </div>
            {detail.block_reason && <p className="badge bad" style={{ marginTop: 12, whiteSpace: 'normal' }}>{detail.block_reason}</p>}
            <div className="grid" style={{ marginTop: 14, gridTemplateColumns: 'repeat(3,1fr)' }}>
              <div><div className="muted small">Deliveries</div><b style={{ fontSize: 20 }}>{detail.deliveries}</b></div>
              <div><div className="muted small">Payout due to rider</div><b style={{ fontSize: 20 }}>{rupees(detail.payout_due_paise)}</b></div>
              <div><div className="muted small">COD cash with rider</div><b style={{ fontSize: 20, color: detail.cash_in_hand_paise > 0 ? 'var(--bad)' : undefined }}>{rupees(detail.cash_in_hand_paise)}</b></div>
            </div>
            <div className="row" style={{ marginTop: 16 }}>
              {actions(detail)}
              <button className="btn sm" onClick={() => ask({ kind: 'riders', id: detail.id, action: 'logout', title: 'Logout from all devices', message: 'Ends the rider app session.' })}><LogOut size={14} /> Logout everywhere</button>
            </div>
          </div>
          <Settle rider={detail} onDone={setDetail} />
          <div className="form-grid">
            <Field label="Name"><input className="input" value={detail.name} onChange={(e) => setDetail({ ...detail, name: e.target.value })} /></Field>
            <Field label="City"><input className="input" value={detail.city} onChange={(e) => setDetail({ ...detail, city: e.target.value })} /></Field>
            <Field label="Vehicle"><select className="input" value={detail.vehicle} onChange={(e) => setDetail({ ...detail, vehicle: e.target.value })}>{Object.entries(VEHICLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
            <Field label="Vehicle number"><input className="input" value={detail.vehicle_no} onChange={(e) => setDetail({ ...detail, vehicle_no: e.target.value })} /></Field>
          </div>
          <div className="card"><h3>Recent orders</h3>
            {!detail.orders.length ? <div className="muted small">No deliveries yet.</div> : <table><tbody>
              {detail.orders.map((o: any) => <tr key={o.id}><td className="mono">{o.code}</td><td>{o.partner_name}</td><td><Badge v={o.status} /></td><td>{o.payment_method === 'cod' ? `COD ${rupees(o.cod_collected_paise)}` : 'online'}</td><td style={{ textAlign: 'right' }}>+{rupees(o.rider_payout_paise)}</td></tr>)}
            </tbody></table>}
          </div>
          <div className="card"><h3>Settlements</h3>
            {!detail.settlements.length ? <div className="muted small">Nothing settled yet.</div> : <table><tbody>
              {detail.settlements.map((s: any) => <tr key={s.id}><td>{s.kind === 'payout' ? '💸 Paid rider' : '💵 Cash handed in'}</td><td><b>{rupees(s.amount_paise)}</b></td><td className="muted small">{s.note}</td><td className="muted small">{fmtDate(s.created_at)} · {s.admin_email}</td></tr>)}
            </tbody></table>}
          </div>
        </>}
      </Drawer>
      {dialog}
    </>
  );
}

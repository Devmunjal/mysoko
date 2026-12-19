import { AnimatePresence, motion } from 'motion/react';
import { Ban, Loader2, Wallet, Zap, History } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, fmtDate, rupees } from '../api';
import { Badge, Drawer, Field, PageHead, SkeletonRows, Tabs, fadeUp, useToast } from '../components/ui';
import { useAccountAction } from './Users';

export function RecordPayment({ partner, onClose, onDone }: { partner: any | null; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [months, setMonths] = useState(1);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('upi');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<any[]>([]);
  useEffect(() => {
    if (!partner) return;
    setMonths(1); setAmount(''); setReference(''); setNote('');
    api(`/admin/partners/${partner.id}/payments`).then(setHistory).catch(() => setHistory([]));
  }, [partner]);
  const fee = partner?.monthly_fee_paise || 0;
  return (
    <Drawer open={!!partner} onClose={onClose} title={<>Subscription · {partner?.business_name}</>}
      footer={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy} onClick={async () => {
        setBusy(true);
        try {
          await api(`/admin/partners/${partner.id}/payments`, { body: { months, method, reference, note, ...(amount ? { amount_paise: Math.round(Number(amount) * 100) } : {}) } });
          toast('Payment recorded — subscription extended');
          onDone(); onClose();
        } catch (e: any) { toast(e.message, true); } finally { setBusy(false); }
      }}>{busy && <Loader2 size={15} className="spin" />} Record payment</button></>}>
      {partner && <>
        <div className="card row">
          <div className="grow"><div className="muted small">Paid until</div><b style={{ fontSize: 20 }}>{partner.paid_until}</b></div>
          <div><div className="muted small">Monthly fee</div><b style={{ fontSize: 20 }}>{rupees(fee)}</b></div>
        </div>
        <div className="form-grid">
          <Field label="Months"><select className="input" value={months} onChange={(e) => setMonths(Number(e.target.value))}>{[1, 2, 3, 6, 12].map((m) => <option key={m} value={m}>{m} month{m > 1 ? 's' : ''}</option>)}</select></Field>
          <Field label="Amount received (₹)" hint={`Default ${rupees(fee * months)}`}><input className="input" type="number" placeholder={String((fee * months) / 100)} value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Method"><select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>{['upi', 'cash', 'bank', 'card', 'other'].map((m) => <option key={m}>{m}</option>)}</select></Field>
          <Field label="Reference / UTR"><input className="input" value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
          <Field label="Note" full><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </div>
        <p className="muted small">If the partner was blocked for dues, recording this payment unblocks them automatically.</p>
        <div className="card"><h3><History size={15} /> Payment history</h3>
          <table><tbody>{history.map((h) => <tr key={h.id}><td><b>{rupees(h.amount_paise)}</b><div className="muted small">{h.months} mo · {h.method}{h.reference ? ' · ' + h.reference : ''}</div></td><td className="small">{h.period_from} → {h.period_to}</td><td className="muted small">{fmtDate(h.created_at)}<div>{h.admin_email || 'online'}</div></td></tr>)}</tbody></table>
          {!history.length && <span className="muted small">No payments yet</span>}
        </div>
      </>}
    </Drawer>
  );
}

export default function BillingPage() {
  const toast = useToast();
  const [filter, setFilter] = useState<'overdue' | 'due_soon' | 'all'>('overdue');
  const [d, setD] = useState<any | null>(null);
  const [payFor, setPayFor] = useState<any | null>(null);
  const [running, setRunning] = useState(false);
  const load = useCallback(() => { api(`/admin/billing?filter=${filter}`).then(setD).catch(() => {}); }, [filter]);
  useEffect(load, [load]);
  const { ask, dialog } = useAccountAction(load);

  return (
    <>
      <PageHead title="Partner billing" sub="Monthly My Soko subscription for restaurants, kitchens & stores. Block partners who haven’t paid.">
        <Tabs id="bill" value={filter} onChange={setFilter} options={[{ value: 'overdue', label: 'Overdue' }, { value: 'due_soon', label: 'Due in 7 days' }, { value: 'all', label: 'All' }]} />
        <button className="btn danger" disabled={running} onClick={async () => {
          setRunning(true);
          try { const r = await api('/admin/billing/run', { method: 'POST' }); toast(`${r.blocked} overdue partner(s) blocked`); load(); } catch (e: any) { toast(e.message, true); } finally { setRunning(false); }
        }}><Zap size={15} /> Block all overdue now</button>
      </PageHead>
      {d && (
        <div className="grid g4" style={{ marginBottom: 16 }}>
          <motion.div className="card stat" {...fadeUp(0)}><div className="label">Overdue partners</div><div className="value" style={{ color: 'var(--bad)' }}>{d.overdue}</div></motion.div>
          <motion.div className="card stat" {...fadeUp(1)}><div className="label">Due in 7 days</div><div className="value">{d.dueSoon}</div></motion.div>
          <motion.div className="card stat" {...fadeUp(2)}><div className="label">Overdue amount (1 month each)</div><div className="value">{rupees(d.overduePaise)}</div></motion.div>
          <motion.div className="card stat" {...fadeUp(3)}><div className="label">Auto-block</div><div className="value" style={{ fontSize: 18 }}>{d.autoBlock ? <span className="badge good">On · {d.graceDays} day grace</span> : <span className="badge">Off</span>}</div><div className="muted small">Change in App look & features → Partner app → Billing</div></motion.div>
        </div>
      )}
      <motion.div className="card" style={{ padding: 0 }} {...fadeUp(4)}>
        {!d ? <SkeletonRows /> : !d.items.length ? <div className="empty">🎉 Nobody here.</div> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Partner</th><th>Status</th><th>Paid until</th><th>Overdue</th><th>Fee</th><th>Last payment</th><th /></tr></thead>
            <tbody>
              <AnimatePresence>
                {d.items.map((p: any, i: number) => (
                  <motion.tr key={p.id} {...fadeUp(i)} exit={{ opacity: 0 }}>
                    <td><b>{p.business_name || '—'}</b><div className="muted small mono">+91 {p.phone} · {p.city}</div></td>
                    <td><Badge v={p.status}>{p.blocked_for_dues ? 'blocked · dues' : undefined}</Badge></td>
                    <td>{p.paid_until}</td>
                    <td>{p.days_overdue > 0 ? <span className="badge bad">{p.days_overdue} days</span> : <span className="badge good">{-p.days_overdue} days left</span>}</td>
                    <td>{rupees(p.monthly_fee_paise)}</td>
                    <td className="muted small">{fmtDate(p.last_payment_at)}</td>
                    <td><div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                      <button className="btn sm good" onClick={() => setPayFor(p)}><Wallet size={14} /> Record payment</button>
                      {p.status === 'approved' && p.days_overdue > 0 && <button className="btn sm danger" onClick={() => ask({ kind: 'partners', id: p.id, action: 'block_dues', title: 'Block for unpaid subscription', message: 'Store goes offline. They can still log in to pay online, which unblocks them automatically.', danger: true })}><Ban size={14} /> Block</button>}
                    </div></td>
                  </motion.tr>
                ))}
              </AnimatePresence>
            </tbody>
          </table></div>
        )}
      </motion.div>
      <RecordPayment partner={payFor} onClose={() => setPayFor(null)} onDone={load} />
      {dialog}
    </>
  );
}

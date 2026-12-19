import { motion } from 'motion/react';
import { Repeat } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, rupees } from '../api';
import { Confirm, PageHead, SkeletonRows, Tabs, fadeUp, useToast } from '../components/ui';

const thisMonth = () => new Date().toISOString().slice(0, 7);
const shiftMonth = (m: string, by: number) => { const d = new Date(m + '-15'); d.setMonth(d.getMonth() + by); return d.toISOString().slice(0, 7); };

export default function PlansPage() {
  const toast = useToast();
  const [month, setMonth] = useState(thisMonth());
  const [plan, setPlan] = useState<'' | 'standard' | 'pro'>('');
  const [d, setD] = useState<any | null>(null);
  const [switching, setSwitching] = useState<any | null>(null);
  const load = useCallback(() => { setD(null); api(`/admin/commissions?month=${month}`).then(setD).catch((e) => toast(e.message, true)); }, [month]);
  useEffect(() => { load(); }, [load]);

  const rows = (d?.items || []).filter((r: any) => !plan || r.billing_plan === plan);
  const commission = rows.reduce((a: number, r: any) => a + r.commission_paise + (r.tiffin_commission_paise || 0) + (r.fees_paid_paise || 0), 0);
  const gmv = rows.reduce((a: number, r: any) => a + r.gmv_paise, 0);
  const ps = d?.plans;

  return (
    <>
      <PageHead title="Plans & commission" sub="Standard = commission only (delivery included). Pro = monthly fee + lower commission, for partners with enough orders. Tiffin meals pay their own commission on both.">
        <div className="row" style={{ flexWrap: 'nowrap' }}>
          <button className="btn sm" onClick={() => setMonth(shiftMonth(month, -1))}>‹</button>
          <input className="input" type="month" value={month} max={thisMonth()} onChange={(e) => e.target.value && setMonth(e.target.value)} style={{ width: 160 }} />
          <button className="btn sm" disabled={month >= thisMonth()} onClick={() => setMonth(shiftMonth(month, 1))}>›</button>
        </div>
        <Tabs id="planf" value={plan} onChange={setPlan} options={[{ value: '', label: 'All' }, { value: 'standard', label: 'Standard' }, { value: 'pro', label: 'Pro' }]} />
      </PageHead>

      <div className="grid" style={{ gridTemplateColumns: 'repeat(4,1fr)', marginBottom: 16 }}>
        <motion.div className="card stat" {...fadeUp(0)}><div className="muted small">Standard partners</div><b style={{ fontSize: 26 }}>{d?.standardPartners ?? '—'}</b><div className="muted small">{ps && `${ps.standardCommissionPct}% per order`}</div></motion.div>
        <motion.div className="card stat" {...fadeUp(1)}><div className="muted small">Pro partners</div><b style={{ fontSize: 26 }}>{d?.proPartners ?? '—'}</b><div className="muted small">{ps && `${rupees(ps.proFeePaise)}/month + ${ps.proCommissionPct}%`}</div></motion.div>
        <motion.div className="card stat" {...fadeUp(2)}><div className="muted small">Delivered food value ({month})</div><b style={{ fontSize: 26 }}>{rupees(gmv)}</b></motion.div>
        <motion.div className="card stat" {...fadeUp(3)}><div className="muted small">Earned: commission + tiffin + Pro fees ({month})</div><b style={{ fontSize: 26, color: 'var(--good)' }}>{rupees(commission)}</b></motion.div>
      </div>

      <motion.div className="card" style={{ padding: 0 }} {...fadeUp(4)}>
        {d === null ? <SkeletonRows /> : !rows.length ? <div className="empty">No delivered orders, tiffins or Pro partners for {month}.</div> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Partner</th><th>Plan</th><th style={{ textAlign: 'right' }}>Delivered orders</th><th style={{ textAlign: 'right' }}>Food value</th><th style={{ textAlign: 'right' }}>Commission</th><th style={{ textAlign: 'right' }}>Tiffin</th><th style={{ textAlign: 'right' }}>Pro fee paid</th><th>Pro fee status</th><th /></tr></thead>
            <tbody>
              {rows.map((r: any, i: number) => (
                <motion.tr key={r.id} {...fadeUp(i)}>
                  <td><b>{r.business_name}</b><div className="muted small">{r.city}</div></td>
                  <td>{r.billing_plan === 'pro' ? <span className="badge brand">Pro · {rupees(r.monthly_fee_paise)} + {r.commission_pct}%</span> : <span className="badge info">Standard · {r.commission_pct}%</span>}</td>
                  <td style={{ textAlign: 'right' }}>{r.orders}</td>
                  <td style={{ textAlign: 'right' }}>{rupees(r.gmv_paise)}</td>
                  <td style={{ textAlign: 'right' }}><b>{rupees(r.commission_paise)}</b>{r.cap_reached && <div className="badge warn" style={{ marginTop: 4 }}>cap reached</div>}</td>
                  <td style={{ textAlign: 'right' }}>{r.tiffin_meals ? <>{rupees(r.tiffin_commission_paise)}<div className="muted small">{r.tiffin_meals} meals</div></> : '—'}</td>
                  <td style={{ textAlign: 'right' }}>{r.fees_paid_paise ? rupees(r.fees_paid_paise) : '—'}</td>
                  <td>{r.billing_plan === 'pro' ? <span className={`badge ${r.paid_until < new Date().toISOString().slice(0, 10) ? 'bad' : 'good'}`}>paid till {r.paid_until}</span> : <span className="muted small">—</span>}</td>
                  <td><button className="btn sm" onClick={() => setSwitching(r)}><Repeat size={14} /> Move to {r.billing_plan === 'pro' ? 'Standard' : 'Pro'}</button></td>
                </motion.tr>
              ))}
            </tbody>
          </table></div>
        )}
      </motion.div>

      <Confirm open={!!switching} title={`Move to ${switching?.billing_plan === 'pro' ? 'Standard' : 'Pro'}`}
        message={switching ? (switching.billing_plan === 'pro'
          ? `${switching.business_name} stops paying the monthly fee and pays ${ps?.standardCommissionPct}% on new orders.`
          : `${switching.business_name} pays ${rupees(ps?.proFeePaise)}/month and ${ps?.proCommissionPct}% on new orders once the first fee is paid (until then ${ps?.standardCommissionPct}%). Skips the ${ps?.proMinOrders}-order rule.`) : undefined}
        onClose={() => setSwitching(null)}
        onConfirm={async () => {
          try { await api(`/admin/partners/${switching.id}/plan`, { body: { plan: switching.billing_plan === 'pro' ? 'standard' : 'pro' } }); toast('Plan changed'); load(); }
          catch (e: any) { toast(e.message, true); }
        }} />
    </>
  );
}

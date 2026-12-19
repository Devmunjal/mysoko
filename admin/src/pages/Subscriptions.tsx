import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { api, fmtDate, rupees } from '../api';
import { Badge, PageHead, SkeletonRows, Tabs, fadeUp } from '../components/ui';

export default function SubscriptionsPage() {
  const [status, setStatus] = useState('');
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => { setRows(null); api(`/admin/subscriptions?status=${status}`).then(setRows).catch(() => setRows([])); }, [status]);
  return (
    <>
      <PageHead title="Tiffin subscriptions" sub="Daily & monthly meal plans customers have bought.">
        <Tabs id="sub" value={status} onChange={setStatus} options={[{ value: '', label: 'All' }, { value: 'active', label: 'Active' }, { value: 'paused', label: 'Paused' }, { value: 'payment_pending', label: 'Awaiting payment' }, { value: 'completed', label: 'Completed' }, { value: 'cancelled', label: 'Cancelled' }]} />
      </PageHead>
      <motion.div className="card" style={{ padding: 0 }} {...fadeUp()}>
        {rows === null ? <SkeletonRows /> : !rows.length ? <div className="empty">No subscriptions.</div> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Customer</th><th>Plan</th><th>Kitchen</th><th>Period</th><th>Meals</th><th>Amount</th><th>Status</th></tr></thead>
            <tbody>{rows.map((s, i) => (
              <motion.tr key={s.id} {...fadeUp(i)}>
                <td>{s.user_name || '—'}<div className="muted small mono">+91 {s.user_phone}</div></td>
                <td><b>{s.plan_name}</b></td>
                <td>{s.partner_name}</td>
                <td className="small">{s.start_date} → {s.end_date}</td>
                <td>
                  <div style={{ width: 120, height: 6, background: '#f1ebe5', borderRadius: 6, overflow: 'hidden' }}>
                    <motion.div style={{ height: '100%', background: 'var(--good)' }} initial={{ width: 0 }} animate={{ width: `${(s.meals_delivered / s.meals_total) * 100}%` }} />
                  </div>
                  <span className="muted small">{s.meals_delivered}/{s.meals_total}</span>
                </td>
                <td>{rupees(s.amount_paise)}<div className="muted small">{s.payment_method} · {s.payment_status}</div></td>
                <td><Badge v={s.status} /><div className="muted small">{fmtDate(s.created_at)}</div></td>
              </motion.tr>
            ))}</tbody>
          </table></div>
        )}
      </motion.div>
    </>
  );
}

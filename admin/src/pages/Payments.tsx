import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { api, fmtDate, rupees } from '../api';
import { Badge, PageHead, SkeletonRows, Tabs, fadeUp } from '../components/ui';

const PURPOSE: Record<string, string> = { order: 'Food order', subscription: 'Tiffin plan', partner_fee: 'Partner subscription' };

export default function PaymentsPage() {
  const [purpose, setPurpose] = useState('');
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => { setRows(null); api(`/admin/payments?purpose=${purpose}`).then(setRows).catch(() => setRows([])); }, [purpose]);
  const paid = (rows || []).filter((r) => r.status === 'paid').reduce((a, r) => a + r.amount_paise, 0);
  return (
    <>
      <PageHead title="Online payments" sub={`Razorpay ledger · ${rupees(paid)} collected in this view`}>
        <Tabs id="pay" value={purpose} onChange={setPurpose} options={[{ value: '', label: 'All' }, { value: 'order', label: 'Orders' }, { value: 'subscription', label: 'Tiffin' }, { value: 'partner_fee', label: 'Partner fees' }]} />
      </PageHead>
      <motion.div className="card" style={{ padding: 0 }} {...fadeUp()}>
        {rows === null ? <SkeletonRows /> : !rows.length ? <div className="empty">No online payments yet.</div> : (
          <div className="table-wrap"><table>
            <thead><tr><th>#</th><th>For</th><th>Payer</th><th>Amount</th><th>Gateway ref</th><th>Status</th><th>Created</th><th>Paid</th></tr></thead>
            <tbody>{rows.map((p, i) => (
              <motion.tr key={p.id} {...fadeUp(i)}>
                <td className="mono">{p.id}</td>
                <td>{PURPOSE[p.purpose]} <span className="muted small">#{p.ref_id}</span></td>
                <td className="small">{p.payer_type} #{p.payer_id}</td>
                <td><b>{rupees(p.amount_paise)}</b></td>
                <td className="mono small">{p.gateway}{p.gateway_payment_id ? ` · ${p.gateway_payment_id}` : ''}</td>
                <td><Badge v={p.status === 'paid' ? 'paid' : p.status === 'created' ? 'pending' : 'cancelled'}>{p.status}</Badge></td>
                <td className="muted small">{fmtDate(p.created_at)}</td>
                <td className="muted small">{fmtDate(p.paid_at)}</td>
              </motion.tr>
            ))}</tbody>
          </table></div>
        )}
      </motion.div>
    </>
  );
}

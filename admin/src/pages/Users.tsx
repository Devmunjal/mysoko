import { motion } from 'motion/react';
import { Ban, LogOut, Search, ShieldCheck, Phone } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, fmtDate, rupees } from '../api';
import { Badge, Confirm, Drawer, PageHead, SkeletonRows, Tabs, fadeUp, useToast } from '../components/ui';

export type AccountAction = { kind: 'users' | 'partners' | 'riders'; id: number; action: string; title: string; message: string; danger?: boolean; reason?: boolean };

export function useAccountAction(after: () => void) {
  const toast = useToast();
  const [pending, setPending] = useState<AccountAction | null>(null);
  const dialog = (
    <Confirm open={!!pending} title={pending?.title || ''} message={pending?.message} danger={pending?.danger} withReason={pending?.reason}
      confirmText={pending?.title.split(' ')[0]} onClose={() => setPending(null)}
      onConfirm={async (reason) => {
        try {
          await api(`/admin/${pending!.kind}/${pending!.id}/${pending!.action}`, { method: 'POST', body: { reason } });
          toast('Done');
          after();
        } catch (e: any) { toast(e.message, true); }
      }} />
  );
  return { ask: setPending, dialog };
}

export default function UsersPage() {
  const [rows, setRows] = useState<any[] | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'' | 'active' | 'blocked'>('');
  const [detail, setDetail] = useState<any | null>(null);

  const load = useCallback(() => {
    const p = new URLSearchParams({ limit: '100' });
    if (q) p.set('q', q);
    if (status) p.set('f_status', status);
    api(`/admin/r/users?${p}`).then((d) => setRows(d.items)).catch(() => setRows([]));
  }, [q, status]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);

  const open = (id: number) => api(`/admin/users/${id}`).then(setDetail);
  const { ask, dialog } = useAccountAction(() => { load(); if (detail) open(detail.id); });

  return (
    <>
      <PageHead title="Customers" sub="Mobile number is the customer’s identity. Block, unblock or force-logout any account.">
        <Tabs id="ustatus" value={status} onChange={setStatus} options={[{ value: '', label: 'All' }, { value: 'active', label: 'Active' }, { value: 'blocked', label: 'Blocked' }]} />
        <div className="search"><Search size={16} /><input className="input" placeholder="Search name or mobile…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </PageHead>
      <motion.div className="card" style={{ padding: 0 }} {...fadeUp()}>
        {rows === null ? <SkeletonRows /> : !rows.length ? <div className="empty">No customers found.</div> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Customer</th><th>Mobile</th><th>Status</th><th>Joined</th><th>Last seen</th><th /></tr></thead>
            <tbody>
              {rows.map((u, i) => (
                <motion.tr key={u.id} className="clickable" onClick={() => open(u.id)} {...fadeUp(i)}>
                  <td><b>{u.name || 'Unnamed'}</b><div className="muted small">{u.email}</div></td>
                  <td className="mono">+91 {u.phone}</td>
                  <td><Badge v={u.status} /></td>
                  <td>{fmtDate(u.created_at)}</td>
                  <td>{fmtDate(u.last_seen_at)}</td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                      {u.status === 'active'
                        ? <button className="btn sm danger" onClick={() => ask({ kind: 'users', id: u.id, action: 'block', title: 'Block customer', message: `+91 ${u.phone} will be logged out everywhere and can't log in again until unblocked.`, danger: true, reason: true })}><Ban size={14} /> Block</button>
                        : <button className="btn sm good" onClick={() => ask({ kind: 'users', id: u.id, action: 'unblock', title: 'Unblock customer', message: 'They will be able to log in with OTP again.' })}><ShieldCheck size={14} /> Unblock</button>}
                    </div>
                  </td>
                </motion.tr>
              ))}
            </tbody>
          </table></div>
        )}
      </motion.div>

      <Drawer open={!!detail} onClose={() => setDetail(null)} title={detail?.name || `+91 ${detail?.phone}`}>
        {detail && (
          <>
            <div className="card">
              <div className="row">
                <span className="thumb" style={{ width: 52, height: 52, borderRadius: 16, fontSize: 22 }}>{(detail.name || '👤')[0]}</span>
                <div className="grow"><b>{detail.name || 'Unnamed'}</b><div className="muted small"><Phone size={12} /> +91 {detail.phone} · {detail.email || 'no email'}</div></div>
                <Badge v={detail.status} />
              </div>
              {detail.block_reason && <p className="badge bad" style={{ marginTop: 12 }}>Reason: {detail.block_reason}</p>}
              <div className="row" style={{ marginTop: 16 }}>
                {detail.status === 'active'
                  ? <button className="btn danger" onClick={() => ask({ kind: 'users', id: detail.id, action: 'block', title: 'Block customer', message: 'Logs them out everywhere and stops OTP login.', danger: true, reason: true })}><Ban size={15} /> Block</button>
                  : <button className="btn good" onClick={() => ask({ kind: 'users', id: detail.id, action: 'unblock', title: 'Unblock customer', message: 'They can log in again.' })}><ShieldCheck size={15} /> Unblock</button>}
                <button className="btn" onClick={() => ask({ kind: 'users', id: detail.id, action: 'logout', title: 'Logout from all devices', message: `Ends ${detail.active_sessions} active session(s). They can log in again with OTP.` })}><LogOut size={15} /> Logout everywhere ({detail.active_sessions})</button>
              </div>
            </div>
            <div className="card"><h3>Addresses</h3>
              {detail.addresses.length ? detail.addresses.map((a: any) => <div key={a.id} className="small" style={{ padding: '6px 0' }}><b>{a.label}</b> — {a.line1}, {a.city} {a.pincode}</div>) : <span className="muted small">None</span>}
            </div>
            <div className="card"><h3>Recent orders</h3>
              <table><tbody>{detail.orders.map((o: any) => <tr key={o.id}><td className="mono">{o.code}</td><td><Badge v={o.status} /></td><td>{rupees(o.total_paise)}</td><td className="muted small">{fmtDate(o.created_at)}</td></tr>)}</tbody></table>
              {!detail.orders.length && <span className="muted small">No orders</span>}
            </div>
            <div className="card"><h3>Tiffin subscriptions</h3>
              {detail.subscriptions.map((s: any) => <div key={s.id} className="row small" style={{ padding: '6px 0' }}><b className="grow">{s.plan_name}</b><Badge v={s.status} /><span className="muted">{s.start_date} → {s.end_date}</span></div>)}
              {!detail.subscriptions.length && <span className="muted small">None</span>}
            </div>
          </>
        )}
      </Drawer>
      {dialog}
    </>
  );
}

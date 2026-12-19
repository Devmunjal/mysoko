import { motion } from 'motion/react';
import { Plus, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, fmtDate } from '../api';
import type { Me } from '../App';
import { Badge, Drawer, Field, PageHead, SkeletonRows, fadeUp, useToast } from '../components/ui';

export function AdminsPage({ me }: { me: Me }) {
  const toast = useToast();
  const [rows, setRows] = useState<any[] | null>(null);
  const [form, setForm] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api('/admin/admins').then(setRows).catch(() => setRows([]));
  useEffect(() => { load(); }, []);
  const update = async (id: number, body: any) => {
    try { setRows(await api(`/admin/admins/${id}`, { method: 'PUT', body })); toast('Updated'); } catch (e: any) { toast(e.message, true); }
  };
  return (
    <>
      <PageHead title="Admin team" sub="Super: everything. Ops: catalogue, orders, partners. Support: tickets & read-only.">
        <button className="btn primary" onClick={() => setForm({ email: '', name: '', password: '', role: 'support' })}><Plus size={16} /> Add admin</button>
      </PageHead>
      <motion.div className="card" style={{ padding: 0 }} {...fadeUp()}>
        {rows === null ? <SkeletonRows /> : (
          <table>
            <thead><tr><th>Admin</th><th>Role</th><th>Status</th><th>Added</th><th /></tr></thead>
            <tbody>{rows.map((a) => (
              <tr key={a.id}>
                <td><b>{a.name || '—'}</b><div className="muted small">{a.email}</div></td>
                <td><select className="input" style={{ width: 120 }} value={a.role} disabled={a.id === me.id} onChange={(e) => update(a.id, { role: e.target.value })}>{['super', 'ops', 'support'].map((r) => <option key={r}>{r}</option>)}</select></td>
                <td><Badge v={a.status} /></td>
                <td className="muted small">{fmtDate(a.created_at)}</td>
                <td>{a.id !== me.id && (a.status === 'active'
                  ? <button className="btn sm danger" onClick={() => update(a.id, { status: 'blocked' })}>Disable</button>
                  : <button className="btn sm good" onClick={() => update(a.id, { status: 'active' })}>Enable</button>)}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </motion.div>
      <Drawer open={!!form} onClose={() => setForm(null)} title="Add admin" footer={<button className="btn primary" disabled={busy} onClick={async () => {
        setBusy(true);
        try { await api('/admin/admins', { body: form }); toast('Admin added'); setForm(null); load(); } catch (e: any) { toast(e.message, true); } finally { setBusy(false); }
      }}>{busy && <Loader2 size={15} className="spin" />} Create</button>}>
        {form && <div className="form-grid">
          <Field label="Name"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
          <Field label="Email"><input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
          <Field label="Password" hint="At least 10 characters"><input className="input" type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></Field>
          <Field label="Role"><select className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>{['super', 'ops', 'support'].map((r) => <option key={r}>{r}</option>)}</select></Field>
        </div>}
      </Drawer>
    </>
  );
}

export function AuditPage() {
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => { api('/admin/audit').then(setRows).catch(() => setRows([])); }, []);
  return (
    <>
      <PageHead title="Audit log" sub="Every admin action, with who did it and from where." />
      <motion.div className="card" style={{ padding: 0 }} {...fadeUp()}>
        {rows === null ? <SkeletonRows /> : (
          <div className="table-wrap"><table>
            <thead><tr><th>When</th><th>Admin</th><th>Action</th><th>Entity</th><th>Details</th><th>IP</th></tr></thead>
            <tbody>{rows.map((l) => (
              <tr key={l.id}>
                <td className="muted small">{fmtDate(l.created_at)}</td>
                <td className="small">{l.admin_email || 'system'}</td>
                <td><span className="badge brand">{l.action}</span></td>
                <td className="small">{l.entity} {l.entity_id && `#${l.entity_id}`}</td>
                <td className="mono small" style={{ maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{JSON.stringify(l.meta)}</td>
                <td className="mono small">{l.ip}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </motion.div>
    </>
  );
}

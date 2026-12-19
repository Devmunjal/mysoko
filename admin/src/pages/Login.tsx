import { motion } from 'motion/react';
import { Loader2, Lock, Mail } from 'lucide-react';
import { useState } from 'react';
import { api, tokens } from '../api';
import type { Me } from '../App';

export default function Login({ onDone }: { onDone: (me: Me) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const d = await api('/admin/auth/login', { body: { email, password } });
      tokens.set(d.tokens);
      onDone(d.admin);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-wrap">
      <motion.form className="card login-card" onSubmit={submit} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25 }}>
        <motion.div className="brand-logo" style={{ width: 56, height: 56, borderRadius: 18, fontSize: 20, marginBottom: 18 }}>
          MS
        </motion.div>
        <h1 style={{ fontSize: 24 }}>Welcome back</h1>
        <p className="muted" style={{ marginTop: 6 }}>Sign in to the My Soko admin console.</p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 20 }}>
          <div className="search"><Mail size={16} /><input className="input" type="email" required autoComplete="username" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div className="search"><Lock size={16} /><input className="input" type="password" required autoComplete="current-password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
          {err && <motion.div className="badge bad" style={{ padding: '8px 12px', borderRadius: 10 }} initial={{ x: -8 }} animate={{ x: [8, -6, 4, 0] }}>{err}</motion.div>}
          <button className="btn primary" style={{ padding: 12 }} disabled={busy}>{busy && <Loader2 size={16} className="spin" />} Sign in</button>
        </div>
      </motion.form>
    </div>
  );
}

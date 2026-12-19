import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Loader2, Smartphone, TrendingUp, Users, Wallet } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, tokens } from '../api';

export default function Login({ cfg, onDone }: { cfg: any; onDone: () => void }) {
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState(['', '', '', '', '', '']);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [timer, setTimer] = useState(0);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => { if (timer > 0) { const t = setTimeout(() => setTimer(timer - 1), 1000); return () => clearTimeout(t); } }, [timer]);

  const send = async () => {
    setErr(''); setBusy(true);
    try {
      await api('/auth/otp/send', { body: { phone, app: 'partner' } });
      setStep('otp'); setTimer(30);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  const verify = async (code: string) => {
    setErr(''); setBusy(true);
    try {
      const d = await api('/auth/otp/verify', { body: { phone, app: 'partner', code } });
      tokens.set(d.tokens);
      onDone();
    } catch (e: any) { setErr(e.message); setOtp(['', '', '', '', '', '']); boxes.current[0]?.focus(); } finally { setBusy(false); }
  };
  const setDigit = (i: number, v: string) => {
    const digits = v.replace(/\D/g, '');
    if (digits.length > 1) { // pasted full code
      const arr = digits.slice(0, 6).split('');
      const next = [...arr, ...Array(6 - arr.length).fill('')];
      setOtp(next);
      if (arr.length === 6) verify(arr.join(''));
      return;
    }
    const next = otp.map((d, j) => (j === i ? digits : d));
    setOtp(next);
    if (digits && i < 5) boxes.current[i + 1]?.focus();
    if (next.every(Boolean)) verify(next.join(''));
  };

  return (
    <div className="login-wrap" style={{ gridTemplateColumns: 'minmax(0,1fr)', background: 'radial-gradient(1000px 600px at 0% 0%, color-mix(in srgb, var(--primary) 22%, transparent), transparent 60%), radial-gradient(800px 500px at 100% 100%, #ffe3c2, transparent 60%), var(--bg)' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 48, maxWidth: 1000, width: '100%', alignItems: 'center' }}>
        <motion.div>
          <div className="brand-logo" style={{ width: 56, height: 56, borderRadius: 18, fontSize: 20, marginBottom: 20 }}>{cfg?.logoUrl ? <img src={cfg.logoUrl} /> : 'MS'}</div>
          <h1 style={{ fontSize: 40, lineHeight: 1.1 }}>Grow your kitchen with <span style={{ color: 'var(--primary)' }}>{cfg?.appName || 'My Soko Partner'}</span></h1>
          <p className="muted" style={{ fontSize: 17 }}>{cfg?.tagline || 'Apni rasoi, apna business'}. Restaurants, home kitchens, grocery & local stores — reach customers in your city.</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 24 }}>
            {[[<Users size={18} />, 'Thousands of hungry customers nearby'], [<TrendingUp size={18} />, 'Daily tiffin subscriptions = steady income'], [<Wallet size={18} />, 'Simple monthly plan, low commission']].map(([icon, t], i) => (
              <motion.div key={i} className="row">
                <span className="stat"><span className="icon">{icon}</span></span><b>{t}</b>
              </motion.div>
            ))}
          </div>
        </motion.div>

        <motion.div className="card login-card" style={{ padding: 28, justifySelf: 'center', overflow: 'hidden' }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25 }}>
          <AnimatePresence mode="wait">
            {step === 'phone' ? (
              <motion.form key="phone" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} onSubmit={(e) => { e.preventDefault(); send(); }}>
                <h2>Partner login</h2>
                <p className="muted small">New here? Enter your mobile number to register your store.</p>
                <div className="search" style={{ marginTop: 18 }}>
                  <Smartphone size={16} />
                  <input className="input" style={{ fontSize: 18, letterSpacing: 1, paddingLeft: 70 }} inputMode="numeric" autoFocus maxLength={10} placeholder="98765 43210" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))} />
                  <span style={{ position: 'absolute', left: 34, top: '50%', transform: 'translateY(-50%)', fontWeight: 600 }}>+91</span>
                </div>
                {err && <motion.div className="badge bad" style={{ marginTop: 12, padding: '8px 12px', whiteSpace: 'normal' }} animate={{ x: [8, -6, 4, 0] }}>{err}</motion.div>}
                <button className="btn primary" style={{ width: '100%', padding: 13, marginTop: 16 }} disabled={busy || phone.length !== 10}>{busy && <Loader2 size={16} className="spin" />} Get OTP</button>
              </motion.form>
            ) : (
              <motion.div key="otp" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
                <button className="btn ghost sm" style={{ marginLeft: -10 }} onClick={() => { setStep('phone'); setErr(''); }}><ArrowLeft size={14} /> Change number</button>
                <h2 style={{ marginTop: 6 }}>Enter OTP</h2>
                <p className="muted small">Sent to +91 {phone}</p>
                <div className="row" style={{ gap: 8, marginTop: 16, flexWrap: 'nowrap' }}>
                  {otp.map((d, i) => (
                    <motion.input key={i} ref={(el) => { boxes.current[i] = el; }} className="input" inputMode="numeric" autoComplete={i === 0 ? 'one-time-code' : 'off'} autoFocus={i === 0} value={d}
                      style={{ width: 48, height: 56, textAlign: 'center', fontSize: 22, fontWeight: 700, padding: 0 }}
                     
                      onChange={(e) => setDigit(i, e.target.value)} onKeyDown={(e) => { if (e.key === 'Backspace' && !otp[i] && i > 0) boxes.current[i - 1]?.focus(); }} />
                  ))}
                </div>
                {err && <motion.div className="badge bad" style={{ marginTop: 12, padding: '8px 12px', whiteSpace: 'normal' }} animate={{ x: [8, -6, 4, 0] }}>{err}</motion.div>}
                <div className="row" style={{ marginTop: 16 }}>
                  {busy && <Loader2 size={16} className="spin" />}
                  <span className="grow" />
                  <button className="btn ghost sm" disabled={timer > 0 || busy} onClick={send}>{timer > 0 ? `Resend in ${timer}s` : 'Resend OTP'}</button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      </div>
    </div>
  );
}

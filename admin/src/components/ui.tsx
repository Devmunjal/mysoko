import { AnimatePresence, motion } from 'motion/react';
import { ImagePlus, Loader2, X, CheckCircle2, AlertCircle } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { uploadImage } from '../api';

// ---------- toast ----------
type Toast = { id: number; text: string; err?: boolean };
const ToastCtx = createContext<(text: string, err?: boolean) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, err?: boolean) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, text, err }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 3200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts">
        <AnimatePresence>
          {items.map((t) => (
            <motion.div key={t.id} className={`toast ${t.err ? 'err' : ''}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
              {t.err ? <AlertCircle size={16} /> : <CheckCircle2 size={16} />} {t.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

// ---------- drawer & modal ----------
export function Drawer({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
          <motion.div className="drawer" initial={{ x: 80, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 80, opacity: 0 }} transition={{ duration: 0.2, ease: 'easeOut' }}>
            <div className="drawer-head">
              <h2 className="grow">{title}</h2>
              <button className="btn ghost icon-btn" onClick={onClose} aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <div className="drawer-body">{children}</div>
            {footer && <div className="drawer-foot">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Confirm({ open, title, message, confirmText = 'Confirm', danger, withReason, onConfirm, onClose }: {
  open: boolean; title: string; message?: string; confirmText?: string; danger?: boolean; withReason?: boolean;
  onConfirm: (reason: string) => Promise<void> | void; onClose: () => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setReason(''); }, [open]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="backdrop center" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
          <motion.div className="modal" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ scale: 0.98, opacity: 0 }} transition={{ duration: 0.2, ease: 'easeOut' }}>
            <h3 style={{ fontSize: 18, marginBottom: 8 }}>{title}</h3>
            {message && <p className="muted small" style={{ marginTop: 0 }}>{message}</p>}
            {withReason && <textarea className="input" placeholder="Reason (shown to the account holder)" value={reason} onChange={(e) => setReason(e.target.value)} style={{ marginBottom: 14 }} />}
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="btn" onClick={onClose}>Cancel</button>
              <button className={`btn ${danger ? 'danger' : 'primary'}`} disabled={busy} onClick={async () => {
                setBusy(true);
                try { await onConfirm(reason); onClose(); } finally { setBusy(false); }
              }}>
                {busy && <Loader2 size={15} className="spin" />} {confirmText}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ---------- inputs ----------
export function Toggle({ on, onChange, disabled }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return <button type="button" className={`toggle ${on ? 'on' : ''}`} disabled={disabled} onClick={(e) => { e.stopPropagation(); onChange(!on); }} aria-pressed={on} />;
}

export function Field({ label, hint, children, full }: { label: string; hint?: string; children: ReactNode; full?: boolean }) {
  return (
    <label className={`field ${full ? 'full' : ''}`}>
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function ColorInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="color-input">
      <input type="color" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'} onChange={(e) => onChange(e.target.value.toUpperCase())} />
      <input type="text" value={value} onChange={(e) => onChange(e.target.value)} maxLength={9} />
    </div>
  );
}

export function ImageInput({ value, onChange }: { value: string; onChange: (url: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  return (
    <div className="img-input">
      <div className="preview" style={value ? { backgroundImage: `url(${value})`, borderStyle: 'solid' } : undefined}>{!value && <ImagePlus size={20} />}</div>
      <div className="row">
        <button type="button" className="btn sm" disabled={busy} onClick={() => ref.current?.click()}>
          {busy ? <Loader2 size={14} className="spin" /> : <ImagePlus size={14} />} {value ? 'Change' : 'Upload'}
        </button>
        {value && <button type="button" className="btn sm ghost" onClick={() => onChange('')}>Remove</button>}
      </div>
      <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={async (e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (!f) return;
        setBusy(true);
        try { onChange(await uploadImage(f)); toast('Image uploaded'); } catch (err: any) { toast(err.message, true); } finally { setBusy(false); }
      }} />
    </div>
  );
}

// ---------- display ----------
const tone: Record<string, string> = {
  active: 'good', approved: 'good', delivered: 'good', resolved: 'good', paid: 'good', published: 'good', true: 'good',
  blocked: 'bad', rejected: 'bad', cancelled: 'bad', closed: '', refunded: 'warn',
  pending: 'warn', placed: 'brand', open: 'brand', paused: 'warn',
  accepted: 'info', preparing: 'info', ready: 'info', out_for_delivery: 'info', completed: 'good', high: 'bad',
};
export function Badge({ v, children }: { v: string; children?: ReactNode }) {
  return (
    <span className={`badge ${tone[v] ?? ''}`}>
      <span className="dot" /> {children ?? String(v).replace(/_/g, ' ')}
    </span>
  );
}

export function Tabs<T extends string>({ value, options, onChange, id }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; id: string }) {
  return (
    <div className="tabs">
      {options.map((o) => (
        <button key={o.value} className={`tab ${value === o.value ? 'active' : ''}`} onClick={() => onChange(o.value)}>
          {value === o.value && <motion.div layoutId={`tab-${id}`} className="pill" transition={{ duration: 0.2, ease: 'easeOut' }} />}
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <motion.div className="page-head" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}>
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      <div className="row">{children}</div>
    </motion.div>
  );
}

export function SkeletonRows({ n = 6 }: { n?: number }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 12 }}>
      {Array.from({ length: n }).map((_, i) => <div key={i} className="skeleton" style={{ height: 40 }} />)}
    </div>
  );
}

// Lists and cards appear instantly — no per-item animation (kept as a no-op so call sites stay simple).
export const fadeUp = (_i = 0) => ({});

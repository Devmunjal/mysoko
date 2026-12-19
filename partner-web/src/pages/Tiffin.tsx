import { AnimatePresence, motion } from 'motion/react';
import { Bike, Check, Loader2, Plus, Phone, MapPin } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, rupees } from '../api';
import { Drawer, Field, ImageInput, PageHead, SkeletonRows, Tabs, Toggle, fadeUp, useToast } from '../components/ui';

const MEALS: Record<string, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', lunch_dinner: 'Lunch + Dinner' };
const blank = { name: '', description: '', meal_type: 'lunch', duration_days: 26, meals_per_day: 1, price_paise: 0, menu_preview: '', image_url: '', is_veg: true, active: true };

export default function Tiffin() {
  const toast = useToast();
  const [tab, setTab] = useState<'today' | 'plans'>('today');
  const [data, setData] = useState<any | null>(null);
  const today: any[] | null = data ? data.subscribers : null;
  const [plans, setPlans] = useState<any[] | null>(null);
  const [offers, setOffers] = useState<{ minDays: number; pct: number }[]>([]);
  useEffect(() => { api('/config/user').then((d) => setOffers(d.config?.tiffin?.longPassOffers ?? [])).catch(() => {}); }, []);
  const [edit, setEdit] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => {
    api('/partner/subscriptions/today').then(setData).catch(() => setData({ subscribers: [], batches: [], cutoffs: {} }));
    api('/partner/plans').then(setPlans).catch(() => setPlans([]));
  };
  useEffect(load, []);

  const deliver = async (s: any, slot: string) => {
    setData((d: any) => ({ ...d, subscribers: d.subscribers.map((x: any) => (x.id === s.id ? { ...x, done_slots: [...x.done_slots, slot] } : x)) }));
    try { await api(`/partner/subscriptions/${s.id}/deliver`, { body: { slot } }); toast(`Tiffin delivered to ${s.customer_name || s.customer_phone}`); } catch (e: any) { toast(e.message, true); load(); }
  };
  const slotsFor = (t: string) => (t === 'lunch_dinner' ? ['lunch', 'dinner'] : [t]);
  const slotState = (s: any, slot: string) => {
    if (s.done_slots.includes(slot)) return 'done';
    if (s.skipped_slots.includes(slot)) return 'skipped';
    if (s.paused_today) return 'paused';
    const r = s.with_rider.find((x: any) => x.slot === slot);
    return r ? (r.status === 'failed' ? 'failed' : 'rider') : 'due';
  };
  const callRider = async (slot: string) => {
    try { const r = await api('/partner/tiffin/batches', { body: { slot } }); toast(`${r.tiffins} tiffins sent to My Soko riders`); load(); } catch (e: any) { toast(e.message, true); }
  };
  const closeSlot = async (slot: string) => {
    if (!confirm(`Kitchen closed for ${slot} today? Nobody loses a meal — every pass runs one meal longer.`)) return;
    try { const r = await api('/partner/tiffin/close', { body: { date: data.date, slot } }); toast(`${r.skipped} tiffins moved to the end of their pass`); load(); } catch (e: any) { toast(e.message, true); }
  };
  const slotsToday: string[] = Array.from(new Set((today || []).flatMap((s: any) => slotsFor(s.meal_type))));

  return (
    <>
      <PageHead title="Tiffin service" sub="Monthly meal plans and today’s deliveries.">
        <Tabs id="tif" value={tab} onChange={setTab} options={[{ value: 'today', label: `Today’s tiffins${today ? ` (${today.length})` : ''}` }, { value: 'plans', label: 'My plans' }]} />
        {tab === 'plans' && <button className="btn primary" onClick={() => setEdit({ ...blank })}><Plus size={16} /> New plan</button>}
      </PageHead>
      {tab === 'today' ? (
        today === null ? <SkeletonRows /> : !today.length ? <div className="card empty"><div style={{ fontSize: 48 }}>🍱</div>No tiffins due today.</div> : (
          <>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', marginBottom: 16 }}>
            {slotsToday.map((slot) => {
              const n = today.filter((s: any) => slotState(s, slot) === 'due').length;
              const cutoff = data.cutoffs?.[slot] ? new Date(data.cutoffs[slot]) : null;
              const locked = cutoff && cutoff > new Date();
              const batches = (data.batches || []).filter((b: any) => b.slot === slot);
              return (
                <div key={slot} className="card" style={{ background: 'var(--soft, #fff4ec)' }}>
                  <div className="row"><b className="grow">{MEALS[slot]} · {n} to send</b>{n > 0 && !batches.length && <button className="btn sm ghost" onClick={() => closeSlot(slot)}>Kitchen closed?</button>}</div>
                  {locked ? <div className="small muted" style={{ marginTop: 6 }}>Customers can skip until {cutoff!.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })} — final count after that.</div>
                    : n > 0 && <button className="btn primary" style={{ marginTop: 8 }} onClick={() => callRider(slot)}><Bike size={16} /> Call My Soko rider · {n} tiffins</button>}
                  {batches.map((b: any) => <div key={b.id} className="small" style={{ marginTop: 6 }}>🛵 Batch #{b.id}: {b.rider_name || 'finding a rider'} · {b.delivered}/{b.drops} delivered{b.status === 'picked' ? ' · on the way' : b.status === 'done' ? ' · done' : ''}</div>)}
                </div>
              );
            })}
          </div>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))' }}>
            {today.map((s: any, i: number) => {
              const slots = slotsFor(s.meal_type);
              const done = slots.every((x) => !['due', 'rider'].includes(slotState(s, x)));
              return (
                <motion.div key={s.id} className="card" {...fadeUp(i)} animate={{ opacity: done ? 0.65 : 1, y: 0 }}>
                  <div className="row"><b className="grow">{s.customer_name || 'Customer'}</b><span className="badge">{s.plan_name}</span></div>
                  <div className="small muted" style={{ marginTop: 6 }}><Phone size={12} /> +91 {s.customer_phone}</div>
                  <div className="small muted"><MapPin size={12} /> {s.address.line1}, {s.address.city}</div>
                  <div style={{ margin: '12px 0 6px', height: 6, background: '#f1ebe5', borderRadius: 6, overflow: 'hidden' }}>
                    <motion.div style={{ height: '100%', background: 'var(--good)' }} initial={{ width: 0 }} animate={{ width: `${(s.meals_delivered / s.meals_total) * 100}%` }} />
                  </div>
                  <div className="muted small">{s.meals_delivered}/{s.meals_total} meals · ends {s.end_date}</div>
                  <div className="row" style={{ marginTop: 12 }}>
                    {slots.map((slot) => {
                      const st = slotState(s, slot);
                      if (st === 'due') return <motion.button key={slot} className="btn sm primary" onClick={() => deliver(s, slot)}><Check size={14} /> Deliver {slot}</motion.button>;
                      const txt = { done: `${slot} delivered`, skipped: `${slot} skipped by customer`, paused: 'pass paused today', rider: `${slot} · with rider`, failed: `${slot} · rider couldn't deliver` }[st];
                      return <motion.span key={slot} className={`badge ${st === 'done' ? 'good' : st === 'failed' ? 'bad' : ''}`}>{st === 'done' && <Check size={12} />} {txt}</motion.span>;
                    })}
                  </div>
                </motion.div>
              );
            })}
          </div>
          </>
        )
      ) : plans === null ? <SkeletonRows /> : (
        <>
        {offers.length > 0 && (
          <div className="card small" style={{ marginBottom: 16, background: 'var(--good-50, #eefaf3)', border: 'none' }}>
            <b>Long-pass offer:</b> {offers.map((o) => `${o.minDays}+ day passes get ${o.pct}% off`).join(', ')}. The discount comes off your plan price (commission and GST are on the discounted price). Longer passes bring you steady, prepaid orders.
          </div>
        )}
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))' }}>
          <AnimatePresence>
            {plans.map((p, i) => (
              <motion.div key={p.id} className="card" {...fadeUp(i)} style={{ cursor: 'pointer', opacity: p.active ? 1 : 0.6 }} onClick={() => setEdit({ ...p })}>
                <div className="row"><span className="badge brand">{MEALS[p.meal_type]}</span><span className="grow" />{!p.active && <span className="badge">Paused</span>}</div>
                <h3 style={{ margin: '10px 0 4px' }}>{p.name}</h3>
                <div className="muted small">{p.description}</div>
                <div className="row" style={{ marginTop: 12 }}><b style={{ fontSize: 22 }}>{rupees(p.price_paise)}</b><span className="muted small">/ {p.duration_days} days · {rupees(Math.round(p.price_paise / (p.duration_days * p.meals_per_day)))} per meal</span></div>
                <div className="badge good" style={{ marginTop: 10 }}>{p.active_subscribers} active subscribers</div>
              </motion.div>
            ))}
          </AnimatePresence>
          {!plans.length && <div className="card empty">Create a monthly plan — students & office-goers love them.</div>}
        </div>
        </>
      )}
      <Drawer open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit plan' : 'New tiffin plan'} footer={<button className="btn primary" disabled={busy} onClick={async () => {
        setBusy(true);
        try {
          const body = Object.fromEntries(Object.keys(blank).map((k) => [k, edit[k]]));
          if (edit.id) await api(`/partner/plans/${edit.id}`, { method: 'PUT', body }); else await api('/partner/plans', { body });
          toast('Plan saved'); setEdit(null); load();
        } catch (e: any) { toast(e.message, true); } finally { setBusy(false); }
      }}>{busy && <Loader2 size={15} className="spin" />} Save plan</button>}>
        {edit && <div className="form-grid">
          <Field label="Plan name" full><input className="input" placeholder="Student Lunch – Monthly" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
          <Field label="Description" full><input className="input" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
          <Field label="Meal"><select className="input" value={edit.meal_type} onChange={(e) => setEdit({ ...edit, meal_type: e.target.value, meals_per_day: e.target.value === 'lunch_dinner' ? 2 : 1 })}>{Object.entries(MEALS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
          <Field label="Number of days"><input className="input" type="number" value={edit.duration_days} onChange={(e) => setEdit({ ...edit, duration_days: Number(e.target.value) })} /></Field>
          <Field label="Total price (₹)"><input className="input" type="number" value={edit.price_paise / 100 || ''} onChange={(e) => setEdit({ ...edit, price_paise: Math.round(Number(e.target.value) * 100) })} /></Field>
          <Field label="Per meal"><div className="input" style={{ background: '#faf6f2' }}>{rupees(Math.round(edit.price_paise / Math.max(1, edit.duration_days * edit.meals_per_day)))}</div></Field>
          <Field label="Weekly menu" full hint="Customers see this before subscribing"><textarea className="input" value={edit.menu_preview} onChange={(e) => setEdit({ ...edit, menu_preview: e.target.value })} /></Field>
          <Field label="Photo" full><ImageInput value={edit.image_url} onChange={(v) => setEdit({ ...edit, image_url: v })} /></Field>
          <Field label="Veg"><div><Toggle on={edit.is_veg} onChange={(v) => setEdit({ ...edit, is_veg: v })} /></div></Field>
          <Field label="Accepting new subscribers"><div><Toggle on={edit.active} onChange={(v) => setEdit({ ...edit, active: v })} /></div></Field>
        </div>}
      </Drawer>
    </>
  );
}

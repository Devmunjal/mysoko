import { motion } from 'motion/react';
import { BadgeCheck, CheckCircle2, Loader2, Rocket, ShieldAlert, Store, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, fmtDate, rupees } from '../api';
import type { Partner } from '../App';
import { Confirm, PageHead, fadeUp, useToast } from '../components/ui';

export default function Billing({ me, reload, blocked }: { me: Partner; reload: () => void; blocked?: boolean }) {
  const toast = useToast();
  const [d, setD] = useState<any>(null);
  const [months, setMonths] = useState(1);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [plan, setPlan] = useState<any>(null);
  const [switchTo, setSwitchTo] = useState<'standard' | 'pro' | null>(null);
  const load = () => { api('/partner/billing').then(setD).catch(() => {}); api('/partner/plan').then(setPlan).catch(() => {}); };
  const doSwitch = async () => {
    try { setPlan(await api('/partner/plan', { body: { plan: switchTo } })); toast(switchTo === 'pro' ? 'You are on Pro now — pay the first month to unlock the lower rate' : 'You are on Standard now'); load(); reload(); }
    catch (e: any) { toast(e.message, true); }
  };

  useEffect(() => {
    load();
    // Returning from Razorpay: ?pid=..&status=..
    const p = new URLSearchParams(window.location.search);
    const pid = p.get('pid');
    if (!pid) return;
    window.history.replaceState({}, '', window.location.pathname);
    setConfirming(true);
    let tries = 0;
    const poll = async () => {
      try {
        const r = await api(`/partner/payments/${pid}`);
        if (r.status === 'paid') { toast('Payment received — thank you! 🎉'); setConfirming(false); load(); reload(); return; }
        if (r.status !== 'created' || ++tries > 10) { toast('Payment not completed', true); setConfirming(false); return; }
      } catch { /* retry */ }
      setTimeout(poll, 2000);
    };
    poll();
  }, []);

  const pay = async () => {
    setBusy(true);
    try {
      const r = await api('/partner/billing/pay', { body: { months, return_to: 'web' } });
      window.location.href = r.url; // Razorpay hosted checkout (UPI, cards, netbanking)
    } catch (e: any) { toast(e.message, true); setBusy(false); }
  };

  if (!d) return <div className="skeleton" style={{ height: 300 }} />;
  const overdue = d.daysLeft < 0;
  const isPro = d.plan === 'pro';
  return (
    <>
      {!blocked && <PageHead title="Plan & billing" sub="Same two plans for every partner. Standard for everyone; Pro once you cross the monthly order mark." />}
      {!blocked && plan && <PlanPicker plan={plan} onSwitch={setSwitchTo} />}
      <Confirm open={!!switchTo} title={switchTo === 'pro' ? 'Switch to Pro' : 'Switch to Standard'}
        message={switchTo === 'pro'
          ? `${rupees(plan?.options.proFeePaise)} per month + ${plan?.options.proCommissionPct}% on delivered orders. Until the first month is paid, orders are charged ${plan?.options.standardCommissionPct}%. You can switch again after ${plan?.options.switchEveryDays} days.`
          : `No monthly fee. ${plan?.options.standardCommissionPct}% on the food value of delivered orders, delivery included. You can switch again after ${plan?.options.switchEveryDays} days.`}
        confirmText="Switch" onClose={() => setSwitchTo(null)} onConfirm={doSwitch} />
      {!isPro && !blocked ? null : <>
      {blocked && (
        <motion.div className="card row" style={{ background: 'var(--bad-50)', border: 'none', marginBottom: 16 }}>
          <ShieldAlert color="var(--bad)" />
          <div className="grow"><b>Your store is paused</b><div className="small">{me.block_reason || 'Your Pro plan fee is due.'} Pay below — your store goes live again instantly.</div></div>
        </motion.div>
      )}
      {confirming && <div className="card row" style={{ marginBottom: 16 }}><Loader2 className="spin" /> Confirming your payment…</div>}
      <div className="grid g2">
        <motion.div className="card" {...fadeUp(0)} style={{ background: `linear-gradient(140deg, var(--primary), color-mix(in srgb, var(--primary) 60%, #000))`, color: '#fff', border: 'none' }}>
          <div className="row"><Wallet /><b className="grow">Pro plan fee</b>{overdue ? <span className="badge bad">Not paid</span> : <span className="badge good">Paid</span>}</div>
          <div style={{ fontSize: 40, fontWeight: 800, margin: '18px 0 2px' }}>{rupees(d.monthlyFeePaise)}<span style={{ fontSize: 16, opacity: 0.8 }}> / month</span></div>
          <div style={{ opacity: 0.9 }}>{overdue ? `Pay to unlock ${plan?.commissionPct ?? ''}% — orders are charged ${plan?.options?.standardCommissionPct ?? 15}% until then` : `Pro rate active till ${d.paidUntil} · ${d.daysLeft} days left`}</div>
        </motion.div>
        <motion.div className="card" {...fadeUp(1)}>
          <h3>Pay online</h3>
          <div className="row" style={{ gap: 8 }}>
            {[1, 3, 6, 12].map((m) => (
              <motion.button key={m} className="btn" style={{ flex: 1, flexDirection: 'column', padding: 12, borderColor: months === m ? 'var(--primary)' : undefined, background: months === m ? 'var(--primary-50)' : undefined }} onClick={() => setMonths(m)}>
                <b>{m} mo</b><span className="small muted">{rupees(d.monthlyFeePaise * m)}</span>
              </motion.button>
            ))}
          </div>
          <button className="btn primary" style={{ width: '100%', padding: 13, marginTop: 14 }} disabled={busy} onClick={pay}>{busy && <Loader2 size={16} className="spin" />} Pay {rupees(d.monthlyFeePaise * months)} · UPI / Card / Netbanking</button>
          <p className="muted small" style={{ marginBottom: 0 }}>Secured by Razorpay. You can also pay cash/UPI to our team — they’ll record it for you.</p>
        </motion.div>
      </div>
      <motion.div className="card" style={{ marginTop: 16 }} {...fadeUp(2)}>
        <h3>Payment history</h3>
        {!d.payments.length ? <span className="muted small">No payments yet</span> : (
          <table><thead><tr><th>Amount</th><th>Months</th><th>Period</th><th>Method</th><th>Paid on</th></tr></thead>
            <tbody>{d.payments.map((p: any) => <tr key={p.id}><td><CheckCircle2 size={14} color="var(--good)" /> <b>{rupees(p.amount_paise)}</b></td><td>{p.months}</td><td className="small">{p.period_from} → {p.period_to}</td><td><span className="badge">{p.method}</span></td><td className="muted small">{fmtDate(p.created_at)}</td></tr>)}</tbody>
          </table>
        )}
      </motion.div>
      </>}
    </>
  );
}

function PlanPicker({ plan, onSwitch }: { plan: any; onSwitch: (p: 'standard' | 'pro') => void }) {
  const o = plan.options;
  const cmp = plan.compare;
  const locked = plan.canSwitchAt ? `You can switch again on ${fmtDate(plan.canSwitchAt)}` : '';
  const cheaper = cmp.proPaise < cmp.standardPaise ? 'pro' : 'standard';
  const cards = [
    { key: 'standard' as const, icon: <Store size={18} />, name: 'Standard', price: <>{o.standardCommissionPct}%<small> per order</small></>, points: ['No monthly fee', 'My Soko rider delivery included', 'Weekly payouts'], cost: cmp.standardPaise },
    { key: 'pro' as const, icon: <Rocket size={18} />, name: 'Pro', price: <>{rupees(o.proFeePaise)}<small> / month + {o.proCommissionPct}%</small></>, points: [`For ${o.proMinOrders}+ delivered orders a month`, 'Lower commission on every order', 'Unpaid month? You just pay the Standard rate'], cost: cmp.proPaise },
  ];
  return (
    <>
      <div className="grid g2" style={{ marginBottom: 16 }}>
        {cards.map((c, i) => {
          const current = plan.plan === c.key;
          return (
            <motion.div key={c.key} className="card" {...fadeUp(i)} style={{ borderColor: current ? 'var(--primary)' : undefined, borderWidth: current ? 2 : 1, position: 'relative' }}>
              {current && <span className="badge good" style={{ position: 'absolute', top: 14, right: 14 }}><BadgeCheck size={13} /> Your plan</span>}
              <div className="row">{c.icon}<b style={{ fontSize: 18 }}>{c.name}</b></div>
              <div style={{ fontSize: 32, fontWeight: 800, margin: '12px 0' }}>{c.price}</div>
              {c.points.map((p) => <div key={p} className="small" style={{ padding: '3px 0' }}><CheckCircle2 size={13} color="var(--good)" /> {p}</div>)}
              {cmp.basedOn && <div className="small muted" style={{ marginTop: 10 }}>For your {plan.lastMonth.orders} orders in {cmp.basedOn}: <b style={{ color: 'var(--text)' }}>{rupees(c.cost)}</b>{cheaper === c.key && plan.lastMonth.orders > 0 && <span className="badge good" style={{ marginLeft: 6 }}>cheaper</span>}</div>}
              {!current && (() => {
                const notYet = c.key === 'pro' && !plan.proEligible ? `Unlocks at ${o.proMinOrders} orders a month (you had ${plan.lastMonth.orders})` : '';
                return <button className="btn primary" style={{ width: '100%', marginTop: 14 }} disabled={!!locked || !!notYet} onClick={() => onSwitch(c.key)}>{locked || notYet || `Switch to ${c.name}`}</button>;
              })()}
            </motion.div>
          );
        })}
      </div>
      <motion.div className="card" {...fadeUp(2)} style={{ marginBottom: 16 }}>
        <h3>This month so far</h3>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(4,1fr)' }}>
          <div><div className="muted small">Delivered orders</div><b style={{ fontSize: 22 }}>{plan.thisMonth.orders}</b></div>
          <div><div className="muted small">Food value</div><b style={{ fontSize: 22 }}>{rupees(plan.thisMonth.gmvPaise)}</b></div>
          <div><div className="muted small">Commission ({plan.effectivePct}%)</div><b style={{ fontSize: 22 }}>{rupees(plan.thisMonth.commissionPaise)}</b></div>
          <div><div className="muted small">Tiffin meals · commission ({o.tiffinCommissionPct}%)</div><b style={{ fontSize: 22 }}>{plan.thisMonth.tiffinMeals} · {rupees(plan.thisMonth.tiffinCommissionPaise)}</b></div>
        </div>
        {cmp.breakEvenOrders > 0 && <p className="muted small" style={{ marginBottom: 0 }}>With your average order of {rupees(cmp.avgOrderPaise)}, both plans cost the same at about <b>{cmp.breakEvenOrders} orders a month</b>. Fewer → Standard is cheaper. More → Pro is cheaper.</p>}
      </motion.div>
    </>
  );
}

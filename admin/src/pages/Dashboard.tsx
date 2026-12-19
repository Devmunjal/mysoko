import { motion } from 'motion/react';
import { IndianRupee, ShoppingBag, Store, Users, CalendarClock, LifeBuoy, Activity, UserX } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api, rupees, fmtDate } from '../api';
import { Badge, PageHead, fadeUp } from '../components/ui';

function Stat({ icon, label, value, i, to }: { icon: ReactNode; label: string; value: ReactNode; i: number; to?: string }) {
  const body = (
    <motion.div className="card stat" {...fadeUp(i)}>
      <div className="label"><span className="icon">{icon}</span>{label}</div>
      <div className="value">{value}</div>
    </motion.div>
  );
  return to ? <Link to={to}>{body}</Link> : body;
}

// Single-series bar chart: one brand colour, 4px rounded tops, hover tooltip per bar, no legend.
function OrdersChart({ data }: { data: { day: string; orders: number; gmv_paise: number }[] }) {
  const max = Math.max(1, ...data.map((d) => d.orders));
  return (
    <div>
      <div className="bars" role="img" aria-label="Orders per day, last 14 days">
        {data.map((d) => (
          <div className="bar-col" key={d.day}>
            <motion.div className="bar" initial={{ height: 0 }} animate={{ height: `${(d.orders / max) * 100}%` }} transition={{ duration: 0.3, ease: 'easeOut' }} />
            <div className="bar-tip">
              <b>{new Date(d.day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</b> · {d.orders} orders · {rupees(d.gmv_paise)}
            </div>
          </div>
        ))}
      </div>
      <div className="bar-axis">
        {data.map((d, i) => <span key={d.day}>{i % 2 === 0 ? new Date(d.day).getDate() : ''}</span>)}
      </div>
      <details style={{ marginTop: 10 }}>
        <summary className="muted small" style={{ cursor: 'pointer' }}>View as table</summary>
        <table style={{ marginTop: 8 }}>
          <thead><tr><th>Day</th><th>Orders</th><th>GMV</th></tr></thead>
          <tbody>{data.map((d) => <tr key={d.day}><td>{d.day}</td><td>{d.orders}</td><td>{rupees(d.gmv_paise)}</td></tr>)}</tbody>
        </table>
      </details>
    </div>
  );
}

export default function Dashboard() {
  const [d, setD] = useState<any>(null);
  useEffect(() => {
    const load = () => api('/admin/dashboard').then(setD).catch(() => {});
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, []);

  if (!d) return <div className="grid g4">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="skeleton" style={{ height: 104 }} />)}</div>;

  return (
    <>
      <PageHead title="Namaste 👋" sub="Here’s what’s cooking on My Soko today." />
      <div className="grid g4">
        <Stat i={0} icon={<ShoppingBag size={16} />} label="Orders today" value={d.ordersToday} to="/orders" />
        <Stat i={1} icon={<IndianRupee size={16} />} label="GMV today" value={rupees(d.gmvTodayPaise)} />
        <Stat i={2} icon={<Activity size={16} />} label="Live orders" value={d.activeOrders} to="/orders" />
        <Stat i={3} icon={<CalendarClock size={16} />} label="Active tiffins" value={d.activeSubscriptions} to="/subscriptions" />
        <Stat i={4} icon={<Users size={16} />} label="Customers" value={d.users} to="/users" />
        <Stat i={5} icon={<Store size={16} />} label="Live partners" value={<>{d.partners} {d.pendingPartners > 0 && <span className="badge warn" style={{ fontSize: 12 }}>{d.pendingPartners} pending</span>}</>} to="/partners" />
        <Stat i={6} icon={<LifeBuoy size={16} />} label="Open tickets" value={d.openTickets} to="/support" />
        <Stat i={7} icon={<UserX size={16} />} label="Blocked customers" value={d.blockedUsers} to="/users" />
      </div>
      <div className="grid g2" style={{ marginTop: 16 }}>
        <motion.div className="card" {...fadeUp(8)}>
          <h3>Orders · last 14 days</h3>
          <OrdersChart data={d.last14} />
        </motion.div>
        <motion.div className="card" {...fadeUp(9)}>
          <h3>Latest orders</h3>
          <table>
            <tbody>
              {d.recentOrders.map((o: any) => (
                <tr key={o.id}>
                  <td><b className="mono">{o.code}</b><div className="muted small">{o.partner_name}</div></td>
                  <td><Badge v={o.status} /></td>
                  <td style={{ textAlign: 'right' }}><b>{rupees(o.total_paise)}</b><div className="muted small">{fmtDate(o.created_at)}</div></td>
                </tr>
              ))}
              {!d.recentOrders.length && <tr><td className="empty">No orders yet</td></tr>}
            </tbody>
          </table>
        </motion.div>
      </div>
    </>
  );
}

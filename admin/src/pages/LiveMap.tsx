import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { motion } from 'motion/react';
import { Battery, Bike, Crosshair, Store } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { Badge, PageHead, Tabs, fadeUp, useToast } from '../components/ui';
import { ago } from './Riders';

const STALE_SEC = 120;
const DEFAULT_CENTER: L.LatLngTuple = [26.7856, 79.0158]; // Etawah

type Rider = {
  id: number; name: string; phone: string; city: string; vehicle_no: string; is_online: boolean;
  lat: number | null; lng: number | null; heading: number | null; battery: number | null; location_age_sec: number | null; orders: any[];
};

function riderState(r: Rider): 'busy' | 'free' | 'stale' | 'offline' {
  if (!r.is_online) return 'offline';
  if (r.location_age_sec == null || r.location_age_sec > STALE_SEC) return 'stale';
  return r.orders.length ? 'busy' : 'free';
}
const COLORS = { busy: '#FF6B35', free: '#2BB673', stale: '#B7791F', offline: '#9AA0A6' };
const LABEL = { busy: 'On delivery', free: 'Free', stale: 'No signal', offline: 'Offline' };

function riderIcon(r: Rider) {
  const c = COLORS[riderState(r)];
  const initials = (r.name || '?').split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  return L.divIcon({
    className: '',
    iconSize: [38, 38],
    iconAnchor: [19, 19],
    html: `<div class="rider-pin" style="--c:${c}"><span>${initials}</span>${r.orders.length ? `<b>${r.orders.length}</b>` : ''}</div>`,
  });
}
const shopIcon = L.divIcon({ className: '', iconSize: [28, 28], iconAnchor: [14, 14], html: '<div class="shop-pin">🏪</div>' });

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export default function LiveMapPage() {
  const toast = useToast();
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layers = useRef<{ riders: Map<number, L.Marker>; shops: L.LayerGroup } | null>(null);
  const fitted = useRef(false);
  const [data, setData] = useState<{ riders: Rider[]; unassigned: any[] } | null>(null);
  const [filter, setFilter] = useState<'online' | 'all'>('online');

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, { zoomControl: true }).setView(DEFAULT_CENTER, 13);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(m);
    map.current = m;
    layers.current = { riders: new Map(), shops: L.layerGroup().addTo(m) };
    return () => { m.remove(); map.current = null; layers.current = null; };
  }, []);

  const load = useCallback(() => api('/admin/riders/live').then(setData).catch(() => {}), []);
  useEffect(() => { load(); const t = setInterval(load, 8000); return () => clearInterval(t); }, [load]);

  // Sync markers with data: move existing ones smoothly, add/remove as needed.
  useEffect(() => {
    const m = map.current, ly = layers.current;
    if (!m || !ly || !data) return;
    const seen = new Set<number>();
    data.riders.filter((r) => r.lat != null && r.lng != null && (filter === 'all' || r.is_online)).forEach((r) => {
      seen.add(r.id);
      const pos: L.LatLngTuple = [r.lat!, r.lng!];
      const popup = `<b>${esc(r.name || r.phone)}</b><br/>${LABEL[riderState(r)]} · ${ago(r.location_age_sec)}<br/>${r.battery != null ? `🔋 ${r.battery}%<br/>` : ''}${r.orders.map((o) => `#${esc(o.code)} · ${esc(o.status.replace(/_/g, ' '))} · ${esc(o.pickup.name)}`).join('<br/>')}<br/><a href="tel:${esc(r.phone)}">📞 +91 ${esc(r.phone)}</a>`;
      const existing = ly.riders.get(r.id);
      if (existing) { existing.setLatLng(pos).setIcon(riderIcon(r)).setPopupContent(popup); }
      else ly.riders.set(r.id, L.marker(pos, { icon: riderIcon(r) }).bindPopup(popup).addTo(m));
    });
    for (const [id, mk] of ly.riders) if (!seen.has(id)) { mk.remove(); ly.riders.delete(id); }
    ly.shops.clearLayers();
    data.unassigned.filter((o) => o.lat != null).forEach((o) => L.marker([o.lat, o.lng], { icon: shopIcon }).bindPopup(`<b>${esc(o.partner_name)}</b><br/>#${esc(o.code)} waiting for a rider`).addTo(ly.shops));
    if (!fitted.current) {
      const pts = [...ly.riders.values()].map((mk) => mk.getLatLng());
      if (pts.length) { m.fitBounds(L.latLngBounds(pts).pad(0.3), { maxZoom: 15 }); fitted.current = true; }
    }
  }, [data, filter]);

  const focus = (r: Rider) => { if (r.lat != null) { map.current?.flyTo([r.lat, r.lng!], 16, { duration: 0.8 }); layers.current?.riders.get(r.id)?.openPopup(); } };
  const assign = async (orderId: number, riderId: string) => {
    try { await api(`/admin/orders/${orderId}/assign`, { body: { rider_id: riderId ? Number(riderId) : null } }); toast('Rider assigned'); load(); }
    catch (e: any) { toast(e.message, true); }
  };

  const riders = (data?.riders || []).filter((r) => filter === 'all' || r.is_online);
  const counts = { busy: 0, free: 0, stale: 0, offline: 0 };
  (data?.riders || []).forEach((r) => counts[riderState(r)]++);

  return (
    <>
      <PageHead title="Live rider map" sub="Updates every few seconds. Orange = on delivery, green = free, amber = online but no GPS signal for 2+ min.">
        <Tabs id="mapf" value={filter} onChange={setFilter} options={[{ value: 'online', label: 'Online riders' }, { value: 'all', label: 'Everyone' }]} />
      </PageHead>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(4,1fr)', marginBottom: 16 }}>
        {(['free', 'busy', 'stale', 'offline'] as const).map((k, i) => (
          <motion.div key={k} className="card stat" {...fadeUp(i)}><div className="muted small"><span className="dot" style={{ color: COLORS[k] }} /> {LABEL[k]}</div><b style={{ fontSize: 26 }}>{counts[k]}</b></motion.div>
        ))}
      </div>
      <div className="map-layout">
        <motion.div className="card map-card" {...fadeUp(1)}><div ref={el} className="map" /></motion.div>
        <div className="map-side">
          <motion.div className="card" {...fadeUp(2)}>
            <h3>Waiting for a rider · {data?.unassigned.length ?? 0}</h3>
            {!data?.unassigned.length ? <div className="muted small">Every accepted order has a rider 🎉</div> : data.unassigned.map((o) => (
              <div key={o.id} className="map-row">
                <Store size={16} />
                <div className="grow"><b className="mono">{o.code}</b> <Badge v={o.status} /><div className="muted small">{o.partner_name} · {o.city}</div></div>
                <select className="input" style={{ width: 130 }} value="" onChange={(e) => assign(o.id, e.target.value)}>
                  <option value="">Assign…</option>
                  {(data.riders || []).filter((r) => r.is_online && (!r.city || r.city.toLowerCase() === String(o.city).toLowerCase())).map((r) => <option key={r.id} value={r.id}>{r.name} ({r.orders.length})</option>)}
                </select>
              </div>
            ))}
          </motion.div>
          <motion.div className="card" {...fadeUp(3)}>
            <h3>Riders · {riders.length}</h3>
            {!riders.length ? <div className="muted small">No riders online right now.</div> : riders.map((r) => {
              const st = riderState(r);
              return (
                <div key={r.id} className="map-row clickable" onClick={() => focus(r)}>
                  <span className="rider-dot" style={{ background: COLORS[st] }}><Bike size={14} color="#fff" /></span>
                  <div className="grow">
                    <b>{r.name || r.phone}</b> <span className="muted small">{r.city}</span>
                    <div className="muted small">{LABEL[st]} · {ago(r.location_age_sec)}{r.battery != null && <> · <Battery size={12} /> {r.battery}%</>}</div>
                    {r.orders.map((o) => <div key={o.id} className="small"><span className="mono">#{o.code}</span> {o.status.replace(/_/g, ' ')} · {o.pickup.name}</div>)}
                  </div>
                  {r.lat != null && <Crosshair size={16} className="muted" />}
                </div>
              );
            })}
          </motion.div>
        </div>
      </div>
    </>
  );
}

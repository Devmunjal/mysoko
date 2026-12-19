import { motion } from 'motion/react';
import { Clock, Loader2, XCircle, MapPin } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import type { Partner } from '../App';
import { Field, ImageInput, PageHead, Toggle, useToast } from '../components/ui';

const TYPES = [
  { value: 'restaurant', label: '🍽️ Restaurant', hint: 'Pizza, momos, thali, fast food' },
  { value: 'home_kitchen', label: '🏠 Home kitchen', hint: 'Ghar ka khana & tiffin service' },
  { value: 'grocery', label: '🛒 Grocery / Kirana', hint: 'Recipe ingredients, daily needs' },
  { value: 'store', label: '🎁 Local store', hint: 'Fashion, electronics, gifts' },
];

export default function Profile({ me, onSaved, onboarding }: { me: Partner; onSaved: () => void; onboarding?: boolean }) {
  const toast = useToast();
  const [f, setF] = useState({ ...me, type: me.type || 'restaurant' });
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: any) => setF({ ...f, [k]: v });

  const save = async () => {
    setBusy(true);
    try {
      await api('/partner/me', {
        method: 'PUT',
        body: {
          owner_name: f.owner_name, business_name: f.business_name, type: f.type, description: f.description, logo_url: f.logo_url, cover_url: f.cover_url,
          address: f.address, city: f.city, lat: f.lat, lng: f.lng, cuisines: f.cuisines, is_pure_veg: f.is_pure_veg, fssai: f.fssai, avg_prep_min: Number(f.avg_prep_min) || 25,
        },
      });
      toast(onboarding ? 'Details submitted! We’ll review and approve soon.' : 'Profile saved');
      onSaved();
    } catch (e: any) { toast(e.message, true); } finally { setBusy(false); }
  };

  return (
    <>
      {!onboarding && <PageHead title="Store profile" sub="How customers see you in the app." />}
      {onboarding && me.business_name && (
        <motion.div className="card row" style={{ marginBottom: 16, background: me.status === 'rejected' ? 'var(--bad-50)' : 'var(--warn-50)', border: 'none' }}>
          {me.status === 'rejected' ? <XCircle /> : <motion.span animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 6, ease: 'linear' }}><Clock /></motion.span>}
          <div className="grow">
            <b>{me.status === 'rejected' ? 'Application not approved' : 'Under review'}</b>
            <div className="small">{me.status === 'rejected' ? `${me.block_reason || 'Please update your details and submit again.'}` : 'Our team is verifying your store. You’ll be able to take orders once approved — usually within 24 hours.'}</div>
          </div>
        </motion.div>
      )}
      <div className="card">
        <h3>What do you run?</h3>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 18 }}>
          {TYPES.map((t) => (
            <motion.button key={t.value} type="button" onClick={() => set('type', t.value)} className="card"
              style={{ textAlign: 'left', cursor: 'pointer', padding: 14, borderColor: f.type === t.value ? 'var(--primary)' : 'var(--line)', boxShadow: f.type === t.value ? '0 0 0 3px color-mix(in srgb, var(--primary) 20%, transparent)' : undefined }}>
              <b>{t.label}</b><div className="muted small">{t.hint}</div>
            </motion.button>
          ))}
        </div>
        <div className="form-grid">
          <Field label="Business name"><input className="input" value={f.business_name} onChange={(e) => set('business_name', e.target.value)} /></Field>
          <Field label="Owner name"><input className="input" value={f.owner_name} onChange={(e) => set('owner_name', e.target.value)} /></Field>
          <Field label="City"><input className="input" list="cities" value={f.city} onChange={(e) => set('city', e.target.value)} /><datalist id="cities">{['Etawah', 'Auraiya', 'Mainpuri', 'Dibiyapur'].map((c) => <option key={c} value={c} />)}</datalist></Field>
          <Field label="Cuisines / categories" hint="e.g. North Indian, Thali, Momos"><input className="input" value={f.cuisines} onChange={(e) => set('cuisines', e.target.value)} /></Field>
          <Field label="Full address" full>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <input className="input" value={f.address} onChange={(e) => set('address', e.target.value)} />
              <button type="button" className="btn" title="Use my current location for delivery tracking" onClick={() => navigator.geolocation?.getCurrentPosition((p) => { setF((x) => ({ ...x, lat: p.coords.latitude, lng: p.coords.longitude })); toast('Location captured'); }, () => toast('Location permission denied', true))}>
                <MapPin size={15} /> {f.lat ? 'Location ✓' : 'Pin location'}
              </button>
            </div>
          </Field>
          <Field label="About your store" full><textarea className="input" value={f.description} onChange={(e) => set('description', e.target.value)} /></Field>
          <Field label="Logo"><ImageInput value={f.logo_url} onChange={(v) => set('logo_url', v)} /></Field>
          <Field label="Cover photo"><ImageInput value={f.cover_url} onChange={(v) => set('cover_url', v)} /></Field>
          <Field label="FSSAI licence no."><input className="input" value={f.fssai} onChange={(e) => set('fssai', e.target.value)} /></Field>
          <Field label="Avg. preparation time (min)"><input className="input" type="number" value={f.avg_prep_min} onChange={(e) => set('avg_prep_min', e.target.value)} /></Field>
          <Field label="Pure veg"><div><Toggle on={f.is_pure_veg} onChange={(v) => set('is_pure_veg', v)} /></div></Field>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 18 }}>
          <button className="btn primary" onClick={save} disabled={busy}>{busy && <Loader2 size={15} className="spin" />} {onboarding ? 'Submit for approval' : 'Save'}</button>
        </div>
      </div>
    </>
  );
}

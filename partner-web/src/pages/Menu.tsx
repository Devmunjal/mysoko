import { AnimatePresence, motion } from 'motion/react';
import { Plus, Search, Trash2, Loader2, Pencil } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { api, rupees } from '../api';
import { Confirm, Drawer, Field, ImageInput, PageHead, SkeletonRows, Toggle, useToast } from '../components/ui';

const blank = { name: '', description: '', price_paise: 0, mrp_paise: 0, image_url: '', is_veg: true, available: true, bestseller: false, kind: 'food', unit: '', category_id: null as number | null };

export default function Menu() {
  const toast = useToast();
  const [items, setItems] = useState<any[] | null>(null);
  const [cats, setCats] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<any | null>(null);
  const [del, setDel] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => api('/partner/menu').then(setItems).catch((e) => toast(e.message, true));
  useEffect(() => { load(); api('/categories').then(setCats).catch(() => {}); }, []);

  const groups = useMemo(() => {
    const m = new Map<string, any[]>();
    (items || []).filter((i) => i.name.toLowerCase().includes(q.toLowerCase())).forEach((i) => {
      const k = i.category_name || 'Other';
      m.set(k, [...(m.get(k) || []), i]);
    });
    return [...m.entries()];
  }, [items, q]);

  const toggle = async (it: any, v: boolean) => {
    setItems((xs) => xs!.map((x) => (x.id === it.id ? { ...x, available: v } : x)));
    try { await api(`/partner/menu/${it.id}`, { method: 'PATCH', body: { available: v } }); toast(v ? `${it.name} is back in stock` : `${it.name} marked out of stock`); } catch (e: any) { toast(e.message, true); load(); }
  };
  const save = async () => {
    setBusy(true);
    try {
      const body = { ...blank, ...Object.fromEntries(Object.keys(blank).map((k) => [k, edit[k]])) };
      if (edit.id) await api(`/partner/menu/${edit.id}`, { method: 'PUT', body });
      else await api('/partner/menu', { body });
      toast('Saved'); setEdit(null); load();
    } catch (e: any) { toast(e.message, true); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHead title="Menu" sub={`${items?.length ?? 0} items · switch off anything that’s sold out`}>
        <div className="search"><Search size={16} /><input className="input" placeholder="Search menu…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <button className="btn primary" onClick={() => setEdit({ ...blank })}><Plus size={16} /> Add item</button>
      </PageHead>
      {items === null ? <SkeletonRows /> : !items.length ? (
        <div className="card empty"><div style={{ fontSize: 48 }}>🍽️</div>Your menu is empty. Add your first dish!</div>
      ) : groups.map(([cat, list]) => (
        <div key={cat} style={{ marginBottom: 22 }}>
          <h3 style={{ marginBottom: 10 }}>{cat} <span className="muted small">({list.length})</span></h3>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12 }}>
            <AnimatePresence>
              {list.map((it) => (
                <motion.div key={it.id} className="card row" style={{ padding: 14, flexWrap: 'nowrap', opacity: it.available ? 1 : 0.6 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
                  {it.image_url ? <img className="thumb" style={{ width: 64, height: 64, borderRadius: 14 }} src={it.image_url} /> : <span className="thumb" style={{ width: 64, height: 64, borderRadius: 14, fontSize: 28 }}>{it.kind === 'grocery' ? '🛒' : it.kind === 'product' ? '🎁' : '🍛'}</span>}
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
                      <span style={{ width: 12, height: 12, border: `1.5px solid ${it.is_veg ? '#2bb673' : '#e63946'}`, borderRadius: 3, display: 'grid', placeItems: 'center', flex: 'none' }}><span style={{ width: 6, height: 6, borderRadius: 3, background: it.is_veg ? '#2bb673' : '#e63946' }} /></span>
                      <b style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.name}</b>
                    </div>
                    <div className="small"><b>{rupees(it.price_paise)}</b> {it.mrp_paise > it.price_paise && <s className="muted">{rupees(it.mrp_paise)}</s>} {it.unit && <span className="muted">· {it.unit}</span>}</div>
                    {it.bestseller && <span className="badge warn" style={{ marginTop: 4 }}>★ Bestseller</span>}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 8 }}>
                    <Toggle on={it.available} onChange={(v) => toggle(it, v)} />
                    <div className="row" style={{ gap: 2 }}>
                      <button className="btn ghost icon-btn" onClick={() => setEdit({ ...it })}><Pencil size={15} /></button>
                      <button className="btn ghost icon-btn" onClick={() => setDel(it)}><Trash2 size={15} /></button>
                    </div>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </div>
      ))}
      <Drawer open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit item' : 'Add item'} footer={<><button className="btn" onClick={() => setEdit(null)}>Cancel</button><button className="btn primary" disabled={busy} onClick={save}>{busy && <Loader2 size={15} className="spin" />} Save</button></>}>
        {edit && <div className="form-grid">
          <Field label="Photo" full><ImageInput value={edit.image_url} onChange={(v) => setEdit({ ...edit, image_url: v })} /></Field>
          <Field label="Name" full><input className="input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
          <Field label="Description" full><textarea className="input" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
          <Field label="Selling price (₹)"><input className="input" type="number" min="0" value={edit.price_paise / 100 || ''} onChange={(e) => setEdit({ ...edit, price_paise: Math.round(Number(e.target.value) * 100) })} /></Field>
          <Field label="MRP (₹)" hint="Shown struck-through if higher"><input className="input" type="number" min="0" value={edit.mrp_paise / 100 || ''} onChange={(e) => setEdit({ ...edit, mrp_paise: Math.round(Number(e.target.value) * 100) })} /></Field>
          <Field label="Category"><select className="input" value={edit.category_id ?? ''} onChange={(e) => setEdit({ ...edit, category_id: e.target.value ? Number(e.target.value) : null })}><option value="">Other</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.emoji} {c.name} ({c.scope})</option>)}</select></Field>
          <Field label="Type"><select className="input" value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value })}><option value="food">Food</option><option value="grocery">Grocery item</option><option value="product">Product</option></select></Field>
          <Field label="Unit" hint="e.g. 500 g, 1 plate"><input className="input" value={edit.unit} onChange={(e) => setEdit({ ...edit, unit: e.target.value })} /></Field>
          <Field label="Veg"><div><Toggle on={edit.is_veg} onChange={(v) => setEdit({ ...edit, is_veg: v })} /></div></Field>
          <Field label="Bestseller tag"><div><Toggle on={edit.bestseller} onChange={(v) => setEdit({ ...edit, bestseller: v })} /></div></Field>
          <Field label="In stock"><div><Toggle on={edit.available} onChange={(v) => setEdit({ ...edit, available: v })} /></div></Field>
        </div>}
      </Drawer>
      <Confirm open={!!del} title={`Delete ${del?.name}?`} danger confirmText="Delete" onClose={() => setDel(null)} onConfirm={async () => {
        try { await api(`/partner/menu/${del.id}`, { method: 'DELETE' }); toast('Deleted'); load(); } catch (e: any) { toast(e.message, true); }
      }} />
    </>
  );
}

import { Plus, Trash2, ShoppingBasket } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, rupees } from '../api';
import { useToast } from '../components/ui';
import CrudPage, { recipesCfg, type CrudConfig } from './Crud';

// Ingredient editor: link each ingredient to a grocery product so users can "Order all ingredients".
function Ingredients({ recipeId }: { recipeId: number }) {
  const toast = useToast();
  const [rows, setRows] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api(`/admin/recipes/${recipeId}`).then((r) => setRows(r.ingredients));
    api('/admin/r/menu_items?f_kind=grocery&limit=200').then((d) => setProducts(d.items));
  }, [recipeId]);
  const set = (i: number, k: string, v: any) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const total = rows.reduce((a, r) => a + (products.find((p) => p.id === r.menu_item_id)?.price_paise || 0), 0);
  return (
    <div className="card">
      <h3><ShoppingBasket size={15} /> Ingredients · kit price {rupees(total)}</h3>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {rows.map((r, i) => (
          <div key={i} className="row" style={{ flexWrap: 'nowrap' }}>
            <input className="input" placeholder="Ingredient" value={r.name} onChange={(e) => set(i, 'name', e.target.value)} />
            <input className="input" style={{ width: 110 }} placeholder="Qty" value={r.quantity} onChange={(e) => set(i, 'quantity', e.target.value)} />
            <select className="input" value={r.menu_item_id || ''} onChange={(e) => set(i, 'menu_item_id', e.target.value ? Number(e.target.value) : null)}>
              <option value="">— not orderable —</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name} {p.unit} · {rupees(p.price_paise)} ({p.partner_name})</option>)}
            </select>
            <button className="btn ghost icon-btn" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 size={15} /></button>
          </div>
        ))}
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn sm" onClick={() => setRows([...rows, { name: '', quantity: '', menu_item_id: null }])}><Plus size={14} /> Add ingredient</button>
        <span className="grow" />
        <button className="btn sm primary" disabled={busy} onClick={async () => {
          setBusy(true);
          try {
            const r = await api(`/admin/recipes/${recipeId}/ingredients`, { method: 'PUT', body: rows.map((x) => ({ name: x.name, quantity: x.quantity, menu_item_id: x.menu_item_id })) });
            setRows(r.ingredients);
            toast('Ingredients saved');
          } catch (e: any) { toast(e.message, true); } finally { setBusy(false); }
        }}>Save ingredients</button>
      </div>
    </div>
  );
}

const cfg: CrudConfig = { ...recipesCfg, drawerExtra: (row) => <Ingredients recipeId={row.id} /> };

export default function RecipesPage() {
  return <CrudPage cfg={cfg} />;
}

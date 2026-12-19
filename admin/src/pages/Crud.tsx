import { motion } from 'motion/react';
import { Loader2, Plus, Search, Trash2, ChevronLeft, ChevronRight } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, rupees, fmtDate } from '../api';
import { Badge, ColorInput, Confirm, Drawer, Field, ImageInput, PageHead, SkeletonRows, Toggle, useToast, fadeUp } from '../components/ui';

export type FieldType = 'text' | 'textarea' | 'number' | 'money' | 'bool' | 'select' | 'image' | 'color' | 'datetime' | 'ref' | 'lines' | 'emoji';

export type FieldSpec = {
  key: string;
  label: string;
  type: FieldType;
  options?: { value: string; label: string }[];
  ref?: { resource: string; label: string; filter?: string };
  hint?: string;
  full?: boolean;
  default?: unknown;
};

export type ColumnSpec = { key: string; label: string; render?: (row: any) => ReactNode };

export type CrudConfig = {
  resource: string;
  title: string;
  sub: string;
  singular: string;
  fields: FieldSpec[];
  columns: ColumnSpec[];
  filters?: { key: string; label: string; options: { value: string; label: string }[] }[];
  toggleKey?: string; // inline on/off switch in the table (e.g. active)
  extraActions?: (row: any, reload: () => void) => ReactNode;
  drawerExtra?: (row: any) => ReactNode;
};

const toInputDT = (s?: string | null) => (s ? new Date(s).toISOString().slice(0, 16) : '');

function RefSelect({ spec, value, onChange }: { spec: FieldSpec; value: any; onChange: (v: any) => void }) {
  const [opts, setOpts] = useState<any[]>([]);
  useEffect(() => {
    api(`/admin/r/${spec.ref!.resource}?limit=200${spec.ref!.filter ? '&' + spec.ref!.filter : ''}`).then((d) => setOpts(d.items)).catch(() => {});
  }, [spec.ref]);
  return (
    <select className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
      <option value="">— none —</option>
      {opts.map((o) => <option key={o.id} value={o.id}>{o[spec.ref!.label]} (#{o.id})</option>)}
    </select>
  );
}

export function FieldInput({ spec, value, onChange }: { spec: FieldSpec; value: any; onChange: (v: any) => void }) {
  switch (spec.type) {
    case 'textarea':
      return <textarea className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value)} />;
    case 'number':
      return <input className="input" type="number" value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? 0 : Number(e.target.value))} />;
    case 'money':
      return <input className="input" type="number" step="0.01" min="0" value={value === undefined || value === null ? '' : value / 100} onChange={(e) => onChange(Math.round(Number(e.target.value || 0) * 100))} />;
    case 'bool':
      return <div><Toggle on={!!value} onChange={onChange} /></div>;
    case 'select':
      return (
        <select className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
          {spec.options!.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      );
    case 'image':
      return <ImageInput value={value || ''} onChange={onChange} />;
    case 'color':
      return <ColorInput value={value || ''} onChange={onChange} />;
    case 'datetime':
      return <input className="input" type="datetime-local" value={toInputDT(value)} onChange={(e) => onChange(e.target.value ? new Date(e.target.value).toISOString() : null)} />;
    case 'ref':
      return <RefSelect spec={spec} value={value} onChange={onChange} />;
    case 'lines': {
      const arr: string[] = Array.isArray(value) ? value : [];
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {arr.map((line, i) => (
            <div key={i} className="row" style={{ flexWrap: 'nowrap' }}>
              <span className="badge brand">{i + 1}</span>
              <input className="input" value={line} onChange={(e) => onChange(arr.map((x, j) => (j === i ? e.target.value : x)))} />
              <button type="button" className="btn ghost icon-btn" onClick={() => onChange(arr.filter((_, j) => j !== i))}><Trash2 size={15} /></button>
            </div>
          ))}
          <button type="button" className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => onChange([...arr, ''])}><Plus size={14} /> Add step</button>
        </div>
      );
    }
    default:
      return <input className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value)} maxLength={spec.type === 'emoji' ? 8 : undefined} />;
  }
}

export default function CrudPage({ cfg }: { cfg: CrudConfig }) {
  const toast = useToast();
  const [rows, setRows] = useState<any[] | null>(null);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState('');
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<any | null>(null);
  const limit = 25;

  const defaults = useMemo(() => Object.fromEntries(cfg.fields.filter((f) => f.default !== undefined).map((f) => [f.key, f.default])), [cfg]);

  const load = useCallback(async () => {
    const params = new URLSearchParams({ limit: String(limit), offset: String(page * limit) });
    if (q) params.set('q', q);
    Object.entries(filters).forEach(([k, v]) => v && params.set('f_' + k, v));
    try {
      const d = await api(`/admin/r/${cfg.resource}?${params}`);
      setRows(d.items);
      setTotal(d.total);
    } catch (e: any) {
      toast(e.message, true);
      setRows([]);
    }
  }, [cfg.resource, q, filters, page, toast]);

  useEffect(() => {
    const t = setTimeout(load, 220);
    return () => clearTimeout(t);
  }, [load]);
  useEffect(() => { setRows(null); setPage(0); setQ(''); setFilters({}); }, [cfg.resource]);

  const save = async () => {
    setSaving(true);
    try {
      const body: Record<string, unknown> = {};
      cfg.fields.forEach((f) => { if (editing[f.key] !== undefined) body[f.key] = editing[f.key]; });
      if (editing.id) await api(`/admin/r/${cfg.resource}/${editing.id}`, { method: 'PUT', body });
      else await api(`/admin/r/${cfg.resource}`, { method: 'POST', body });
      toast(`${cfg.singular} saved`);
      setEditing(null);
      load();
    } catch (e: any) {
      toast(e.message, true);
    } finally {
      setSaving(false);
    }
  };

  const quickToggle = async (row: any, v: boolean) => {
    setRows((rs) => rs!.map((r) => (r.id === row.id ? { ...r, [cfg.toggleKey!]: v } : r)));
    try {
      await api(`/admin/r/${cfg.resource}/${row.id}`, { method: 'PUT', body: { [cfg.toggleKey!]: v } });
    } catch (e: any) {
      toast(e.message, true);
      load();
    }
  };

  const canCreate = cfg.resource !== 'partners' && cfg.resource !== 'users';

  return (
    <>
      <PageHead title={cfg.title} sub={cfg.sub}>
        <div className="search">
          <Search size={16} />
          <input className="input" placeholder="Search…" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
        </div>
        {cfg.filters?.map((f) => (
          <select key={f.key} className="input" style={{ width: 'auto' }} value={filters[f.key] || ''} onChange={(e) => { setFilters({ ...filters, [f.key]: e.target.value }); setPage(0); }}>
            <option value="">{f.label}: all</option>
            {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        ))}
        {canCreate && <button className="btn primary" onClick={() => setEditing({ ...defaults })}><Plus size={16} /> New {cfg.singular.toLowerCase()}</button>}
      </PageHead>

      <motion.div className="card" style={{ padding: 0 }} {...fadeUp()}>
        {rows === null ? <SkeletonRows /> : rows.length === 0 ? (
          <div className="empty">Nothing here yet.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  {cfg.columns.map((c) => <th key={c.key}>{c.label}</th>)}
                  {cfg.toggleKey && <th>{cfg.toggleKey === 'active' ? 'Live' : cfg.toggleKey.replace(/_/g, ' ')}</th>}
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <motion.tr key={r.id} className="clickable" onClick={() => setEditing({ ...r })} {...fadeUp(i)}>
                    {cfg.columns.map((c) => <td key={c.key}>{c.render ? c.render(r) : String(r[c.key] ?? '—')}</td>)}
                    {cfg.toggleKey && <td><Toggle on={!!r[cfg.toggleKey]} onChange={(v) => quickToggle(r, v)} /></td>}
                    <td onClick={(e) => e.stopPropagation()} style={{ textAlign: 'right' }}>
                      <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
                        {cfg.extraActions?.(r, load)}
                        {canCreate && <button className="btn ghost icon-btn" title="Delete" onClick={() => setDeleting(r)}><Trash2 size={16} /></button>}
                      </div>
                    </td>
                  </motion.tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {total > limit && (
          <div className="row" style={{ justifyContent: 'space-between', padding: '12px 16px' }}>
            <span className="muted small">{page * limit + 1}–{Math.min(total, (page + 1) * limit)} of {total}</span>
            <div className="row">
              <button className="btn sm" disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeft size={14} /></button>
              <button className="btn sm" disabled={(page + 1) * limit >= total} onClick={() => setPage(page + 1)}><ChevronRight size={14} /></button>
            </div>
          </div>
        )}
      </motion.div>

      <Drawer open={!!editing} onClose={() => setEditing(null)} title={editing?.id ? `Edit ${cfg.singular.toLowerCase()}` : `New ${cfg.singular.toLowerCase()}`}
        footer={<>
          <button className="btn" onClick={() => setEditing(null)}>Cancel</button>
          <button className="btn primary" onClick={save} disabled={saving}>{saving && <Loader2 size={15} className="spin" />} Save</button>
        </>}>
        {editing && (
          <>
            <div className="form-grid">
              {cfg.fields.map((f) => (
                <Field key={f.key} label={f.label} hint={f.hint} full={f.full || ['textarea', 'lines', 'image'].includes(f.type)}>
                  <FieldInput spec={f} value={editing[f.key]} onChange={(v) => setEditing({ ...editing, [f.key]: v })} />
                </Field>
              ))}
            </div>
            {editing.id && cfg.drawerExtra?.(editing)}
          </>
        )}
      </Drawer>

      <Confirm open={!!deleting} title={`Delete this ${cfg.singular.toLowerCase()}?`} message="This can't be undone." danger confirmText="Delete" onClose={() => setDeleting(null)}
        onConfirm={async () => {
          try {
            await api(`/admin/r/${cfg.resource}/${deleting.id}`, { method: 'DELETE' });
            toast('Deleted');
            load();
          } catch (e: any) { toast(e.message, true); }
        }} />
    </>
  );
}

// ---------- page configs ----------

const yesNo = [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }];
const thumb = (url: string, fallback = '🍽️') => url ? <img className="thumb" src={url} alt="" /> : <span className="thumb">{fallback}</span>;

export const couponsCfg: CrudConfig = {
  resource: 'coupons', title: 'Offers & Coupons', sub: 'Launch discount codes. They show in the app’s offers section and apply at checkout.', singular: 'Coupon',
  toggleKey: 'active',
  filters: [{ key: 'active', label: 'Live', options: yesNo }],
  fields: [
    { key: 'code', label: 'Code', type: 'text', hint: 'Auto upper-cased, no spaces' },
    { key: 'title', label: 'Title', type: 'text' },
    { key: 'description', label: 'Description', type: 'textarea' },
    { key: 'discount_type', label: 'Type', type: 'select', options: [{ value: 'flat', label: 'Flat ₹ off' }, { value: 'percent', label: '% off' }], default: 'flat' },
    { key: 'value', label: 'Value', type: 'number', hint: 'Flat: amount in paise (5000 = ₹50). Percent: 1–100' },
    { key: 'max_discount_paise', label: 'Max discount (₹)', type: 'money', hint: '0 = no cap', default: 0 },
    { key: 'min_order_paise', label: 'Min order (₹)', type: 'money', default: 0 },
    { key: 'usage_limit', label: 'Total uses', type: 'number', hint: '0 = unlimited', default: 0 },
    { key: 'per_user_limit', label: 'Uses per user', type: 'number', default: 1 },
    { key: 'first_order_only', label: 'First order only', type: 'bool', default: false },
    { key: 'partner_id', label: 'Only for store', type: 'ref', ref: { resource: 'partners', label: 'business_name' } },
    { key: 'cities', label: 'Only in cities', type: 'lines', hint: 'One per line. Empty = every city' },
    { key: 'audience_phones', label: 'Only for these customers', type: 'lines', hint: 'Mobile numbers, one per line (paste a list). Empty = everyone. Targeted coupons are hidden from the public offers list.' },
    { key: 'inactive_days', label: 'Win-back: no order in last N days', type: 'number', hint: '0 = off. e.g. 30 = only customers who haven’t ordered for 30 days', default: 0 },
    { key: 'valid_from', label: 'Valid from', type: 'datetime' },
    { key: 'valid_to', label: 'Valid till', type: 'datetime' },
    { key: 'active', label: 'Live', type: 'bool', default: true },
  ],
  columns: [
    { key: 'code', label: 'Code', render: (r) => <span className="badge brand mono">{r.code}</span> },
    { key: 'title', label: 'Title' },
    { key: 'value', label: 'Discount', render: (r) => (r.discount_type === 'percent' ? `${r.value}%${r.max_discount_paise ? ` up to ${rupees(r.max_discount_paise)}` : ''}` : rupees(r.value)) },
    { key: 'min', label: 'Min order', render: (r) => rupees(r.min_order_paise) },
    { key: 'used', label: 'Used', render: (r) => `${r.used_count}${r.usage_limit ? ' / ' + r.usage_limit : ''}` },
    { key: 'valid_to', label: 'Expires', render: (r) => fmtDate(r.valid_to) },
  ],
};

export const bannersCfg: CrudConfig = {
  resource: 'banners', title: 'Home Banners', sub: 'Carousel banners on the home screen of each app.', singular: 'Banner', toggleKey: 'active',
  filters: [{ key: 'app', label: 'App', options: [{ value: 'user', label: 'User app' }, { value: 'partner', label: 'Partner app' }] }],
  fields: [
    { key: 'app', label: 'App', type: 'select', options: [{ value: 'user', label: 'User app' }, { value: 'partner', label: 'Partner app' }], default: 'user' },
    { key: 'sort', label: 'Order', type: 'number', default: 0 },
    { key: 'title', label: 'Title', type: 'text', full: true },
    { key: 'subtitle', label: 'Subtitle', type: 'text', full: true },
    { key: 'image_url', label: 'Image (optional)', type: 'image' },
    { key: 'bg_color', label: 'Background colour', type: 'color', default: '#FF6B35' },
    { key: 'action_type', label: 'On tap', type: 'select', default: 'none', options: ['none', 'partner', 'recipe', 'coupon', 'tiffin', 'url'].map((v) => ({ value: v, label: v })) },
    { key: 'action_value', label: 'Action value', type: 'text', hint: 'Store id / recipe id / coupon code / URL' },
    { key: 'active', label: 'Live', type: 'bool', default: true },
  ],
  columns: [
    { key: 'preview', label: 'Banner', render: (r) => <div style={{ background: r.bg_color || '#FF6B35', color: '#fff', padding: '8px 12px', borderRadius: 10, minWidth: 220 }}><b>{r.title}</b><div className="small" style={{ opacity: 0.85 }}>{r.subtitle}</div></div> },
    { key: 'app', label: 'App', render: (r) => <span className="badge">{r.app}</span> },
    { key: 'action', label: 'Action', render: (r) => `${r.action_type}${r.action_value ? ': ' + r.action_value : ''}` },
    { key: 'sort', label: 'Order' },
  ],
};

export const categoriesCfg: CrudConfig = {
  resource: 'categories', title: 'Categories', sub: 'Food, grocery and marketplace categories.', singular: 'Category', toggleKey: 'active',
  filters: [{ key: 'scope', label: 'Scope', options: ['food', 'grocery', 'marketplace'].map((v) => ({ value: v, label: v })) }],
  fields: [
    { key: 'name', label: 'Name', type: 'text' },
    { key: 'emoji', label: 'Emoji', type: 'emoji' },
    { key: 'scope', label: 'Scope', type: 'select', options: ['food', 'grocery', 'marketplace'].map((v) => ({ value: v, label: v })), default: 'food' },
    { key: 'sort', label: 'Order', type: 'number', default: 0 },
    { key: 'icon_url', label: 'Icon image (optional)', type: 'image' },
    { key: 'active', label: 'Live', type: 'bool', default: true },
  ],
  columns: [
    { key: 'name', label: 'Category', render: (r) => <div className="row">{thumb(r.icon_url, r.emoji || '🏷️')}<b>{r.name}</b></div> },
    { key: 'scope', label: 'Scope', render: (r) => <span className="badge">{r.scope}</span> },
    { key: 'sort', label: 'Order' },
  ],
};

export const storiesCfg: CrudConfig = {
  resource: 'stories', title: 'Stories', sub: 'Instagram-style stories at the top of the user app — recipes, offers, kitchen updates.', singular: 'Story', toggleKey: 'active',
  fields: [
    { key: 'title', label: 'Title', type: 'text' },
    { key: 'sort', label: 'Order', type: 'number', default: 0 },
    { key: 'caption', label: 'Caption', type: 'textarea' },
    { key: 'thumb_url', label: 'Thumbnail', type: 'image' },
    { key: 'media_url', label: 'Story image', type: 'image' },
    { key: 'bg_color', label: 'Background colour', type: 'color', default: '#FF6B35' },
    { key: 'recipe_id', label: 'Link recipe', type: 'ref', ref: { resource: 'recipes', label: 'title' } },
    { key: 'partner_id', label: 'Link store', type: 'ref', ref: { resource: 'partners', label: 'business_name' } },
    { key: 'expires_at', label: 'Expires at (optional)', type: 'datetime' },
    { key: 'active', label: 'Live', type: 'bool', default: true },
  ],
  columns: [
    { key: 'title', label: 'Story', render: (r) => <div className="row"><span className="thumb" style={{ borderRadius: '50%', background: r.bg_color, boxShadow: `0 0 0 2px #fff, 0 0 0 4px ${r.bg_color}` }}>{r.thumb_url ? <img className="thumb" style={{ borderRadius: '50%' }} src={r.thumb_url} /> : '✨'}</span><div><b>{r.title}</b><div className="muted small">{r.caption}</div></div></div> },
    { key: 'link', label: 'Links to', render: (r) => (r.recipe_id ? `Recipe #${r.recipe_id}` : r.partner_id ? `Store #${r.partner_id}` : '—') },
    { key: 'expires_at', label: 'Expires', render: (r) => fmtDate(r.expires_at) },
  ],
};

export const recipesCfg: CrudConfig = {
  resource: 'recipes', title: 'Recipes & Stories', sub: 'Cook-at-home recipes. Link ingredients to grocery items so users can order the whole kit in one tap.', singular: 'Recipe', toggleKey: 'published',
  fields: [
    { key: 'title', label: 'Title', type: 'text', full: true },
    { key: 'description', label: 'Short description', type: 'text', full: true },
    { key: 'story', label: 'Story behind the dish', type: 'textarea' },
    { key: 'cover_url', label: 'Cover photo', type: 'image' },
    { key: 'video_url', label: 'Video URL (YouTube etc.)', type: 'text', full: true },
    { key: 'prep_min', label: 'Prep (min)', type: 'number', default: 10 },
    { key: 'cook_min', label: 'Cook (min)', type: 'number', default: 20 },
    { key: 'servings', label: 'Servings', type: 'number', default: 2 },
    { key: 'difficulty', label: 'Difficulty', type: 'select', options: ['easy', 'medium', 'hard'].map((v) => ({ value: v, label: v })), default: 'easy' },
    { key: 'is_veg', label: 'Veg', type: 'bool', default: true },
    { key: 'tags', label: 'Tags', type: 'text', hint: 'comma separated' },
    { key: 'steps', label: 'Steps', type: 'lines', default: [] },
    { key: 'published', label: 'Published', type: 'bool', default: true },
  ],
  columns: [
    { key: 'title', label: 'Recipe', render: (r) => <div className="row">{thumb(r.cover_url, '🥘')}<div><b>{r.title}</b><div className="muted small">{r.description}</div></div></div> },
    { key: 'time', label: 'Time', render: (r) => `${r.prep_min + r.cook_min} min` },
    { key: 'difficulty', label: 'Level', render: (r) => <span className="badge">{r.difficulty}</span> },
    { key: 'is_veg', label: 'Type', render: (r) => (r.is_veg ? <span className="badge good">Veg</span> : <span className="badge bad">Non-veg</span>) },
  ],
};

export const plansCfg: CrudConfig = {
  resource: 'tiffin_plans', title: 'Tiffin Plans', sub: 'Daily/monthly meal subscription plans offered by home kitchens.', singular: 'Plan', toggleKey: 'active',
  fields: [
    { key: 'partner_id', label: 'Kitchen', type: 'ref', ref: { resource: 'partners', label: 'business_name' } },
    { key: 'name', label: 'Plan name', type: 'text' },
    { key: 'description', label: 'Description', type: 'textarea' },
    { key: 'meal_type', label: 'Meal', type: 'select', default: 'lunch', options: [{ value: 'breakfast', label: 'Breakfast' }, { value: 'lunch', label: 'Lunch' }, { value: 'dinner', label: 'Dinner' }, { value: 'lunch_dinner', label: 'Lunch + Dinner' }] },
    { key: 'duration_days', label: 'Days', type: 'number', default: 26 },
    { key: 'meals_per_day', label: 'Meals / day', type: 'number', default: 1 },
    { key: 'price_paise', label: 'Price (₹)', type: 'money' },
    { key: 'menu_preview', label: 'Weekly menu', type: 'textarea' },
    { key: 'image_url', label: 'Photo', type: 'image' },
    { key: 'is_veg', label: 'Veg', type: 'bool', default: true },
    { key: 'active', label: 'Live', type: 'bool', default: true },
  ],
  columns: [
    { key: 'name', label: 'Plan', render: (r) => <div><b>{r.name}</b><div className="muted small">{r.partner_name}</div></div> },
    { key: 'meal_type', label: 'Meal', render: (r) => <span className="badge">{r.meal_type.replace('_', ' + ')}</span> },
    { key: 'duration_days', label: 'Days' },
    { key: 'price', label: 'Price', render: (r) => <b>{rupees(r.price_paise)}</b> },
    { key: 'per', label: 'Per meal', render: (r) => rupees(Math.round(r.price_paise / (r.duration_days * r.meals_per_day))) },
  ],
};

export const menuCfg: CrudConfig = {
  resource: 'menu_items', title: 'Menu & Products', sub: 'Every dish, grocery item and marketplace product across all stores.', singular: 'Item', toggleKey: 'available',
  filters: [{ key: 'kind', label: 'Kind', options: ['food', 'grocery', 'product'].map((v) => ({ value: v, label: v })) }],
  fields: [
    { key: 'partner_id', label: 'Store', type: 'ref', ref: { resource: 'partners', label: 'business_name' } },
    { key: 'category_id', label: 'Category', type: 'ref', ref: { resource: 'categories', label: 'name' } },
    { key: 'name', label: 'Name', type: 'text' },
    { key: 'kind', label: 'Kind', type: 'select', options: ['food', 'grocery', 'product'].map((v) => ({ value: v, label: v })), default: 'food' },
    { key: 'description', label: 'Description', type: 'textarea' },
    { key: 'price_paise', label: 'Price (₹)', type: 'money' },
    { key: 'mrp_paise', label: 'MRP (₹)', type: 'money', default: 0 },
    { key: 'unit', label: 'Unit', type: 'text', hint: 'e.g. 500 g (grocery)' },
    { key: 'image_url', label: 'Photo', type: 'image' },
    { key: 'is_veg', label: 'Veg', type: 'bool', default: true },
    { key: 'bestseller', label: 'Bestseller', type: 'bool', default: false },
    { key: 'available', label: 'In stock', type: 'bool', default: true },
  ],
  columns: [
    { key: 'name', label: 'Item', render: (r) => <div className="row">{thumb(r.image_url, r.kind === 'grocery' ? '🛒' : r.kind === 'product' ? '🎁' : '🍛')}<div><b>{r.name}</b> {r.bestseller && <span className="badge warn">★ Bestseller</span>}<div className="muted small">{r.partner_name}</div></div></div> },
    { key: 'kind', label: 'Kind', render: (r) => <span className="badge">{r.kind}</span> },
    { key: 'price', label: 'Price', render: (r) => <span><b>{rupees(r.price_paise)}</b> {r.mrp_paise > r.price_paise && <s className="muted small">{rupees(r.mrp_paise)}</s>}</span> },
    { key: 'unit', label: 'Unit' },
  ],
};

export { Badge };

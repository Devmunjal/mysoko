import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, Switch, View } from 'react-native';
import { ImagePick } from '../../components/ImagePick';
import { Button, Chip, Header, Input, Screen, T, useToast } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useConfig } from '../../lib/config';

const blank = { name: '', description: '', price: '', mrp: '', image_url: '', is_veg: true, available: true, bestseller: false, kind: 'food', unit: '', category_id: null as number | null };

export default function MenuItem() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const { me } = useAuth();
  const { theme } = useConfig();
  const toast = useToast();
  const [f, setF] = useState({ ...blank, kind: me?.type === 'grocery' ? 'grocery' : me?.type === 'store' ? 'product' : 'food' });
  const [cats, setCats] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof blank, v: any) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    api('/categories').then(setCats).catch(() => {});
    if (!isNew) api('/partner/menu').then((all: any[]) => {
      const it = all.find((x) => String(x.id) === id);
      if (it) setF({ ...it, price: String(it.price_paise / 100), mrp: it.mrp_paise ? String(it.mrp_paise / 100) : '' });
    }).catch(() => {});
  }, [id]);

  const save = async () => {
    const price = Math.round(Number(f.price) * 100);
    if (!f.name.trim() || !(price > 0)) return toast('Name and price are required', 'err');
    const body = { name: f.name.trim(), description: f.description, price_paise: price, mrp_paise: Math.round(Number(f.mrp || 0) * 100), image_url: f.image_url, is_veg: f.is_veg, available: f.available, bestseller: f.bestseller, kind: f.kind, unit: f.unit, category_id: f.category_id };
    setBusy(true);
    try {
      if (isNew) await api('/partner/menu', { body }); else await api(`/partner/menu/${id}`, { method: 'PUT', body });
      toast(isNew ? `${body.name} added to menu 🎉` : 'Saved'); router.back();
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const del = () => Alert.alert('Delete item?', f.name, [{ text: 'Cancel' }, { text: 'Delete', style: 'destructive', onPress: async () => {
    try { await api(`/partner/menu/${id}`, { method: 'DELETE' }); toast('Deleted'); router.back(); } catch (e: any) { toast(e.message, 'err'); }
  } }]);
  const scopeCats = cats.filter((c) => (f.kind === 'food' ? c.scope === 'food' : c.scope !== 'food'));

  return (
    <Screen>
      <Header title={isNew ? 'New item' : 'Edit item'} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: 'center' }}><ImagePick value={f.image_url} onChange={(v) => set('image_url', v)} size={130} aspect={[4, 3]} label="Add photo" /></View>
          <View style={{ flexDirection: 'row', gap: 8 }}>{[['food', '🍛 Dish'], ['grocery', '🥛 Grocery'], ['product', '🛍️ Product']].map(([k, l]) => <Chip key={k} label={l} active={f.kind === k} onPress={() => set('kind', k)} />)}</View>
          <Input label="Name *" value={f.name} onChangeText={(v) => set('name', v)} maxLength={100} placeholder={f.kind === 'grocery' ? 'Doodh (Full Cream)' : 'Paneer Butter Masala'} />
          <Input label="Description" value={f.description} onChangeText={(v) => set('description', v)} multiline maxLength={300} />
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <View style={{ flex: 1 }}><Input label="Price (₹) *" value={f.price} onChangeText={(v) => set('price', v.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" /></View>
            <View style={{ flex: 1 }}><Input label="MRP (₹)" value={f.mrp} onChangeText={(v) => set('mrp', v.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" placeholder="optional" /></View>
          </View>
          {f.kind !== 'food' && <Input label="Pack size" value={f.unit} onChangeText={(v) => set('unit', v)} placeholder="500 ml, 1 kg, 6 pcs" maxLength={30} />}
          {scopeCats.length > 0 && <>
            <T v="small" bold>Category</T>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{scopeCats.map((c) => <Chip key={c.id} label={`${c.emoji || ''} ${c.name}`} active={f.category_id === c.id} onPress={() => set('category_id', f.category_id === c.id ? null : c.id)} />)}</View>
          </>}
          {[['is_veg', '🟢 Veg', f.kind === 'food'], ['bestseller', '⭐ Bestseller', true], ['available', '✅ In stock', true]].filter((x) => x[2]).map(([k, l]) => (
            <View key={k as string} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: theme.surface, borderRadius: 14, padding: 12 }}>
              <T style={{ flex: 1 }}>{l as string}</T>
              <Switch value={(f as any)[k as string]} onValueChange={(v) => set(k as any, v)} trackColor={{ true: theme.success, false: theme.line }} thumbColor="#fff" />
            </View>
          ))}
          <Button title={isNew ? 'Add to menu' : 'Save changes'} icon="checkmark" loading={busy} onPress={save} />
          {!isNew && <Button title="Delete item" kind="ghost" icon="trash-outline" onPress={del} />}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

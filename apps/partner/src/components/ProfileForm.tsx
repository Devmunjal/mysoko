import * as Location from 'expo-location';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useConfig } from '../lib/config';
import { ImagePick } from './ImagePick';
import { Button, Chip, Input, Ionicons, Pressy, T, useToast } from './ui';

export const TYPES = [
  { value: 'restaurant', label: 'Restaurant / Hotel', emoji: '🍽️' },
  { value: 'home_kitchen', label: 'Home kitchen', emoji: '🏠' },
  { value: 'grocery', label: 'Grocery / Dairy', emoji: '🥛' },
  { value: 'store', label: 'Local store', emoji: '🛍️' },
];

export function ProfileForm({ onSaved, submitLabel = 'Save' }: { onSaved?: () => void; submitLabel?: string }) {
  const { me, reload } = useAuth();
  const { config, theme } = useConfig();
  const toast = useToast();
  const [f, setF] = useState(() => ({
    business_name: me?.business_name || '', owner_name: me?.owner_name || '', type: me?.type || 'restaurant', description: me?.description || '',
    logo_url: me?.logo_url || '', cover_url: me?.cover_url || '', address: me?.address || '', city: me?.city || '', lat: me?.lat ?? null, lng: me?.lng ?? null,
    cuisines: me?.cuisines || '', is_pure_veg: !!me?.is_pure_veg, fssai: me?.fssai || '', avg_prep_min: me?.avg_prep_min || 25,
  }));
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const set = (k: keyof typeof f, v: any) => setF((x) => ({ ...x, [k]: v }));
  const cities = config.delivery?.cities || [];

  const pin = async () => {
    setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') return toast('Location permission denied', 'err');
      const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setF((x) => ({ ...x, lat: p.coords.latitude, lng: p.coords.longitude }));
      toast('📍 Store location pinned — stand inside your shop for best accuracy');
    } catch (e: any) { toast(e.message, 'err'); } finally { setLocating(false); }
  };
  const save = async () => {
    if (!f.business_name.trim() || !f.owner_name.trim() || !f.city.trim() || !f.address.trim()) return toast('Business name, owner, address and city are required', 'err');
    setBusy(true);
    try { await api('/partner/me', { method: 'PUT', body: { ...f, avg_prep_min: Number(f.avg_prep_min) || 25 } }); await reload(); toast('Saved'); onSaved?.(); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      <Animated.View style={{ gap: 8 }}>
        <T v="h3">What do you run?</T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {TYPES.map((t) => (
            <Pressy key={t.value} onPress={() => set('type', t.value)} style={{ width: '47%', padding: 14, borderRadius: 16, borderWidth: 2, borderColor: f.type === t.value ? theme.primary : theme.line, backgroundColor: f.type === t.value ? theme.soft : theme.surface }}>
              <T v="h2">{t.emoji}</T><T v="small" bold>{t.label}</T>
            </Pressy>
          ))}
        </View>
      </Animated.View>
      <View style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-end' }}>
        <View style={{ gap: 4 }}><T v="small" bold>Logo</T><ImagePick value={f.logo_url} onChange={(v) => set('logo_url', v)} label="Logo" /></View>
        <View style={{ gap: 4, flex: 1 }}><T v="small" bold>Cover photo</T><ImagePick value={f.cover_url} onChange={(v) => set('cover_url', v)} label="Cover" aspect={[16, 9]} /></View>
      </View>
      <Input label="Business name *" value={f.business_name} onChangeText={(v) => set('business_name', v)} maxLength={80} />
      <Input label="Owner name *" value={f.owner_name} onChangeText={(v) => set('owner_name', v)} maxLength={60} />
      <Input label="About your food" value={f.description} onChangeText={(v) => set('description', v)} multiline maxLength={300} />
      <Input label="Cuisines" value={f.cuisines} onChangeText={(v) => set('cuisines', v)} placeholder="North Indian, Thali, Chinese" maxLength={120} />
      <Input label="Shop address *" value={f.address} onChangeText={(v) => set('address', v)} maxLength={200} />
      <T v="small" bold>City *</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{cities.map((c) => <Chip key={c} label={c} active={f.city === c} onPress={() => set('city', c)} />)}</View>
      {!cities.includes(f.city) && <Input value={f.city} onChangeText={(v) => set('city', v)} placeholder="Other city" maxLength={60} />}
      <Pressy onPress={pin} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, backgroundColor: f.lat ? theme.success + '1A' : theme.soft }}>
        <Ionicons name={f.lat ? 'checkmark-circle' : 'location'} size={22} color={f.lat ? theme.success : theme.primary} />
        <View style={{ flex: 1 }}><T v="h3">{locating ? 'Finding your shop…' : f.lat ? 'Shop location pinned' : 'Pin shop location'}</T><T v="small" muted>Riders use this to reach you</T></View>
      </Pressy>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1 }}><Input label="FSSAI licence" value={f.fssai} onChangeText={(v) => set('fssai', v)} keyboardType="number-pad" maxLength={14} /></View>
        <View style={{ flex: 1 }}><Input label="Prep time (min)" value={String(f.avg_prep_min)} onChangeText={(v) => set('avg_prep_min', v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={3} /></View>
      </View>
      <Pressy onPress={() => set('is_pure_veg', !f.is_pure_veg)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Ionicons name={f.is_pure_veg ? 'checkbox' : 'square-outline'} size={22} color={theme.success} /><T>Pure veg 🟢</T>
      </Pressy>
      <Button title={submitLabel} icon="checkmark" loading={busy} onPress={save} />
    </ScrollView>
  );
}

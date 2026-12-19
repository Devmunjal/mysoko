import * as Location from 'expo-location';
import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Badge, Button, Card, Chip, Empty, Header, Input, Ionicons, Pressy, Screen, T, useToast } from '../components/ui';
import { api } from '../lib/api';
import { useConfig } from '../lib/config';

const blank = { label: 'Home', line1: '', line2: '', landmark: '', city: '', pincode: '', lat: null as number | null, lng: null as number | null, is_default: false };

export default function Addresses() {
  const { config, theme } = useConfig();
  const toast = useToast();
  const [list, setList] = useState<any[]>([]);
  const [form, setForm] = useState<typeof blank | null>(null);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const load = useCallback(() => api('/user/addresses').then(setList).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  const cities = config.delivery?.cities || [];
  const set = (k: keyof typeof blank, v: any) => setForm((f) => (f ? { ...f, [k]: v } : f));

  const locate = async () => {
    setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') { toast('Location permission denied', 'err'); return; }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const [g] = await Location.reverseGeocodeAsync(pos.coords).catch(() => [] as Location.LocationGeocodedAddress[]);
      setForm((f) => f && {
        ...f, lat: pos.coords.latitude, lng: pos.coords.longitude,
        line1: f.line1 || [g?.name, g?.street].filter(Boolean).join(', '),
        line2: f.line2 || g?.district || '',
        city: cities.find((c) => c.toLowerCase() === (g?.city || g?.subregion || '').toLowerCase()) || f.city || g?.city || '',
        pincode: f.pincode || g?.postalCode || '',
      });
      toast('📍 Location pinned');
    } catch (e: any) { toast(e.message || 'Could not get location', 'err'); } finally { setLocating(false); }
  };

  const save = async () => {
    if (!form) return;
    if (!form.line1.trim() || !form.city.trim()) return toast('House / street and city are required', 'err');
    setBusy(true);
    try { await api('/user/addresses', { body: form }); setForm(null); load(); toast('Address saved'); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const del = (a: any) => Alert.alert('Delete address?', `${a.label}: ${a.line1}`, [{ text: 'Cancel' }, {
    text: 'Delete', style: 'destructive', onPress: async () => { try { await api(`/user/addresses/${a.id}`, { method: 'DELETE' }); load(); } catch (e: any) { toast(e.message, 'err'); } },
  }]);

  if (form) {
    return (
      <Screen>
        <Header title="New address" right={<Pressy onPress={() => setForm(null)}><T color={theme.primary} bold>Cancel</T></Pressy>} />
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }} keyboardShouldPersistTaps="handled">
            <Pressy onPress={locate} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: theme.radius, backgroundColor: form.lat ? theme.success + '1A' : theme.soft }}>
              <Ionicons name={form.lat ? 'checkmark-circle' : 'navigate'} size={22} color={form.lat ? theme.success : theme.primary} />
              <View style={{ flex: 1 }}><T v="h3">{locating ? 'Finding you…' : form.lat ? 'Location pinned' : 'Use my current location'}</T><T v="small" muted>Helps the rider find you faster</T></View>
            </Pressy>
            <View style={{ flexDirection: 'row', gap: 8 }}>{['Home', 'Work', 'Hostel', 'Other'].map((l) => <Chip key={l} label={l} active={form.label === l} onPress={() => set('label', l)} />)}</View>
            <Input label="House no. / Street *" value={form.line1} onChangeText={(v) => set('line1', v)} maxLength={200} />
            <Input label="Area / Colony" value={form.line2} onChangeText={(v) => set('line2', v)} maxLength={200} />
            <Input label="Landmark" value={form.landmark} onChangeText={(v) => set('landmark', v)} placeholder="Near…" maxLength={100} />
            <T v="small" bold>City *</T>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{cities.map((c) => <Chip key={c} label={c} active={form.city === c} onPress={() => set('city', c)} />)}</View>
            {!cities.includes(form.city) && <Input value={form.city} onChangeText={(v) => set('city', v)} placeholder="Other city" maxLength={60} />}
            <Input label="Pincode" value={form.pincode} onChangeText={(v) => set('pincode', v.replace(/\D/g, ''))} keyboardType="number-pad" maxLength={6} />
            <Pressy onPress={() => set('is_default', !form.is_default)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Ionicons name={form.is_default ? 'checkbox' : 'square-outline'} size={22} color={theme.primary} /><T>Make this my default address</T>
            </Pressy>
            <Button title="Save address" icon="checkmark" loading={busy} onPress={save} />
          </ScrollView>
        </KeyboardAvoidingView>
      </Screen>
    );
  }

  return (
    <Screen>
      <Header title="Saved addresses" />
      <FlatList data={list} keyExtractor={(a) => String(a.id)} contentContainerStyle={{ padding: 16, gap: 12 }}
        ListHeaderComponent={<Button kind="soft" icon="add" title="Add new address" onPress={() => setForm({ ...blank, city: cities[0] || '' })} style={{ marginBottom: 4 }} />}
        ListEmptyComponent={<Empty emoji="🏠" title="No addresses yet" sub="Add one to start ordering" />}
        renderItem={({ item: a, index }) => (
          <Animated.View>
            <Card style={{ flexDirection: 'row', gap: 12 }}>
              <Ionicons name={a.label === 'Work' ? 'briefcase' : a.label === 'Hostel' ? 'school' : 'home'} size={22} color={theme.primary} />
              <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}><T v="h3">{a.label}</T>{a.is_default && <Badge label="Default" />}</View>
                <T v="small" muted>{[a.line1, a.line2, a.landmark, a.city, a.pincode].filter(Boolean).join(', ')}</T>
              </View>
              <Pressy onPress={() => del(a)} style={{ padding: 4 }}><Ionicons name="trash-outline" size={20} color={theme.danger} /></Pressy>
            </Card>
          </Animated.View>
        )} />
    </Screen>
  );
}

import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { ImagePick } from '../components/ImagePick';
import { Button, Card, Chip, Header, Input, Pressy, Screen, T, useToast } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useConfig } from '../lib/config';

export const VEHICLES = [
  { value: 'bike', label: 'Bike', emoji: '🏍️' },
  { value: 'scooter', label: 'Scooter', emoji: '🛵' },
  { value: 'ev', label: 'Electric', emoji: '⚡' },
  { value: 'cycle', label: 'Cycle', emoji: '🚲' },
];

export function RiderForm({ onSaved, submitLabel }: { onSaved?: () => void; submitLabel: string }) {
  const { me, reload } = useAuth();
  const { config, theme } = useConfig();
  const toast = useToast();
  const [f, setF] = useState({ name: me?.name || '', city: me?.city || '', vehicle: me?.vehicle || 'bike', vehicle_no: me?.vehicle_no || '', photo_url: me?.photo_url || '' });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const cities = config.delivery?.cities || [];
  const save = async () => {
    if (!f.name.trim() || !f.city.trim()) return toast('Name and city are required', 'err');
    setBusy(true);
    try { await api('/rider/me', { method: 'PUT', body: { ...f, name: f.name.trim(), vehicle_no: f.vehicle_no.toUpperCase().trim() } }); await reload(); toast('Saved'); onSaved?.(); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      <View style={{ alignItems: 'center', gap: 6 }}><ImagePick value={f.photo_url} onChange={(v) => set('photo_url', v)} label="Your photo" size={110} /><T v="tiny" muted>Customers see this photo</T></View>
      <Input label="Full name *" value={f.name} onChangeText={(v) => set('name', v)} maxLength={60} />
      <T v="small" bold>City *</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{cities.map((c) => <Chip key={c} label={c} active={f.city === c} onPress={() => set('city', c)} />)}</View>
      {!cities.includes(f.city) && <Input value={f.city} onChangeText={(v) => set('city', v)} placeholder="Other city" maxLength={60} />}
      <T v="small" bold>Vehicle</T>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {VEHICLES.map((v) => (
          <Pressy key={v.value} onPress={() => set('vehicle', v.value)} style={{ flex: 1, alignItems: 'center', paddingVertical: 12, borderRadius: 16, borderWidth: 2, borderColor: f.vehicle === v.value ? theme.primary : theme.line, backgroundColor: f.vehicle === v.value ? theme.soft : theme.surface }}>
            <T v="h2">{v.emoji}</T><T v="tiny" bold>{v.label}</T>
          </Pressy>
        ))}
      </View>
      {f.vehicle !== 'cycle' && <Input label="Vehicle number" value={f.vehicle_no} onChangeText={(v) => set('vehicle_no', v)} autoCapitalize="characters" placeholder="UP75 AB 1234" maxLength={20} />}
      <Button title={submitLabel} icon="checkmark" loading={busy} onPress={save} />
    </ScrollView>
  );
}

function Waiting({ onEdit }: { onEdit: () => void }) {
  const { me, reload, logout } = useAuth();
  useEffect(() => { const t = setInterval(reload, 15000); return () => clearInterval(t); }, [reload]);
  const rejected = me?.status === 'rejected';
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 12 }}>
      <Animated.Text style={{ fontSize: 84 }}>{rejected ? '📝' : '🛵'}</Animated.Text>
      <Animated.View style={{ alignItems: 'center', gap: 8 }}>
        <T v="h1" center>{rejected ? 'Application not approved' : `Welcome, ${me?.name?.split(' ')[0]}!`}</T>
        <T muted center>{rejected ? me?.block_reason || 'Contact support to know more.' : 'Our team will verify your details and call you. Once approved, this screen turns into your delivery dashboard automatically.'}</T>
      </Animated.View>
      <Card style={{ alignSelf: 'stretch', gap: 6, marginTop: 8 }}>
        <T v="h3">Keep ready</T>
        <T v="small" muted>• Driving licence & RC</T>
        <T v="small" muted>• Aadhaar card</T>
        <T v="small" muted>• Smartphone with GPS & internet</T>
      </Card>
      <Button title="Edit details" kind="soft" icon="create-outline" onPress={onEdit} style={{ alignSelf: 'stretch' }} />
      <Button title="Chat with support" kind="ghost" icon="chatbubbles-outline" onPress={() => router.push('/support')} />
      <Button title="Log out" kind="ghost" onPress={logout} />
    </View>
  );
}

export default function Onboarding() {
  const { me } = useAuth();
  const [editing, setEditing] = useState(!me?.name);
  if (!editing && me?.name) return <Screen><Waiting onEdit={() => setEditing(true)} /></Screen>;
  return (
    <Screen>
      <Header title={me?.name ? 'Your details' : 'Join as a delivery partner'} subtitle="Earn on every delivery" back={false} />
      <RiderForm submitLabel={me?.name ? 'Save' : 'Submit'} onSaved={() => setEditing(false)} />
    </Screen>
  );
}

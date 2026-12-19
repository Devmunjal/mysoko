import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, ScrollView, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { rupees } from '../../components/OrderCard';
import { Badge, Button, Card, Header, Ionicons, Pressy, Skeleton, T, useToast } from '../../components/ui';
import { api } from '../../lib/api';
import { useConfig } from '../../lib/config';
import { navUrl } from '../../lib/tracking';

const NOT_DELIVERED = ['Customer not at home', 'Phone not reachable', 'Wrong address', 'Customer refused'];

/** A tiffin batch: pick up all tiffins at one kitchen, then deliver stop by stop. */
export default function Batch() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { theme } = useConfig();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [b, setB] = useState<any>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => api(`/rider/tiffin/batches/${id}`).then(setB).catch((e) => { toast(e.message, 'err'); router.back(); }), [id, toast]);
  useEffect(() => { load(); }, [load]);

  const act = async (action: string) => {
    setBusy(action);
    try {
      const r = await api(`/rider/tiffin/batches/${id}/${action}`, { method: 'POST' });
      if (action === 'release') { toast('Batch released'); router.back(); return; }
      setB(r);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(null); }
  };
  const drop = async (d: any, action: 'deliver' | 'fail', note = '') => {
    setBusy(`d${d.id}`);
    try {
      const r = await api(`/rider/tiffin/drops/${d.id}/${action}`, { body: { note } });
      setB(r);
      Haptics.notificationAsync(action === 'deliver' ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning).catch(() => {});
      if (r.status === 'done') toast(`🎉 Batch done — you earned ${rupees(r.earned_paise)}`);
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(null); }
  };
  const failDrop = (d: any) => Alert.alert('Not delivered?', 'The customer keeps this meal on their pass.', [
    ...NOT_DELIVERED.map((n) => ({ text: n, onPress: () => drop(d, 'fail', n) })),
    { text: 'Back', style: 'cancel' as const },
  ]);
  const go = (lat?: number, lng?: number) => (lat && lng ? Linking.openURL(navUrl(lat, lng)) : toast('No map pin — call the customer', 'err'));

  if (!b) return <View style={{ flex: 1, backgroundColor: theme.background }}><Header title="Tiffin batch" /><View style={{ padding: 16, gap: 12 }}><Skeleton h={140} /><Skeleton h={120} /><Skeleton h={120} /></View></View>;
  const picked = b.status === 'picked';
  const nextId = b.stops.find((s: any) => s.status === 'pending')?.id;

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <Header title={`🍱 ${b.slot} batch`} subtitle={`${b.delivered}/${b.drops} delivered · ${rupees(b.earned_paise)} earned`} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: insets.bottom + 120 }}>
        <Card style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Ionicons name="restaurant" size={18} color={theme.primary} />
            <T v="h3" style={{ flex: 1 }}>{b.pickup.name}</T>
            <Badge label={picked ? 'Picked up' : b.status === 'done' ? 'Done' : 'Pickup'} />
          </View>
          <T v="small" muted>{b.pickup.address}</T>
          <T v="small">You earn {rupees(b.pickup_rate_paise)} for pickup + {rupees(b.drop_paise)} per tiffin delivered</T>
          {!picked && b.status === 'assigned' && (
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
              <Button small kind="soft" icon="navigate" title="Navigate" onPress={() => go(b.pickup.lat, b.pickup.lng)} />
              <Button small kind="soft" icon="call" title="Call kitchen" onPress={() => Linking.openURL(`tel:${b.pickup.phone}`)} />
            </View>
          )}
        </Card>

        <T v="h2">Stops</T>
        {b.stops.map((d: any, i: number) => {
          const isNext = picked && d.id === nextId;
          const done = d.status !== 'pending';
          return (
            <Animated.View key={d.id}>
              <Card style={{ gap: 6, opacity: done ? 0.55 : 1, borderWidth: isNext ? 2 : 0, borderColor: theme.primary }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: done ? (d.status === 'delivered' ? theme.success : theme.danger) : theme.soft }}>
                    {done ? <Animated.View><Ionicons name={d.status === 'delivered' ? 'checkmark' : 'close'} size={16} color="#fff" /></Animated.View> : <T v="small" bold color={theme.primary}>{d.seq}</T>}
                  </View>
                  <T v="h3" style={{ flex: 1 }}>{d.customer?.name || `+91 ${d.customer?.phone}`}</T>
                  {d.status === 'failed' && <T v="tiny" color={theme.danger}>{d.note}</T>}
                </View>
                <T v="small">📍 {[d.address?.line1, d.address?.line2, d.address?.landmark].filter(Boolean).join(', ')}</T>
                {picked && !done && (
                  <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                    <Pressy onPress={() => go(d.address?.lat, d.address?.lng)} style={{ padding: 10, borderRadius: 12, backgroundColor: theme.soft }}><Ionicons name="navigate" size={18} color={theme.primary} /></Pressy>
                    <Pressy onPress={() => Linking.openURL(`tel:${d.customer?.phone}`)} style={{ padding: 10, borderRadius: 12, backgroundColor: theme.soft }}><Ionicons name="call" size={18} color={theme.primary} /></Pressy>
                    <Button small icon="checkmark-circle" title="Delivered" loading={busy === `d${d.id}`} onPress={() => drop(d, 'deliver')} style={{ flex: 1 }} />
                    <Button small kind="ghost" title="Couldn't" onPress={() => failDrop(d)} />
                  </View>
                )}
              </Card>
            </Animated.View>
          );
        })}
      </ScrollView>

      {b.status !== 'done' && (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, paddingBottom: insets.bottom + 12, backgroundColor: theme.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, gap: 8, elevation: 12 }}>
          {b.status === 'assigned' && <Button icon="bag-check" title={`Picked up all ${b.drops} tiffins`} loading={busy === 'pickup'} onPress={() => act('pickup')} />}
          {b.status === 'assigned' && <Button kind="ghost" title="Release batch" onPress={() => Alert.alert('Release this batch?', 'Another rider will take it.', [{ text: 'Keep' }, { text: 'Release', style: 'destructive', onPress: () => act('release') }])} />}
          {picked && b.pending === 0 && <Button icon="flag" title="Finish batch" loading={busy === 'finish'} onPress={() => act('finish')} />}
          {picked && b.pending > 0 && <T v="small" muted center>{b.pending} stop{b.pending > 1 ? 's' : ''} left</T>}
        </View>
      )}
    </View>
  );
}

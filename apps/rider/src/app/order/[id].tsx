import * as Haptics from 'expo-haptics';
import * as Location from 'expo-location';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Linking, ScrollView, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { rupees, STATUS_LABEL } from '../../components/OrderCard';
import { Badge, Button, Card, Ionicons, Pressy, Skeleton, T, useToast } from '../../components/ui';
import { api } from '../../lib/api';
import { useConfig } from '../../lib/config';
import { navUrl } from '../../lib/tracking';

const STEPS = ['accepted', 'ready', 'out_for_delivery', 'delivered'];

export default function RiderOrder() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { theme } = useConfig();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [o, setO] = useState<any>(null);
  const [me, setMe] = useState<{ latitude: number; longitude: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const mapRef = useRef<MapView>(null);

  const load = useCallback(async () => {
    try {
      const list = await api('/rider/orders');
      const found = list.find((x: any) => String(x.id) === id);
      if (found) setO(found);
      else { const done = await api('/rider/orders?status=done'); setO(done.find((x: any) => String(x.id) === id) ?? null); }
    } catch (e: any) { toast(e.message, 'err'); }
  }, [id]);
  useEffect(() => { load(); const t = setInterval(load, 8000); return () => clearInterval(t); }, [load]);
  useEffect(() => { Location.getCurrentPositionAsync({}).then((p) => setMe(p.coords)).catch(() => {}); }, []);

  const pickup = o?.pickup?.lat != null ? { latitude: o.pickup.lat, longitude: o.pickup.lng } : null;
  const drop = o?.drop?.lat != null ? { latitude: Number(o.drop.lat), longitude: Number(o.drop.lng) } : null;
  useEffect(() => {
    const pts = [pickup, drop, me].filter(Boolean) as { latitude: number; longitude: number }[];
    if (pts.length > 1) setTimeout(() => mapRef.current?.fitToCoordinates(pts, { edgePadding: { top: 60, bottom: 60, left: 60, right: 60 }, animated: true }), 400);
  }, [o?.id, !!me]);

  if (!o) return <View style={{ flex: 1, backgroundColor: theme.background, padding: 16, paddingTop: insets.top + 16, gap: 12 }}><Skeleton h={260} /><Skeleton h={140} /></View>;

  const act = async (action: 'pickup' | 'deliver' | 'release') => {
    setBusy(true);
    try {
      const r = await api(`/rider/orders/${o.id}/${action}`, { method: 'POST' });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (action === 'release') { toast('Order released'); router.back(); return; }
      setO(r);
      if (action === 'deliver') toast(`🎉 Delivered! +${rupees(r.rider_payout_paise)}`);
      else toast('Picked up — drive safe 🛵');
    } catch (e: any) { toast(e.message, 'err'); load(); } finally { setBusy(false); }
  };
  const confirmDeliver = () => {
    const cod = o.payment_method === 'cod';
    Alert.alert('Delivered?', cod ? `Collect ${rupees(o.total_paise)} cash from the customer first.` : 'Customer has already paid online.', [
      { text: 'Not yet' }, { text: cod ? `Collected ${rupees(o.total_paise)}` : 'Yes, delivered', onPress: () => act('deliver') },
    ]);
  };
  const target = o.status === 'out_for_delivery' ? drop : pickup;
  const step = STEPS.indexOf(o.status === 'preparing' ? 'accepted' : o.status);
  const done = ['delivered', 'cancelled', 'rejected'].includes(o.status);

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <View style={{ height: 300 }}>
        <MapView ref={mapRef} style={{ flex: 1 }} showsUserLocation showsMyLocationButton
          initialRegion={{ latitude: (pickup || drop || me || { latitude: 26.7856 }).latitude, longitude: (pickup || drop || me || { longitude: 79.0158 }).longitude, latitudeDelta: 0.04, longitudeDelta: 0.04 }}>
          {pickup && <Marker coordinate={pickup} title={o.pickup.name}><T v="h1">🏪</T></Marker>}
          {drop && <Marker coordinate={drop} title={o.customer?.name || 'Customer'}><T v="h1">🏠</T></Marker>}
        </MapView>
        <Pressy onPress={() => router.back()} style={{ position: 'absolute', top: insets.top + 8, left: 12, width: 42, height: 42, borderRadius: 21, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', elevation: 4 }}>
          <Ionicons name="chevron-back" size={22} color="#222" />
        </Pressy>
      </View>
      <ScrollView style={{ marginTop: -24 }} contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}>
        <Animated.View>
          <Card style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <T v="h2" style={{ flex: 1 }}>#{o.code}</T>
              <Badge label={STATUS_LABEL[o.status] || o.status} />
            </View>
            {!done && (
              <View style={{ flexDirection: 'row', gap: 4 }}>
                {STEPS.map((s, i) => <View key={s} style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: i <= step ? theme.primary : theme.line }} />)}
              </View>
            )}
            {o.payment_method === 'cod' && !done && (
              <Animated.View style={{ backgroundColor: '#FFF3C4', borderRadius: 14, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <T v="h1">💵</T><View style={{ flex: 1 }}><T v="small" muted>Collect cash</T><T v="h1">{rupees(o.total_paise)}</T></View>
              </Animated.View>
            )}
          </Card>
        </Animated.View>

        {[
          { key: 'pickup', icon: 'storefront', title: o.pickup.name, sub: o.pickup.address, phone: o.pickup.phone, point: pickup, active: o.status !== 'out_for_delivery' },
          { key: 'drop', icon: 'home', title: o.customer?.name || 'Customer', sub: [o.drop?.line1, o.drop?.line2, o.drop?.landmark && `near ${o.drop.landmark}`, o.drop?.city].filter(Boolean).join(', '), phone: o.customer?.phone, point: drop, active: o.status === 'out_for_delivery' },
        ].map((p, i) => (
          <Animated.View key={p.key}>
            <Card style={{ flexDirection: 'row', gap: 12, alignItems: 'center', borderWidth: p.active && !done ? 2 : 0, borderColor: theme.primary }}>
              <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: theme.soft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={p.icon as any} size={20} color={theme.primary} /></View>
              <View style={{ flex: 1 }}><T v="tiny" muted>{p.key === 'pickup' ? 'PICKUP' : 'DROP'}</T><T v="h3">{p.title}</T><T v="small" muted>{p.sub}</T></View>
              {p.phone ? <Pressy onPress={() => Linking.openURL(`tel:${p.phone}`)} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: theme.success + '1A', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="call" size={18} color={theme.success} /></Pressy> : null}
            </Card>
          </Animated.View>
        ))}

        <Card style={{ gap: 4 }}>
          <T v="h3" style={{ marginBottom: 4 }}>Items</T>
          {(o.items || []).map((it: any, i: number) => <T key={i} v="small">{it.qty} × {it.name}</T>)}
          {o.notes ? <T v="small" color="#B7791F" style={{ marginTop: 6 }}>📝 {o.notes}</T> : null}
        </Card>

        {!done && (
          <View style={{ gap: 10 }}>
            {target && <Button kind="outline" icon="navigate" title={o.status === 'out_for_delivery' ? 'Navigate to customer' : 'Navigate to pickup'} onPress={() => Linking.openURL(navUrl(target.latitude, target.longitude))} />}
            {o.status === 'out_for_delivery'
              ? <Button icon="checkmark-done" title="Mark delivered" loading={busy} onPress={confirmDeliver} />
              : <Button icon="bag-check" title={o.status === 'ready' ? 'Picked up the order' : 'Waiting for kitchen to mark ready…'} disabled={o.status !== 'ready'} loading={busy} onPress={() => act('pickup')} />}
            {o.status !== 'out_for_delivery' && <Button kind="ghost" title="Can’t do this order" onPress={() => Alert.alert('Release order?', 'Another rider will take it.', [{ text: 'Keep' }, { text: 'Release', style: 'destructive', onPress: () => act('release') }])} />}
          </View>
        )}
        {o.status === 'delivered' && <Animated.View><T v="h1" center>🎉 +{rupees(o.rider_payout_paise)} earned</T></Animated.View>}
      </ScrollView>
    </View>
  );
}

import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Linking, ScrollView, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import Animated, { Easing, FadeIn, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { Badge, Button, Card, Header, Ionicons, Pressy, Screen, Skeleton, T, useToast, type IconName } from '../../components/ui';
import { api, rupees } from '../../lib/api';
import { useConfig } from '../../lib/config';

const STEPS: { key: string; label: string; icon: IconName; sub: string }[] = [
  { key: 'placed', label: 'Order placed', icon: 'receipt', sub: 'Waiting for the kitchen to accept' },
  { key: 'accepted', label: 'Accepted', icon: 'thumbs-up', sub: 'Kitchen has your order' },
  { key: 'preparing', label: 'Preparing', icon: 'flame', sub: 'Your food is being cooked with love' },
  { key: 'ready', label: 'Ready', icon: 'bag-check', sub: 'Packed and ready for pickup' },
  { key: 'out_for_delivery', label: 'On the way', icon: 'bicycle', sub: 'Rider is heading to you' },
  { key: 'delivered', label: 'Delivered', icon: 'home', sub: 'Enjoy your meal! 😋' },
];

function Pulse({ color }: { color: string }) {
  const s = useSharedValue(1);
  useEffect(() => { s.value = withRepeat(withSequence(withTiming(1.5, { duration: 1500, easing: Easing.out(Easing.quad) }), withTiming(1, { duration: 0 })), -1); }, []);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: s.value }], opacity: 2 - s.value }));
  return <Animated.View style={[{ position: 'absolute', width: 40, height: 40, borderRadius: 20, backgroundColor: color }, a]} />;
}

export default function OrderTrack() {
  const { id, placed } = useLocalSearchParams<{ id: string; placed?: string }>();
  const { theme, config } = useConfig();
  const toast = useToast();
  const [o, setO] = useState<any>(null);
  const [celebrate, setCelebrate] = useState(placed === '1');
  const mapRef = useRef<MapView>(null);

  const load = useCallback(() => api(`/user/orders/${id}`).then(setO).catch((e) => toast(e.message, 'err')), [id]);
  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    const c = setTimeout(() => setCelebrate(false), 1800);
    return () => { clearInterval(t); clearTimeout(c); };
  }, [load]);

  useEffect(() => {
    if (o?.rider_lat && mapRef.current) mapRef.current.animateToRegion({ latitude: o.rider_lat, longitude: o.rider_lng, latitudeDelta: 0.02, longitudeDelta: 0.02 }, 600);
  }, [o?.rider_lat, o?.rider_lng]);

  if (celebrate) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.success, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
        <Animated.View entering={FadeIn.duration(300)} style={{ width: 110, height: 110, borderRadius: 55, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="checkmark" size={70} color={theme.success} />
        </Animated.View>
        <Animated.View entering={FadeIn.duration(300).delay(120)} style={{ alignItems: 'center', gap: 6 }}><T v="h1" color="#fff">Order placed!</T><T color="#fffd">The kitchen will confirm shortly</T></Animated.View>
      </View>
    );
  }
  if (!o) return <Screen><Header title="Order" /><View style={{ padding: 16, gap: 12 }}><Skeleton h={180} /><Skeleton h={260} /></View></Screen>;

  const idx = STEPS.findIndex((s) => s.key === o.status);
  const cancelled = o.status === 'cancelled' || o.status === 'rejected';
  const showMap = config.features.liveTracking && o.status === 'out_for_delivery' && (o.rider_lat || o.partner_lat);
  const dest = o.address?.lat ? { latitude: o.address.lat, longitude: o.address.lng } : null;

  const cancel = () => Alert.alert('Cancel order?', 'You can cancel until the kitchen accepts.', [
    { text: 'Keep it' },
    { text: 'Cancel order', style: 'destructive', onPress: async () => { try { setO(await api(`/user/orders/${id}/cancel`, { method: 'POST' })); toast('Order cancelled'); } catch (e: any) { toast(e.message, 'err'); } } },
  ]);
  const help = async () => {
    try {
      const t = await api('/user/support/tickets', { body: { subject: `Help with order ${o.code}`, message: `I need help with my order ${o.code}.`, order_id: o.id } });
      router.push(`/support/${t.id}`);
    } catch (e: any) { toast(e.message, 'err'); }
  };

  return (
    <Screen>
      <Header title={`Order ${o.code}`} subtitle={o.partner_name} right={<Button small kind="soft" icon="chatbubbles" title="Help" onPress={help} />} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 60 }}>
        {showMap && (
          <Animated.View style={{ height: 230, borderRadius: theme.radius, overflow: 'hidden' }}>
            <MapView ref={mapRef} style={{ flex: 1 }} initialRegion={{ latitude: o.rider_lat ?? o.partner_lat, longitude: o.rider_lng ?? o.partner_lng, latitudeDelta: 0.03, longitudeDelta: 0.03 }}>
              {o.partner_lat && <Marker coordinate={{ latitude: o.partner_lat, longitude: o.partner_lng }} title={o.partner_name}><T v="h1">🏪</T></Marker>}
              {dest && <Marker coordinate={dest} title="You"><T v="h1">🏠</T></Marker>}
              {o.rider_lat && <Marker coordinate={{ latitude: o.rider_lat, longitude: o.rider_lng }} title={o.rider_name || 'Rider'}><T v="h1">🛵</T></Marker>}
            </MapView>
            {!o.rider_lat && <View style={{ position: 'absolute', bottom: 10, left: 10, right: 10, backgroundColor: '#fffe', borderRadius: 12, padding: 8 }}><T v="small" center>Live location will appear when the rider starts sharing</T></View>}
          </Animated.View>
        )}

        {o.status === 'payment_pending' && (
          <Card style={{ backgroundColor: theme.accent + '30' }}>
            <T v="h3">⏳ Waiting for payment</T>
            <T v="small" muted>If you completed payment it will confirm in a moment. Unpaid orders are cancelled automatically after 45 minutes.</T>
            <Button small kind="outline" title="Cancel order" onPress={cancel} style={{ marginTop: 10, alignSelf: 'flex-start' }} />
          </Card>
        )}

        <Card>
          {cancelled ? (
            <View style={{ alignItems: 'center', gap: 6, padding: 10 }}>
              <T v="hero">😔</T><T v="h2">Order {o.status}</T>
              <T muted center>{o.events.at(-1)?.note || (o.status === 'rejected' ? 'The kitchen couldn’t take this order.' : 'This order was cancelled.')}</T>
              {o.payment_status === 'paid' && <Badge label="Refund will be processed to your original payment method" />}
            </View>
          ) : STEPS.map((s, i) => {
            const done = i <= idx, current = i === idx;
            return (
              <Animated.View key={s.key} style={{ flexDirection: 'row', gap: 14 }}>
                <View style={{ alignItems: 'center', width: 40 }}>
                  <View style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
                    {current && o.status !== 'delivered' && <Pulse color={theme.primary + '55'} />}
                    <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: done ? theme.primary : theme.line, alignItems: 'center', justifyContent: 'center' }}>
                      <Ionicons name={s.icon} size={18} color={done ? '#fff' : theme.muted} />
                    </View>
                  </View>
                  {i < STEPS.length - 1 && <View style={{ width: 3, flex: 1, minHeight: 22, backgroundColor: i < idx ? theme.primary : theme.line, borderRadius: 2 }} />}
                </View>
                <View style={{ flex: 1, paddingBottom: 18, paddingTop: 8 }}>
                  <T v="h3" color={done ? theme.text : theme.muted}>{s.label}</T>
                  {current && <Animated.View><T v="small" muted>{s.sub}</T></Animated.View>}
                  {s.key === 'out_for_delivery' && done && o.rider_name ? <Pressy onPress={() => o.rider_phone && Linking.openURL(`tel:${o.rider_phone}`)} style={{ marginTop: 2 }}><T v="small" color={theme.primary}>🛵 {o.rider_name} {o.rider_phone ? '· Call' : ''}</T></Pressy> : null}
                </View>
              </Animated.View>
            );
          })}
        </Card>

        <Card>
          <T v="h3" style={{ marginBottom: 8 }}>Order summary</T>
          {o.items.map((i: any) => <View key={i.id} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 }}><T>{i.qty} × {i.name}</T><T>{rupees(i.qty * i.price_paise)}</T></View>)}
          <View style={{ height: 1, backgroundColor: theme.line, marginVertical: 8 }} />
          {o.gst_paise > 0 && <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T muted>GST</T><T muted>{rupees(o.gst_paise)}</T></View>}
          {o.delivery_paise > 0 && <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T muted>Delivery</T><T muted>{rupees(o.delivery_paise)}</T></View>}
          {o.platform_fee_paise > 0 && <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T muted>Platform fee</T><T muted>{rupees(o.platform_fee_paise)}</T></View>}
          {o.discount_paise > 0 && <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T color={theme.success}>Coupon {o.coupon_code}</T><T color={theme.success}>−{rupees(o.discount_paise)}</T></View>}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}><T v="h3">Total</T><T v="h3">{rupees(o.total_paise)}</T></View>
          <T v="small" muted style={{ marginTop: 6 }}>{o.payment_method === 'cod' ? '💵 Cash on delivery' : '💳 Paid online'} · {o.payment_status}</T>
        </Card>

        {o.status === 'placed' && <Button kind="outline" title="Cancel order" onPress={cancel} />}
        {o.partner_phone && !cancelled && o.status !== 'delivered' && <Button kind="ghost" icon="call" title={`Call ${o.partner_name}`} onPress={() => Linking.openURL(`tel:${o.partner_phone}`)} />}
      </ScrollView>
    </Screen>
  );
}

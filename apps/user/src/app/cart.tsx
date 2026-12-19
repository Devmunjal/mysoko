import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Card, Empty, Header, Ionicons, Pressy, Screen, Stepper, T, VegDot, useToast } from '../components/ui';
import { api, rupees } from '../lib/api';
import { useCart } from '../lib/cart';
import { useConfig } from '../lib/config';
import { checkout } from '../lib/pay';

export default function Cart() {
  const cart = useCart();
  const { config, theme, paymentsEnabled } = useConfig();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [addresses, setAddresses] = useState<any[]>([]);
  const [addressId, setAddressId] = useState<number | null>(null);
  const [code, setCode] = useState('');
  const [coupon, setCoupon] = useState<{ code: string; title: string; discount_paise: number } | null>(null);
  const [checking, setChecking] = useState(false);
  const [method, setMethod] = useState<'cod' | 'online'>(config.features.cod ? 'cod' : 'online');
  const [notes, setNotes] = useState('');
  const [placing, setPlacing] = useState(false);

  useFocusEffect(useCallback(() => {
    api('/user/addresses').then((a) => { setAddresses(a); setAddressId((cur) => cur ?? a.find((x: any) => x.is_default)?.id ?? a[0]?.id ?? null); }).catch(() => {});
  }, []));

  // re-validate the coupon whenever the cart changes
  useEffect(() => { if (coupon) apply(coupon.code, true); }, [cart.subtotal]);

  // Same slab rule as the server (customerFees): the highest slab whose minimum the cart reaches.
  const slabs = [...(config.delivery?.slabs ?? [{ minPaise: 0, feePaise: 3000 }, { minPaise: 20000, feePaise: 0 }])].sort((a, b) => a.minPaise - b.minPaise);
  const delivery = slabs.filter((s) => cart.subtotal >= s.minPaise).pop()?.feePaise ?? 0;
  const nextSlab = slabs.find((s) => s.minPaise > cart.subtotal && s.feePaise < delivery);
  const platformFreeAbove = config.delivery?.platformFeeFreeAbovePaise ?? 20000;
  const platformFee = platformFreeAbove > 0 && cart.subtotal >= platformFreeAbove ? 0 : (config.delivery?.platformFeePaise ?? 500);
  const gstPct = config.delivery?.foodGstPct ?? 5;
  const gst = Math.round((cart.subtotal * gstPct) / 100);
  const discount = coupon?.discount_paise ?? 0;
  const total = Math.max(0, cart.subtotal + gst + delivery + platformFee - discount);
  const onlineOK = config.features.onlinePayment && paymentsEnabled;

  async function apply(c: string, silent = false) {
    if (!c.trim()) return;
    setChecking(true);
    try {
      const r = await api('/user/coupons/validate', { body: { code: c, partner_id: cart.partnerId, subtotal_paise: cart.subtotal } });
      setCoupon(r);
      if (!silent) toast(`🎉 ${r.code} applied — you save ${rupees(r.discount_paise)}`);
    } catch (e: any) { setCoupon(null); if (!silent) toast(e.message, 'err'); } finally { setChecking(false); }
  }

  const place = async () => {
    if (!addressId) return router.push('/addresses');
    setPlacing(true);
    try {
      const o = await api('/user/orders', { body: { partner_id: cart.partnerId, address_id: addressId, items: cart.items.map((i) => ({ menu_item_id: i.id, qty: i.qty })), coupon_code: coupon?.code ?? '', payment_method: method, notes } });
      if (o.payment) {
        const res = await checkout(o.payment.url, o.payment.id);
        if (res === 'failed') { toast('Payment failed. You can retry from Orders.', 'err'); router.replace(`/order/${o.id}`); return; }
        if (res === 'pending') toast('Waiting for payment confirmation…');
      }
      cart.clear();
      router.replace({ pathname: '/order/[id]', params: { id: String(o.id), placed: '1' } });
    } catch (e: any) { toast(e.message, 'err'); } finally { setPlacing(false); }
  };

  if (!cart.count) return <Screen><Header title="Cart" /><Empty emoji="🛒" title="Your cart is empty" sub="Add something delicious!" action={<Button title="Browse kitchens" onPress={() => router.replace('/')} />} /></Screen>;
  const addr = addresses.find((a) => a.id === addressId);

  return (
    <Screen>
      <Header title={cart.partnerName} subtitle={`${cart.count} items`} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 200 }}>
          <Card>
            {cart.items.map((i) => (
              <Animated.View key={i.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 }}>
                <VegDot veg={i.is_veg !== false} />
                <View style={{ flex: 1 }}><T v="h3" numberOfLines={1}>{i.name}</T><T v="small" muted>{rupees(i.price_paise)}{i.unit ? ` · ${i.unit}` : ''}</T></View>
                <Stepper compact qty={i.qty} onAdd={() => cart.add({ id: cart.partnerId!, name: cart.partnerName }, i)} onRemove={() => cart.remove(i.id)} />
                <T bold style={{ width: 64, textAlign: 'right' }}>{rupees(i.qty * i.price_paise)}</T>
              </Animated.View>
            ))}
            <TextInput placeholder="Add cooking instructions (less spicy, no onion…)" placeholderTextColor={theme.muted} value={notes} onChangeText={setNotes} maxLength={300}
              style={{ marginTop: 8, borderTopWidth: 1, borderTopColor: theme.line, paddingTop: 12, color: theme.text }} />
          </Card>

          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Ionicons name="pricetag" size={20} color={theme.primary} />
              {coupon ? (
                <Animated.View style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}><T v="h3" color={theme.success}>'{coupon.code}' applied</T><T v="small" muted>You save {rupees(coupon.discount_paise)}</T></View>
                  <Pressable onPress={() => { setCoupon(null); setCode(''); }}><T v="small" color={theme.danger} bold>Remove</T></Pressable>
                </Animated.View>
              ) : (
                <>
                  <TextInput placeholder="Enter coupon code" placeholderTextColor={theme.muted} autoCapitalize="characters" value={code} onChangeText={setCode} style={{ flex: 1, fontSize: 15, fontWeight: '600', color: theme.text }} />
                  <Button small kind="soft" title="Apply" loading={checking} onPress={() => apply(code)} />
                </>
              )}
            </View>
            {!coupon && <Pressable onPress={() => router.push('/offers')} style={{ marginTop: 10 }}><T v="small" color={theme.primary} bold>View all offers ›</T></Pressable>}
          </Card>

          <Card onPress={() => router.push('/addresses')}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Ionicons name="location" size={20} color={theme.primary} />
              <View style={{ flex: 1 }}>
                {addr ? <><T v="h3">Deliver to {addr.label}</T><T v="small" muted numberOfLines={1}>{addr.line1}, {addr.city}</T></> : <T v="h3" color={theme.primary}>Add a delivery address</T>}
              </View>
              <T v="small" color={theme.primary} bold>Change</T>
            </View>
            {addresses.length > 1 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, marginTop: 10 }}>
                {addresses.map((a) => <Pressy key={a.id} onPress={() => setAddressId(a.id)} style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, borderWidth: 1.5, borderColor: a.id === addressId ? theme.primary : theme.line }}><T v="small" bold={a.id === addressId}>{a.label}</T></Pressy>)}
              </ScrollView>
            )}
          </Card>

          <Card>
            <T v="h3" style={{ marginBottom: 10 }}>Pay with</T>
            {[
              { key: 'cod' as const, label: 'Cash on delivery', sub: 'Pay cash or UPI to the rider', icon: 'cash-outline' as const, ok: config.features.cod },
              { key: 'online' as const, label: 'Pay online', sub: 'UPI · Cards · Netbanking (Razorpay)', icon: 'card-outline' as const, ok: onlineOK },
            ].filter((m) => m.ok).map((m) => (
              <Pressy key={m.key} onPress={() => setMethod(m.key)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: theme.radius - 6, borderWidth: 1.5, borderColor: method === m.key ? theme.primary : theme.line, backgroundColor: method === m.key ? theme.soft : 'transparent', marginBottom: 8 }}>
                <Ionicons name={m.icon} size={22} color={method === m.key ? theme.primary : theme.muted} />
                <View style={{ flex: 1 }}><T v="h3">{m.label}</T><T v="small" muted>{m.sub}</T></View>
                <Ionicons name={method === m.key ? 'radio-button-on' : 'radio-button-off'} size={22} color={method === m.key ? theme.primary : theme.muted} />
              </Pressy>
            ))}
          </Card>

          <Card>
            <T v="h3" style={{ marginBottom: 8 }}>Bill details</T>
            {[['Item total', rupees(cart.subtotal)], [`GST (${gstPct}%)`, rupees(gst)], ['Delivery fee', delivery ? rupees(delivery) : 'FREE'], ['Platform fee', platformFee ? rupees(platformFee) : 'FREE'], ...(discount ? [['Coupon discount', '−' + rupees(discount)]] : [])].map(([k, v]) => (
              <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}><T muted>{k}</T><T color={k === 'Coupon discount' || v === 'FREE' ? theme.success : undefined}>{v}</T></View>
            ))}
            {nextSlab && <T v="tiny" color={theme.primary}>Add {rupees(nextSlab.minPaise - cart.subtotal)} more for {nextSlab.feePaise ? `₹${nextSlab.feePaise / 100} delivery` : `free delivery${platformFee && nextSlab.minPaise >= platformFreeAbove ? ' and no platform fee' : ''}`}</T>}
            <View style={{ height: 1, backgroundColor: theme.line, marginVertical: 8 }} />
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T v="h3">To pay</T><Animated.Text key={total} style={{ fontWeight: '800', fontSize: 17, color: theme.text }}>{rupees(total)}</Animated.Text></View>
          </Card>
        </ScrollView>
      </KeyboardAvoidingView>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, paddingBottom: insets.bottom + 12, backgroundColor: theme.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 16, elevation: 12 }}>
        <Button title={addressId ? `Place order · ${rupees(total)}` : 'Add address to continue'} icon={method === 'online' ? 'lock-closed' : 'checkmark-circle'} loading={placing} onPress={place} />
      </View>
    </Screen>
  );
}

import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Badge, Button, Card, FoodImage, Header, Ionicons, Pressy, Screen, Skeleton, T, VegDot, useToast } from '../../components/ui';
import { api, rupees } from '../../lib/api';
import { foodAfterOffer, passPrice, perMealPrice, planOffer } from '../../lib/tiffin';
import { useConfig } from '../../lib/config';
import { checkout } from '../../lib/pay';
import { MEAL } from '../(tabs)/tiffin';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const slotsOf = (t: string) => (t === 'lunch_dinner' ? ['lunch', 'dinner'] : [t]);

// Last moment a meal can still be changed (breakfast: the evening before). Mirrors the server rule.
export function cutoffAt(cutoffs: Record<string, string> | undefined, slot: string, day: Date) {
  const [h, m] = (cutoffs?.[slot] ?? (slot === 'breakfast' ? '21:00' : slot === 'dinner' ? '15:00' : '09:00')).split(':').map(Number);
  const d = new Date(day); d.setHours(h, m, 0, 0);
  if (slot === 'breakfast') d.setDate(d.getDate() - 1);
  return d;
}

export default function Plan() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { config, theme, paymentsEnabled } = useConfig();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [plan, setPlan] = useState<any>(null);
  const [addresses, setAddresses] = useState<any[]>([]);
  const [addressId, setAddressId] = useState<number | null>(null);
  const [start, setStart] = useState(0);
  const [method, setMethod] = useState<'cod' | 'online'>('online');
  const [busy, setBusy] = useState(false);

  useFocusEffect(useCallback(() => {
    api('/tiffin-plans').then((ps) => setPlan(ps.find((p: any) => String(p.id) === id) ?? null)).catch(() => {});
    api('/user/addresses').then((a) => { setAddresses(a); setAddressId((c) => c ?? a.find((x: any) => x.is_default)?.id ?? a[0]?.id ?? null); }).catch(() => {});
  }, [id]));

  const rules = config.tiffin;
  // Start days: the first day whose meals are all still before their cutoff, then the next 6.
  const days = useMemo(() => {
    const now = new Date();
    const out: Date[] = [];
    for (let i = 0; out.length < 7 && i < 10; i++) {
      const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + i);
      if (out.length || slotsOf(plan?.meal_type ?? 'lunch').every((sl) => now < cutoffAt(rules?.cutoffs, sl, d))) out.push(d);
    }
    return out;
  }, [plan?.meal_type, rules?.cutoffs]);
  const onlineOK = config.features.onlinePayment && paymentsEnabled;
  const codOK = config.features.cod && !!rules?.allowCod;

  if (!plan) return <Screen><Header title="Tiffin plan" /><View style={{ padding: 16, gap: 12 }}><Skeleton h={200} /><Skeleton h={120} /></View></Screen>;
  const meals = plan.duration_days * plan.meals_per_day;
  const offer = planOffer(plan, config);
  const price = passPrice(plan, config); // after the long-pass offer, delivery included
  const gstPct = config.delivery?.foodGstPct ?? 5;
  const gst = Math.round((foodAfterOffer(plan, config) * gstPct) / 100); // GST is on the food value
  const total = price + gst;
  const perMeal = perMealPrice(plan, config);
  const today = new Date(); today.setHours(12, 0, 0, 0);
  const dayLabel = (d: Date) => { const diff = Math.round((d.getTime() - today.getTime()) / 864e5); return diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : d.toLocaleDateString('en-IN', { weekday: 'long' }); };

  const subscribe = async () => {
    if (!addressId) return router.push('/addresses');
    setBusy(true);
    try {
      const r = await api('/user/subscriptions', { body: { plan_id: plan.id, address_id: addressId, start_date: iso(days[start]), payment_method: codOK ? method : 'online' } });
      if (r.payment) {
        const res = await checkout(r.payment.url, r.payment.id);
        if (res !== 'paid') { toast(res === 'failed' ? 'Payment failed' : 'Payment pending — we’ll activate once confirmed', res === 'failed' ? 'err' : 'ok'); router.replace('/subscriptions'); return; }
      }
      toast('🎉 Subscribed! Your first tiffin arrives ' + dayLabel(days[start]));
      router.replace('/subscriptions');
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };

  return (
    <Screen>
      <Header title={plan.name} subtitle={`by ${plan.partner_name}`} />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 140 }}>
        <Animated.View><FoodImage uri={plan.image_url} seed={plan.id + 7} w="100%" h={180} emoji="🍱" /></Animated.View>
        <Animated.View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}><VegDot veg={plan.is_veg} /><Badge label={MEAL[plan.meal_type]} /><Badge label={`${plan.duration_days} days`} /></Animated.View>
        <Animated.View><T muted>{plan.description}</T></Animated.View>
        {plan.menu_preview ? <Card><T v="h3" style={{ marginBottom: 6 }}>📋 Menu</T>{plan.menu_preview.split('·').map((l: string, i: number) => <T key={i} v="small" style={{ paddingVertical: 2 }}>• {l.trim()}</T>)}</Card> : null}

        <Card>
          <T v="h3" style={{ marginBottom: 10 }}>Start from</T>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {days.map((d, i) => (
              <Pressy key={i} onPress={() => setStart(i)} style={{ width: 58, paddingVertical: 10, borderRadius: 14, alignItems: 'center', backgroundColor: start === i ? theme.primary : theme.background }}>
                <T v="tiny" color={start === i ? '#fff' : theme.muted}>{dayLabel(d) === 'today' ? 'Today' : d.toLocaleDateString('en-IN', { weekday: 'short' })}</T>
                <T v="h2" color={start === i ? '#fff' : theme.text}>{d.getDate()}</T>
              </Pressy>
            ))}
          </ScrollView>
        </Card>

        <Card onPress={() => router.push('/addresses')}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Ionicons name="location" size={20} color={theme.primary} />
            <View style={{ flex: 1 }}>{(() => { const a = addresses.find((x) => x.id === addressId); return a ? <><T v="h3">Deliver to {a.label}</T><T v="small" muted numberOfLines={1}>{a.line1}, {a.city}</T></> : <T v="h3" color={theme.primary}>Add delivery address</T>; })()}</View>
            <Ionicons name="chevron-forward" size={18} color={theme.muted} />
          </View>
        </Card>

        <Card>
          <T v="h3" style={{ marginBottom: 8 }}>Pass price</T>
          {[[`${meals} meals, delivered`, rupees(price + offer.offPaise)], ...(offer.pct ? [[`${plan.duration_days >= 26 ? 'Month' : 'Long pass'} offer (${offer.pct}% off)`, '−' + rupees(offer.offPaise)]] : []), [`GST (${gstPct}%)`, rupees(gst)]].map(([k, v]) => (
            <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 }}><T muted={!v.startsWith('−')} color={v.startsWith('−') ? theme.success : undefined}>{k}</T><T color={v.startsWith('−') ? theme.success : undefined}>{v}</T></View>
          ))}
          <View style={{ height: 1, backgroundColor: theme.line, marginVertical: 8 }} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><T v="h3">Total (paid in advance)</T><T v="h3">{rupees(total)}</T></View>
        </Card>

        <Card style={{ backgroundColor: theme.soft }}>
          <T v="h3" style={{ marginBottom: 6 }}>🤝 Pass rules</T>
          {[
            `Skip any meal before its cutoff (lunch ${rules?.cutoffs?.lunch ?? '09:00'}, dinner ${rules?.cutoffs?.dinner ?? '15:00'}, breakfast ${rules?.cutoffs?.breakfast ?? '21:00'} the evening before).`,
            `Pause for a few days — skipped and paused meals are not lost, your pass just runs longer (up to ${rules?.maxBreakDays ?? 15} break days).`,
            `Cancel any time: unused meals are refunded to your payment method (${rules?.cancelFeePct ?? 5}% fee).`,
            'Change the delivery address any time from My tiffins.',
          ].map((t) => <T key={t} v="small" style={{ paddingVertical: 3 }}>• {t}</T>)}
        </Card>

        {onlineOK && codOK && (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {(['cod', 'online'] as const).map((m) => (
              <Pressy key={m} onPress={() => setMethod(m)} style={{ flex: 1, padding: 14, borderRadius: theme.radius - 4, borderWidth: 1.5, borderColor: method === m ? theme.primary : theme.line, backgroundColor: method === m ? theme.soft : theme.surface, alignItems: 'center' }}>
                <Ionicons name={m === 'cod' ? 'cash-outline' : 'card-outline'} size={22} color={method === m ? theme.primary : theme.muted} />
                <T v="small" bold style={{ marginTop: 4 }}>{m === 'cod' ? 'Pay on delivery' : 'Pay online'}</T>
              </Pressy>
            ))}
          </View>
        )}
      </ScrollView>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, paddingBottom: insets.bottom + 12, backgroundColor: theme.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, flexDirection: 'row', alignItems: 'center', gap: 14, shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 16, elevation: 12 }}>
        <View><T v="h2">{rupees(total)}</T><T v="tiny" muted>{rupees(perMeal)} per meal + GST · free delivery</T></View>
        <Button title="Subscribe" icon="sparkles" loading={busy} onPress={subscribe} style={{ flex: 1 }} />
      </View>
    </Screen>
  );
}

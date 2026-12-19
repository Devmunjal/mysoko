import * as Haptics from 'expo-haptics';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Linking, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Badge, Button, Card, Chip, Empty, Ionicons, Pressy, Skeleton, T, useToast } from '../../components/ui';
import { api, rupees } from '../../lib/api';
import { useConfig } from '../../lib/config';

const MEAL: Record<string, string> = { breakfast: '🌅 Breakfast', lunch: '☀️ Lunch', dinner: '🌙 Dinner', lunch_dinner: '☀️🌙 Both' };
const slotsFor = (t: string) => (t === 'lunch_dinner' ? ['lunch', 'dinner'] : [t]);

export default function Tiffin() {
  const { theme } = useConfig();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<'today' | 'plans'>('today');
  const [data, setData] = useState<any>(null);
  const [plans, setPlans] = useState<any[]>([]);
  const [offers, setOffers] = useState<{ minDays: number; pct: number }[]>([]);
  useEffect(() => { api('/config/user').then((d) => setOffers(d.config?.tiffin?.longPassOffers ?? [])).catch(() => {}); }, []);
  const load = useCallback(() => {
    api('/partner/subscriptions/today').then(setData).catch(() => setData({ subscribers: [], batches: [], cutoffs: {} }));
    api('/partner/plans').then(setPlans).catch(() => {});
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const today: any[] | null = data ? data.subscribers : null;

  // state of one subscriber's slot today
  const slotState = (s: any, slot: string) => {
    if (s.done_slots.includes(slot)) return 'done';
    if (s.skipped_slots.includes(slot)) return 'skipped';
    if (s.paused_today) return 'paused';
    const r = s.with_rider.find((x: any) => x.slot === slot);
    if (r) return r.status === 'failed' ? 'failed' : 'rider';
    return 'due';
  };
  const deliver = async (s: any, slot: string) => {
    setData((d: any) => d && { ...d, subscribers: d.subscribers.map((x: any) => (x.id === s.id ? { ...x, done_slots: [...x.done_slots, slot] } : x)) });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    try { await api(`/partner/subscriptions/${s.id}/deliver`, { body: { slot } }); } catch (e: any) { toast(e.message, 'err'); load(); }
  };
  const callRider = async (slot: string) => {
    try { const r = await api('/partner/tiffin/batches', { body: { slot } }); toast(`🛵 ${r.tiffins} tiffins sent to riders in ${r.batches.length} batch${r.batches.length > 1 ? 'es' : ''}`); load(); } catch (e: any) { toast(e.message, 'err'); }
  };
  const closeSlot = (slot: string) => Alert.alert(`Kitchen closed for ${slot} today?`, 'Nobody loses a meal — every pass simply runs one meal longer. Customers will see it as skipped.', [
    { text: 'Cancel' },
    { text: 'Close', style: 'destructive', onPress: async () => { try { const r = await api('/partner/tiffin/close', { body: { date: data.date, slot } }); toast(`${r.skipped} tiffins moved to the end of their pass`); load(); } catch (e: any) { toast(e.message, 'err'); } } },
  ]);
  const slotsToday: string[] = Array.from(new Set((today || []).flatMap((s) => slotsFor(s.meal_type))));
  const dueIn = (slot: string) => (today || []).filter((s) => slotState(s, slot) === 'due').length;
  const pending = (today || []).filter((s) => slotsFor(s.meal_type).some((x) => ['due', 'rider'].includes(slotState(s, x)))).length;

  return (
    <View style={{ flex: 1, backgroundColor: theme.background, paddingTop: insets.top }}>
      <View style={{ padding: 16, gap: 12 }}>
        <T v="hero">Tiffin 🍱</T>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Chip label={`Today${today ? ` · ${pending} left` : ''}`} active={tab === 'today'} onPress={() => setTab('today')} />
          <Chip label={`My plans · ${plans.length}`} active={tab === 'plans'} onPress={() => setTab('plans')} />
        </View>
      </View>
      {tab === 'today' ? (
        <FlatList data={today || []} keyExtractor={(s) => String(s.id)} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 130, gap: 12 }}
          ListHeaderComponent={today === null ? <View style={{ gap: 12 }}><Skeleton h={120} /><Skeleton h={120} /></View> : slotsToday.length ? (
            <View style={{ gap: 10, marginBottom: 4 }}>
              {slotsToday.map((slot) => {
                const cutoff = data.cutoffs?.[slot] ? new Date(data.cutoffs[slot]) : null;
                const locked = cutoff && cutoff > new Date();
                const batches = (data.batches || []).filter((b: any) => b.slot === slot);
                const n = dueIn(slot);
                return (
                  <Card key={slot} style={{ gap: 8, backgroundColor: theme.soft }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                      <T v="h3" style={{ flex: 1 }}>{MEAL[slot]} · {n} to send</T>
                      {n > 0 && !batches.length && <Pressy onPress={() => closeSlot(slot)}><T v="tiny" color={theme.danger} bold>Kitchen closed?</T></Pressy>}
                    </View>
                    {locked
                      ? <T v="small" muted>Customers can skip until {cutoff!.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })} — final count after that.</T>
                      : n > 0 && <Button small icon="bicycle" title={`Rider bulao · ${n} tiffins`} onPress={() => callRider(slot)} />}
                    {batches.map((b: any) => (
                      <T key={b.id} v="small">🛵 Batch #{b.id}: {b.rider_name ? `${b.rider_name} · ` : 'finding a rider · '}{b.delivered}/{b.drops} delivered{b.status === 'picked' ? ' · on the way' : b.status === 'done' ? ' · done' : ''}</T>
                    ))}
                  </Card>
                );
              })}
            </View>
          ) : undefined}
          ListEmptyComponent={today ? <Empty emoji="🍱" title="No tiffins due today" sub="New subscribers will show up here" /> : undefined}
          renderItem={({ item: s, index }) => {
            const slots = slotsFor(s.meal_type);
            const states = slots.map((x) => slotState(s, x));
            const done = states.every((x) => x !== 'due' && x !== 'rider');
            return (
              <Animated.View>
                <Card style={{ gap: 8, opacity: done ? 0.6 : 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <T v="h3" style={{ flex: 1 }}>{s.customer_name || `+91 ${s.customer_phone}`}</T>
                    {s.paused_today ? <Badge label="⏸ Paused" /> : done ? <Animated.View><Badge label="✓ Done" color={theme.success} bg={theme.success + '1A'} /></Animated.View> : <Badge label={MEAL[s.meal_type]} />}
                  </View>
                  <T v="small" muted>{s.plan_name} · meal {s.meals_delivered + 1} of {s.meals_total}</T>
                  <T v="small">📍 {[s.address?.line1, s.address?.line2, s.address?.landmark].filter(Boolean).join(', ')}</T>
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                    {slots.map((slot, i) => {
                      const st = states[i];
                      const label = { done: `${slot} delivered`, skipped: `${slot} skipped`, paused: 'paused', rider: `${slot} · with rider`, failed: `${slot} · not delivered`, due: `Deliver ${slot}` }[st];
                      const bg = st === 'done' ? theme.success : st === 'due' ? theme.primary : theme.muted;
                      return (
                        <Pressy key={slot} disabled={st !== 'due'} onPress={() => deliver(s, slot)} style={{ flex: 1, paddingVertical: 12, borderRadius: 14, alignItems: 'center', backgroundColor: bg, flexDirection: 'row', justifyContent: 'center', gap: 6 }}>
                          <Ionicons name={st === 'done' ? 'checkmark-done' : st === 'rider' ? 'bicycle' : st === 'due' ? 'bag-handle' : 'remove-circle'} size={16} color="#fff" />
                          <T v="small" bold color="#fff">{label}</T>
                        </Pressy>
                      );
                    })}
                    <Pressy onPress={() => Linking.openURL(`tel:${s.customer_phone}`)} style={{ width: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.soft }}><Ionicons name="call" size={18} color={theme.primary} /></Pressy>
                  </View>
                </Card>
              </Animated.View>
            );
          }} />
      ) : (
        <FlatList data={plans} keyExtractor={(p) => String(p.id)} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 130, gap: 12 }}
          ListEmptyComponent={<Empty emoji="📋" title="No tiffin plans yet" sub="Create plans from the partner website" />}
          ListFooterComponent={plans.length ? <T v="tiny" muted center style={{ marginTop: 8 }}>{offers.map((o) => `${o.minDays}+ day passes: ${o.pct}% off your price`).join(' · ')}{'\n'}Create or edit plans from the partner website</T> : undefined}
          renderItem={({ item: p, index }) => (
            <Animated.View>
              <Card style={{ gap: 4, opacity: p.active ? 1 : 0.5 }}>
                <View style={{ flexDirection: 'row' }}><T v="h3" style={{ flex: 1 }}>{p.name}</T><Badge label={p.active ? 'Live' : 'Hidden'} /></View>
                <T v="small" muted>{MEAL[p.meal_type]} · {p.duration_days} days · {p.meals_per_day} meal/day</T>
                <T v="h2" color={theme.primary}>{rupees(p.price_paise)}</T>
              </Card>
            </Animated.View>
          )} />
      )}
    </View>
  );
}

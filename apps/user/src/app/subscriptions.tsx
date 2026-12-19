import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, FlatList, ScrollView, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Badge, Button, Card, Empty, Header, Ionicons, Pressy, Screen, T, useToast } from '../components/ui';
import { api, rupees } from '../lib/api';
import { useConfig } from '../lib/config';
import { MEAL } from './(tabs)/tiffin';

const SLOT_ICON: Record<string, string> = { breakfast: '🌅', lunch: '☀️', dinner: '🌙' };
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const nice = (d: string) => new Date(d.slice(0, 10) + 'T12:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

export default function Subscriptions() {
  const { theme } = useConfig();
  const toast = useToast();
  const [rows, setRows] = useState<any[]>([]);
  const [open, setOpen] = useState<{ id: number; panel: 'pause' | 'address' } | null>(null);
  const [addresses, setAddresses] = useState<any[]>([]);
  const load = useCallback(() => api('/user/subscriptions').then((r) => setRows(r.items ?? [])).catch(() => {}), []);
  useFocusEffect(useCallback(() => { load(); api('/user/addresses').then(setAddresses).catch(() => {}); }, [load]));

  const call = async (s: any, action: string, body?: any, msg?: string) => {
    try {
      const r = await api(`/user/subscriptions/${s.id}/${action}`, { method: 'POST', body });
      if (msg) toast(msg);
      setOpen(null);
      load();
      return r;
    } catch (e: any) { toast(e.message, 'err'); }
  };

  const toggleMeal = (s: any, date: string, slot: string, skipped: boolean) =>
    call(s, skipped ? 'unskip' : 'skip', { date, slot }, skipped ? `${slot} on ${nice(date)} is back on 🍱` : `Skipped ${slot} on ${nice(date)} — your pass runs a meal longer`);

  const cancel = async (s: any) => {
    try {
      const p = await api(`/user/subscriptions/${s.id}/cancel-preview`);
      const today = p.still_delivered_today?.length ? `\n\nToday's ${p.still_delivered_today.join(' & ')} is already being cooked and will still arrive.` : '';
      const money = p.paid ? `You get back ${rupees(p.refund_paise)} for ${p.meals_refunded} unused meals (${p.fee_pct}% fee) to your original payment method in 5–7 days.` : 'Nothing was paid online, so there is nothing to refund.';
      Alert.alert('Cancel this pass?', money + today, [{ text: 'Keep my pass' }, { text: 'Cancel pass', style: 'destructive', onPress: () => call(s, 'cancel', undefined, 'Pass cancelled' + (p.refund_paise ? ` — ${rupees(p.refund_paise)} refund started` : '')) }]);
    } catch (e: any) { toast(e.message, 'err'); }
  };

  const changeAddress = async (s: any, addressId: number) => {
    try { await api(`/user/subscriptions/${s.id}/address`, { method: 'PUT', body: { address_id: addressId } }); toast('Delivery address updated'); setOpen(null); load(); } catch (e: any) { toast(e.message, 'err'); }
  };

  const tone = (s: any) => (s.paused_now ? '#B7791F' : s.status === 'active' ? theme.success : s.status === 'payment_pending' ? '#B7791F' : theme.muted);
  const label = (s: any) => (s.paused_now ? `paused till ${nice(s.pause_until)}` : s.status.replace('_', ' '));

  return (
    <Screen>
      <Header title="My tiffins" />
      <FlatList data={rows} keyExtractor={(s) => String(s.id)} contentContainerStyle={{ padding: 16, gap: 12 }}
        ListEmptyComponent={<Empty emoji="🍱" title="No tiffin pass yet" action={<Button title="Browse plans" onPress={() => router.navigate('/tiffin')} />} />}
        renderItem={({ item: s, index }) => {
          const active = s.status === 'active';
          const skipped = new Set((s.skips ?? []).map((k: any) => `${k.date.slice(0, 10)}|${k.slot}`));
          const pauseFrom: string | undefined = s.pause_from?.slice(0, 10);
          const pauseUntil: string | undefined = s.pause_until?.slice(0, 10);
          const days = Array.from({ length: 7 }).map((_, i) => { const d = new Date(s.next_change_date + 'T12:00:00'); d.setDate(d.getDate() + i); return iso(d); });
          return (
            <Animated.View>
              <Card>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <T v="h3" style={{ flex: 1 }}>{s.plan_name}</T>
                  <Badge label={label(s)} color={tone(s)} bg={tone(s) + '1A'} />
                </View>
                <T v="small" muted>{s.partner_name} · {MEAL[s.meal_type]} · {rupees(s.amount_paise)}</T>
                <View style={{ height: 8, borderRadius: 4, backgroundColor: theme.line, marginTop: 12, overflow: 'hidden' }}>
                  <View style={{ width: `${(s.meals_delivered / s.meals_total) * 100}%`, height: 8, backgroundColor: theme.success }} />
                </View>
                <T v="tiny" muted style={{ marginTop: 4 }}>
                  {s.meals_delivered} of {s.meals_total} meals delivered · {s.meals_left} left{active && s.expected_end ? ` · ends around ${nice(s.expected_end)}` : ''}
                </T>

                {active && (
                  <>
                    <T v="small" bold style={{ marginTop: 14, marginBottom: 6 }}>Upcoming meals · tap to skip</T>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                      {days.map((d) => {
                        const paused = !!pauseFrom && !!pauseUntil && d >= pauseFrom && d <= pauseUntil;
                        return (
                          <View key={d} style={{ width: 66, padding: 6, borderRadius: 14, backgroundColor: theme.background, alignItems: 'center', gap: 4 }}>
                            <T v="tiny" muted>{new Date(d + 'T12:00:00').toLocaleDateString('en-IN', { weekday: 'short' })} {Number(d.slice(8))}</T>
                            {(s.slots as string[]).map((sl) => {
                              const off = skipped.has(`${d}|${sl}`);
                              return (
                                <Pressy key={sl} disabled={paused} onPress={() => toggleMeal(s, d, sl, off)}
                                  style={{ width: 54, paddingVertical: 5, borderRadius: 10, alignItems: 'center', backgroundColor: paused ? theme.line : off ? theme.danger + '1A' : theme.success + '1A' }}>
                                  <T v="tiny" color={paused ? theme.muted : off ? theme.danger : theme.success} bold>{SLOT_ICON[sl]} {paused ? 'pause' : off ? 'skip' : 'on'}</T>
                                </Pressy>
                              );
                            })}
                          </View>
                        );
                      })}
                    </ScrollView>
                    <T v="tiny" muted style={{ marginTop: 6 }}>{s.break_days_left} break days left · skipped & paused meals are added to the end</T>

                    {open?.id === s.id && open?.panel === 'pause' && (
                      <Animated.View style={{ marginTop: 10 }}>
                        <T v="small" bold style={{ marginBottom: 6 }}>Pause from {nice(s.next_change_date)} for…</T>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                          {[1, 2, 3, 5, 7, 10, 15].filter((n) => n <= s.break_days_left).map((n) => (
                            <Pressy key={n} onPress={() => call(s, 'pause', { days: n }, `Paused for ${n} day${n > 1 ? 's' : ''} — see you soon!`)}
                              style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, borderWidth: 1.5, borderColor: theme.primary }}>
                              <T v="small" bold color={theme.primary}>{n} day{n > 1 ? 's' : ''}</T>
                            </Pressy>
                          ))}
                        </View>
                      </Animated.View>
                    )}
                    {open?.id === s.id && open?.panel === 'address' && (
                      <Animated.View style={{ marginTop: 10, gap: 6 }}>
                        {addresses.map((a) => (
                          <Pressy key={a.id} onPress={() => changeAddress(s, a.id)} style={{ flexDirection: 'row', gap: 8, alignItems: 'center', padding: 10, borderRadius: 12, borderWidth: 1, borderColor: theme.line }}>
                            <Ionicons name="location-outline" size={18} color={theme.primary} />
                            <T v="small" style={{ flex: 1 }} numberOfLines={1}>{a.label} · {a.line1}, {a.city}</T>
                          </Pressy>
                        ))}
                        <Button small kind="ghost" title="Add a new address" onPress={() => router.push('/addresses')} />
                      </Animated.View>
                    )}

                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                      {pauseUntil
                        ? <Button small kind="soft" icon="play" title="Resume now" onPress={() => call(s, 'resume', undefined, 'Welcome back! Tiffins restart soon 🍱')} />
                        : s.break_days_left > 0 && <Button small kind="soft" icon="pause" title="Pause" onPress={() => setOpen(open?.id === s.id && open?.panel === 'pause' ? null : { id: s.id, panel: 'pause' })} />}
                      <Button small kind="soft" icon="location" title="Address" onPress={() => setOpen(open?.id === s.id && open?.panel === 'address' ? null : { id: s.id, panel: 'address' })} />
                      <Button small kind="ghost" title="Cancel pass" onPress={() => cancel(s)} />
                    </View>
                  </>
                )}

                {s.status === 'cancelled' && s.refund && (
                  <T v="small" color={s.refund.status === 'processed' ? theme.success : '#B7791F'} style={{ marginTop: 10 }}>
                    {s.refund.status === 'processed' ? `✓ ${rupees(s.refund.amount_paise)} refunded — reaches your account in 5–7 days` : `Refund of ${rupees(s.refund.amount_paise)} is being processed`}
                  </T>
                )}
                {s.status === 'payment_pending' && <T v="small" color="#B7791F" style={{ marginTop: 10 }}>Waiting for payment — the pass starts once it’s confirmed.</T>}
              </Card>
            </Animated.View>
          );
        }} />
    </Screen>
  );
}

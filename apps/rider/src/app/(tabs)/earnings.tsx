import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { rupees } from '../../components/OrderCard';
import { Card, Ionicons, Skeleton, T } from '../../components/ui';
import { api } from '../../lib/api';
import { useConfig } from '../../lib/config';

export default function Earnings() {
  const { theme } = useConfig();
  const insets = useSafeAreaInsets();
  const [e, setE] = useState<any>(null);
  useFocusEffect(useCallback(() => { api('/rider/earnings').then(setE).catch(() => {}); }, []));
  const max = Math.max(1, ...(e?.week_days || []).map((d: any) => d.deliveries));

  return (
    <ScrollView style={{ flex: 1, backgroundColor: theme.background }} contentContainerStyle={{ padding: 16, paddingTop: insets.top + 16, gap: 14, paddingBottom: 130 }}>
      <T v="hero">Earnings 💰</T>
      {!e ? <><Skeleton h={130} /><Skeleton h={180} /></> : <>
        <Animated.View style={{ flexDirection: 'row', gap: 12 }}>
          {[['Today', e.today], ['This week', e.week]].map(([l, v]: any) => (
            <Card key={l} style={{ flex: 1, gap: 2 }}><T v="small" muted>{l}</T><T v="h1" color={theme.primary}>{rupees(v.payoutPaise)}</T><T v="tiny" muted>{v.deliveries} deliveries</T></Card>
          ))}
        </Animated.View>

        <Animated.View>
          <Card>
            <T v="h3">Deliveries — last 7 days</T>
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, height: 120, marginTop: 10 }}>
              {e.week_days.map((d: any, i: number) => {
                const today = i === e.week_days.length - 1;
                return (
                  <View key={d.day} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
                    {d.deliveries > 0 && <T v="tiny" muted>{d.deliveries}</T>}
                    <Animated.View style={{ width: '70%', height: Math.max(4, (d.deliveries / max) * 90), borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: today ? theme.primary : theme.primary + '66' }} />
                    <T v="tiny" color={today ? theme.primary : theme.muted}>{new Date(d.day).toLocaleDateString('en-IN', { weekday: 'narrow' })}</T>
                  </View>
                );
              })}
            </View>
          </Card>
        </Animated.View>

        <Animated.View style={{ gap: 12 }}>
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Ionicons name="wallet" size={26} color={theme.success} />
            <View style={{ flex: 1 }}><T v="small" muted>My Soko owes you</T><T v="h2">{rupees(e.payoutDuePaise)}</T></View>
          </Card>
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Ionicons name="cash" size={26} color="#B7791F" />
            <View style={{ flex: 1 }}><T v="small" muted>Cash you collected (to hand in)</T><T v="h2">{rupees(e.cashInHandPaise)}</T></View>
          </Card>
          <T v="tiny" muted>Total so far: {e.total.deliveries} deliveries · {rupees(e.total.payoutPaise)} earned</T>
        </Animated.View>

        {e.settlements.length > 0 && (
          <Card style={{ gap: 2 }}>
            <T v="h3" style={{ marginBottom: 6 }}>Settlements</T>
            {e.settlements.map((s: any) => (
              <View key={s.id} style={{ flexDirection: 'row', paddingVertical: 8, borderTopWidth: 1, borderTopColor: theme.line, gap: 8 }}>
                <T>{s.kind === 'payout' ? '💸' : '💵'}</T>
                <View style={{ flex: 1 }}><T v="small" bold>{s.kind === 'payout' ? 'Paid to you' : 'Cash handed in'}</T>{s.note ? <T v="tiny" muted>{s.note}</T> : null}</View>
                <View style={{ alignItems: 'flex-end' }}><T bold>{rupees(s.amount_paise)}</T><T v="tiny" muted>{new Date(s.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</T></View>
              </View>
            ))}
          </Card>
        )}
      </>}
    </ScrollView>
  );
}

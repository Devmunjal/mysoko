import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Card, Ionicons, Pressy, T, type IconName } from '../../components/ui';
import { api, rupees } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useConfig } from '../../lib/config';

function WeekBars({ week, color, muted }: { week: { day: string; revenue_paise: number; orders: number }[]; color: string; muted: string }) {
  const max = Math.max(1, ...week.map((d) => d.revenue_paise));
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, height: 120, marginTop: 8 }}>
      {week.map((d, i) => {
        const h = Math.max(4, (d.revenue_paise / max) * 96);
        const isToday = i === week.length - 1;
        return (
          <View key={d.day} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
            {d.revenue_paise > 0 && <T v="tiny" muted>{Math.round(d.revenue_paise / 100)}</T>}
            <Animated.View style={{ width: '70%', height: h, borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: isToday ? color : color + '66' }} />
            <T v="tiny" color={isToday ? color : muted}>{new Date(d.day).toLocaleDateString('en-IN', { weekday: 'narrow' })}</T>
          </View>
        );
      })}
    </View>
  );
}

export default function Account() {
  const { me, logout } = useAuth();
  const { theme } = useConfig();
  const insets = useSafeAreaInsets();
  const [stats, setStats] = useState<any>(null);
  useFocusEffect(useCallback(() => { api('/partner/stats').then(setStats).catch(() => {}); }, []));
  const weekTotal = (stats?.week || []).reduce((a: number, d: any) => a + d.revenue_paise, 0);
  const rows: [IconName, string, string, () => void][] = [
    ['create-outline', 'Store profile', 'Name, photos, address, location', () => router.push('/profile')],
    ['wallet-outline', 'Plan & billing', me?.billing_plan === 'pro' ? `Pro · ${me?.billing_days_left >= 0 ? `${me?.commission_pct}% · ${me?.billing_days_left} days left` : 'fee due'}` : `Standard · ${me?.commission_pct}% per order`, () => router.push('/billing')],
    ['chatbubbles-outline', 'Help & support', 'Chat with the My Soko team', () => router.push('/support')],
  ];

  return (
    <ScrollView style={{ flex: 1, backgroundColor: theme.background }} contentContainerStyle={{ paddingBottom: 130 }}>
      <LinearGradient colors={[theme.primary, theme.secondary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ paddingTop: insets.top + 20, padding: 20, paddingBottom: 50, borderBottomLeftRadius: 32, borderBottomRightRadius: 32, flexDirection: 'row', gap: 14, alignItems: 'center' }}>
        <Animated.View style={{ width: 72, height: 72, borderRadius: 22, backgroundColor: '#fff', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
          {me?.logo_url ? <Image source={{ uri: me.logo_url }} style={{ width: 72, height: 72 }} /> : <T v="hero">🏪</T>}
        </Animated.View>
        <View style={{ flex: 1 }}>
          <T v="h1" color="#fff" numberOfLines={1}>{me?.business_name}</T>
          <T color="#fffd">★ {Number(me?.rating || 0).toFixed(1)} · {me?.city}</T>
          <T v="small" color="#fffc">+91 {me?.phone}</T>
        </View>
      </LinearGradient>
      <View style={{ paddingHorizontal: 16, marginTop: -30, gap: 14 }}>
        <Animated.View>
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
              <T v="h3" style={{ flex: 1 }}>Last 7 days</T>
              <T v="h2" color={theme.primary}>{rupees(weekTotal)}</T>
            </View>
            <T v="tiny" muted>Delivered sales per day (₹)</T>
            {stats && <WeekBars week={stats.week} color={theme.primary} muted={theme.muted} />}
            <View style={{ flexDirection: 'row', marginTop: 12, gap: 10 }}>
              {[['Orders today', stats?.todayOrders ?? '—'], ['Tiffin subscribers', stats?.activeSubscribers ?? '—']].map(([l, v]) => (
                <View key={l as string} style={{ flex: 1, backgroundColor: theme.soft, borderRadius: 14, padding: 10 }}><T v="tiny" muted>{l}</T><T v="h2">{v}</T></View>
              ))}
            </View>
          </Card>
        </Animated.View>
        <Card style={{ paddingVertical: 4 }}>
          {rows.map(([icon, title, sub, onPress], i) => (
            <Animated.View key={title}>
              <Pressy onPress={onPress} scaleTo={0.98} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, borderTopWidth: i ? 1 : 0, borderTopColor: theme.line }}>
                <View style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: theme.soft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={icon} size={20} color={theme.primary} /></View>
                <View style={{ flex: 1 }}><T v="h3">{title}</T><T v="small" muted>{sub}</T></View>
                <Ionicons name="chevron-forward" size={18} color={theme.muted} />
              </Pressy>
            </Animated.View>
          ))}
        </Card>
        <Button kind="ghost" icon="log-out-outline" title="Log out" onPress={() => Alert.alert('Log out?', '', [{ text: 'Cancel' }, { text: 'Log out', style: 'destructive', onPress: logout }])} />
      </View>
    </ScrollView>
  );
}

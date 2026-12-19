import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, FlatList, Linking, Switch, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Badge, Button, Card, Empty, Ionicons, Pressy, Skeleton, T, useToast } from '../../components/ui';
import { api, rupees, timeAgo } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useConfig } from '../../lib/config';

type Tab = 'new' | 'kitchen' | 'ready' | 'out';
const TABS: { key: Tab; label: string; statuses: string[] }[] = [
  { key: 'new', label: 'New', statuses: ['placed'] },
  { key: 'kitchen', label: 'Preparing', statuses: ['accepted', 'preparing'] },
  { key: 'ready', label: 'Ready', statuses: ['ready'] },
  { key: 'out', label: 'On the way', statuses: ['out_for_delivery'] },
];

function NewPulse({ color }: { color: string }) {
  const s = useSharedValue(1);
  useEffect(() => { s.value = withRepeat(withSequence(withTiming(1.3, { duration: 900, easing: Easing.inOut(Easing.ease) }), withTiming(1, { duration: 900, easing: Easing.inOut(Easing.ease) })), -1); }, []);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: s.value }], opacity: 2 - s.value }));
  return <Animated.View style={[{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }, a]} />;
}

export default function Orders() {
  const { me, reload } = useAuth();
  const { theme } = useConfig();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [orders, setOrders] = useState<any[] | null>(null);
  const [stats, setStats] = useState<any>(null);
  const [tab, setTab] = useState<Tab>('new');
  const [open, setOpen] = useState<boolean>(!!me?.is_open);
  const known = useRef<Set<number> | null>(null);

  const load = useCallback(async () => {
    try {
      const [o, s] = await Promise.all([api('/partner/orders?status=active'), api('/partner/stats')]);
      // Buzz + toast when a brand-new order lands.
      const placed = o.filter((x: any) => x.status === 'placed').map((x: any) => x.id as number);
      if (known.current) {
        const fresh = placed.filter((id: number) => !known.current!.has(id));
        if (fresh.length) { Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {}); toast(`🔔 ${fresh.length} new order${fresh.length > 1 ? 's' : ''}!`); setTab('new'); }
      }
      known.current = new Set(placed);
      setOrders(o); setStats(s);
    } catch (e: any) { setOrders((x) => x ?? []); }
  }, []);
  useFocusEffect(useCallback(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, [load]));

  const toggleOpen = async (v: boolean) => {
    setOpen(v);
    try { await api('/partner/open', { method: 'PATCH', body: { is_open: v } }); Haptics.selectionAsync().catch(() => {}); toast(v ? '🟢 Store is open — orders are coming!' : '🔴 Store closed for now'); reload(); }
    catch (e: any) { setOpen(!v); toast(e.message, 'err'); }
  };
  const move = async (o: any, status: string, note = '') => {
    setOrders((xs) => xs && xs.map((x) => (x.id === o.id ? { ...x, status } : x)));
    try { await api(`/partner/orders/${o.id}/status`, { body: { status, note } }); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}); }
    catch (e: any) { toast(e.message, 'err'); }
    load();
  };
  const reject = (o: any) => Alert.alert('Reject order?', `${o.code} will be cancelled and the customer informed.`, [
    { text: 'Keep' },
    ...['Item out of stock', 'Kitchen too busy', 'Closing soon'].map((r) => ({ text: r, style: 'destructive' as const, onPress: () => move(o, 'rejected', r) })),
  ]);

  const list = (orders || []).filter((o) => TABS.find((t) => t.key === tab)!.statuses.includes(o.status));
  const count = (t: Tab) => (orders || []).filter((o) => TABS.find((x) => x.key === t)!.statuses.includes(o.status)).length;

  const actions = (o: any) => {
    if (o.status === 'placed') return <View style={{ flexDirection: 'row', gap: 10 }}><Button title="Accept" icon="checkmark" onPress={() => move(o, 'accepted')} style={{ flex: 1 }} /><Button title="Reject" kind="outline" onPress={() => reject(o)} /></View>;
    if (o.status === 'accepted') return <Button title="Start preparing" icon="flame" kind="soft" onPress={() => move(o, 'preparing')} />;
    if (o.status === 'preparing') return <Button title="Food is ready" icon="bag-check" onPress={() => move(o, 'ready')} />;
    if (o.status === 'ready' && !o.rider_id) return <Button title="Deliver with my own staff" icon="bicycle" kind="outline" onPress={() => move(o, 'out_for_delivery', 'Own delivery')} />;
    if (o.status === 'out_for_delivery' && !o.rider_id) return <Button title="Mark delivered" icon="checkmark-done" kind="soft" onPress={() => move(o, 'delivered')} />;
    return null;
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <LinearGradient colors={open ? [theme.primary, theme.secondary] : ['#6B6B6B', '#3D3D3D']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={{ paddingTop: insets.top + 12, paddingHorizontal: 18, paddingBottom: 18, borderBottomLeftRadius: 28, borderBottomRightRadius: 28, gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <T v="small" color="#fffc">{open ? 'Accepting orders' : 'Store closed'}</T>
            <T v="h1" color="#fff" numberOfLines={1}>{me?.business_name}</T>
          </View>
          <Switch value={open} onValueChange={toggleOpen} trackColor={{ true: '#fff8', false: '#fff4' }} thumbColor="#fff" />
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {stats ? [['Today', String(stats.todayOrders)], ['Sales', rupees(stats.todayRevenuePaise)], ['Active', String(stats.activeOrders)]].map(([l, v]) => (
            <View key={l} style={{ flex: 1, backgroundColor: '#ffffff26', borderRadius: 16, padding: 10 }}><T v="tiny" color="#fffc">{l}</T><T v="h2" color="#fff">{v}</T></View>
          )) : <Skeleton h={54} style={{ flex: 1 }} />}
        </View>
      </LinearGradient>

      <View style={{ flexDirection: 'row', padding: 12, gap: 8 }}>
        {TABS.map((t) => {
          const on = tab === t.key; const n = count(t.key);
          return (
            <Pressy key={t.key} onPress={() => setTab(t.key)} style={{ flex: 1, paddingVertical: 10, borderRadius: 14, alignItems: 'center', backgroundColor: on ? theme.text : theme.surface }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                {t.key === 'new' && n > 0 && <NewPulse color={theme.danger} />}
                <T v="small" bold color={on ? theme.background : theme.text}>{t.label}</T>
              </View>
              <T v="tiny" color={on ? theme.background : theme.muted}>{n}</T>
            </Pressy>
          );
        })}
      </View>

      <FlatList data={list} keyExtractor={(o) => String(o.id)} contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 120, gap: 12 }}
        ListEmptyComponent={orders === null ? <View style={{ gap: 12 }}><Skeleton h={160} /><Skeleton h={160} /></View>
          : <Empty emoji={tab === 'new' ? (open ? '👀' : '😴') : '✨'} title={tab === 'new' ? (open ? 'Waiting for orders…' : 'Your store is closed') : 'Nothing here'} sub={tab === 'new' && !open ? 'Switch on to start receiving orders' : undefined} />}
        renderItem={({ item: o, index }) => (
          <Animated.View>
            <Card style={{ gap: 10, borderLeftWidth: 4, borderLeftColor: o.status === 'placed' ? theme.danger : theme.primary }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <T v="h3" style={{ flex: 1 }}>#{o.code}</T>
                <Badge label={o.payment_method === 'cod' ? 'Cash' : 'Paid'} color={o.payment_method === 'cod' ? '#B7791F' : theme.success} bg={(o.payment_method === 'cod' ? '#B7791F' : theme.success) + '1A'} />
                <T v="tiny" muted>{timeAgo(o.created_at)}</T>
              </View>
              <View style={{ gap: 2 }}>{o.items.map((it: any, i: number) => <T key={i}><T bold>{it.qty} ×</T> {it.name}</T>)}</View>
              {o.notes ? <View style={{ backgroundColor: '#FFF3C4', borderRadius: 10, padding: 8 }}><T v="small">📝 {o.notes}</T></View> : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name="location-outline" size={14} color={theme.muted} />
                <T v="small" muted style={{ flex: 1 }} numberOfLines={1}>{[o.address?.line2, o.address?.city].filter(Boolean).join(', ')}</T>
                <T v="h3">{rupees(o.total_paise)}</T>
              </View>
              {o.rider_id ? (
                <Pressy onPress={() => o.rider_phone && Linking.openURL(`tel:${o.rider_phone}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: theme.soft, borderRadius: 12, padding: 10 }}>
                  <T>🛵</T><T v="small" bold style={{ flex: 1 }}>{o.rider_name} {o.status === 'ready' ? 'is coming to pick up' : o.status === 'out_for_delivery' ? 'is delivering' : 'will pick up'}</T>
                  <Ionicons name="call" size={16} color={theme.primary} />
                </Pressy>
              ) : ['accepted', 'preparing', 'ready'].includes(o.status) ? <T v="tiny" muted>⏳ Finding a My Soko rider…</T> : null}
              {actions(o)}
            </Card>
          </Animated.View>
        )} />
    </View>
  );
}

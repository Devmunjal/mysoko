import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { OrderCard, rupees } from '../../components/OrderCard';
import { Button, Empty, Pressy, Skeleton, T, useToast } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useConfig } from '../../lib/config';
import { isTracking, startTracking, stopTracking } from '../../lib/tracking';

function OnlineSwitch({ on, busy, onToggle }: { on: boolean; busy: boolean; onToggle: () => void }) {
  const x = useSharedValue(on ? 1 : 0);
  const ring = useSharedValue(1);
  useEffect(() => { x.value = withTiming(on ? 1 : 0, { duration: 200, easing: Easing.out(Easing.quad) }); }, [on]);
  useEffect(() => { ring.value = on ? withRepeat(withTiming(1.5, { duration: 1600, easing: Easing.out(Easing.quad) }), -1, false) : 1; }, [on]);
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: x.value * 132 }] }));
  const pulse = useAnimatedStyle(() => ({ transform: [{ scale: ring.value }], opacity: on ? 1.6 - ring.value : 0 }));
  return (
    <Pressy onPress={onToggle} disabled={busy} scaleTo={0.97} style={{ width: 200, height: 64, borderRadius: 32, backgroundColor: on ? '#ffffff33' : '#00000026', padding: 6, justifyContent: 'center' }}>
      <T bold color="#fff" style={{ position: 'absolute', left: on ? 22 : 84, fontSize: 16 }}>{busy ? '…' : on ? 'ONLINE' : 'GO ONLINE'}</T>
      <Animated.View style={[{ width: 52, height: 52, borderRadius: 26, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }, knob]}>
        <Animated.View style={[{ position: 'absolute', width: 52, height: 52, borderRadius: 26, borderWidth: 2, borderColor: '#fff' }, pulse]} />
        <T v="h2">{on ? '🛵' : '😴'}</T>
      </Animated.View>
    </Pressy>
  );
}

export default function Home() {
  const { me, reload } = useAuth();
  const { config, theme } = useConfig();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [online, setOnline] = useState<boolean>(!!me?.is_online);
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState<any[] | null>(null);
  const [avail, setAvail] = useState<any[]>([]);
  const [myBatches, setMyBatches] = useState<any[]>([]);
  const [batches, setBatches] = useState<any[]>([]);
  const [earn, setEarn] = useState<any>(null);
  const [accepting, setAccepting] = useState<number | null>(null);
  const seen = useRef<Set<number> | null>(null);
  const interval = (config as any).rider?.locationIntervalSec ?? 10;

  const load = useCallback(async () => {
    try {
      const [m, e, mb] = await Promise.all([api('/rider/orders'), api('/rider/earnings'), api('/rider/tiffin/batches')]);
      setMine(m); setEarn(e); setMyBatches(mb);
      if (online) {
        const [a, b] = await Promise.all([api('/rider/orders/available'), api('/rider/tiffin/available')]);
        setBatches(b);
        if (seen.current && a.some((o: any) => !seen.current!.has(o.id))) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        seen.current = new Set(a.map((o: any) => o.id));
        setAvail(a);
      } else { setAvail([]); setBatches([]); }
    } catch { setMine((x) => x ?? []); }
  }, [online]);
  useFocusEffect(useCallback(() => { load(); const t = setInterval(load, 8000); return () => clearInterval(t); }, [load]));

  // If the app restarted while the rider was online, resume location sharing.
  useEffect(() => { if (me?.is_online) isTracking().then((t) => { if (!t) startTracking(interval).catch(() => {}); }); }, []);

  const toggle = async () => {
    setBusy(true);
    try {
      if (!online) {
        const mode = await startTracking(interval);
        await api('/rider/online', { body: { online: true } });
        setOnline(true);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        toast(mode === 'background' ? 'You are online — orders near you will show here' : 'Online. Allow “Allow all the time” location so tracking works with the screen off');
      } else {
        if (mine?.some((o) => o.status === 'out_for_delivery')) { toast('Finish your deliveries before going offline', 'err'); return; }
        await api('/rider/online', { body: { online: false } });
        await stopTracking();
        setOnline(false);
        toast('You are offline. Take rest! 🙏');
      }
      reload();
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); load(); }
  };
  const acceptBatch = async (b: any) => {
    setAccepting(-b.id);
    try { await api(`/rider/tiffin/batches/${b.id}/accept`, { method: 'POST' }); Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}); router.push(`/batch/${b.id}`); }
    catch (e: any) { toast(e.message, 'err'); } finally { setAccepting(null); load(); }
  };
  const accept = async (o: any) => {
    setAccepting(o.id);
    try { await api(`/rider/orders/${o.id}/accept`, { method: 'POST' }); Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}); router.push(`/order/${o.id}`); }
    catch (e: any) { toast(e.message, 'err'); } finally { setAccepting(null); load(); }
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: theme.background }} contentContainerStyle={{ paddingBottom: 130 }} refreshControl={<RefreshControl refreshing={false} onRefresh={load} />}>
      <LinearGradient colors={online ? [theme.primary, theme.secondary] : ['#5F6B7A', '#2F3742']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={{ paddingTop: insets.top + 16, padding: 20, paddingBottom: 24, borderBottomLeftRadius: 32, borderBottomRightRadius: 32, gap: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1 }}><T v="small" color="#fffc">Namaste,</T><T v="h1" color="#fff">{me?.name?.split(' ')[0]} 👋</T></View>
          <OnlineSwitch on={online} busy={busy} onToggle={toggle} />
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {earn ? [['Today', rupees(earn.today.payoutPaise)], ['Drops', String(earn.today.deliveries + (earn.today.tiffinDrops ?? 0))], ['Cash with you', rupees(earn.cashInHandPaise)]].map(([l, v]) => (
            <View key={l} style={{ flex: 1, backgroundColor: '#ffffff26', borderRadius: 16, padding: 10 }}><T v="tiny" color="#fffc">{l}</T><T v="h2" color="#fff">{v}</T></View>
          )) : <Skeleton h={54} style={{ flex: 1 }} />}
        </View>
      </LinearGradient>

      <View style={{ padding: 16, gap: 12 }}>
        {mine === null ? <Skeleton h={170} /> : mine.length > 0 && (
          <>
            <T v="h2">Your deliveries · {mine.length}</T>
            {mine.map((o, i) => (
              <Animated.View key={o.id}>
                <OrderCard o={o} onPress={() => router.push(`/order/${o.id}`)} footer={<Button small title={o.status === 'ready' ? 'Go to pickup' : o.status === 'out_for_delivery' ? 'Go to customer' : 'Open'} icon="navigate" onPress={() => router.push(`/order/${o.id}`)} />} />
              </Animated.View>
            ))}
          </>
        )}

        {myBatches.map((b, i) => (
          <Animated.View key={'b' + b.id}>
            <BatchCard b={b} footer={<Button small icon="navigate" title={b.status === 'assigned' ? 'Go to kitchen' : `Continue · ${b.pending} left`} onPress={() => router.push(`/batch/${b.id}`)} />} />
          </Animated.View>
        ))}

        {online && batches.length > 0 && (
          <>
            <T v="h2" style={{ marginTop: 8 }}>🍱 Tiffin batches · {batches.length}</T>
            {batches.map((b, i) => (
              <Animated.View key={'ab' + b.id}>
                <BatchCard b={b} footer={<Button title={`Accept batch · earn ${rupees(b.payout_paise)}`} icon="checkmark-circle" loading={accepting === -b.id} onPress={() => acceptBatch(b)} />} />
              </Animated.View>
            ))}
          </>
        )}

        <T v="h2" style={{ marginTop: 8 }}>{online ? `New orders near you · ${avail.length}` : 'New orders'}</T>
        {!online ? <Empty emoji="😴" title="You are offline" sub="Go online to see orders in your city" />
          : !avail.length ? <Empty emoji="📡" title="Looking for orders…" sub="We’ll buzz you when a kitchen accepts one" />
          : avail.map((o, i) => (
            <Animated.View key={o.id}>
              <OrderCard o={o} available footer={<Button title={`Accept · earn ${rupees(o.payout_paise)}`} icon="checkmark-circle" loading={accepting === o.id} onPress={() => accept(o)} />} />
            </Animated.View>
          ))}
      </View>
    </ScrollView>
  );
}

function BatchCard({ b, footer }: { b: any; footer?: React.ReactNode }) {
  const { theme } = useConfig();
  return (
    <View style={{ backgroundColor: theme.surface, borderRadius: theme.radius, padding: 14, gap: 6, borderLeftWidth: 4, borderLeftColor: '#FFB703' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <T v="h3" style={{ flex: 1 }}>🍱 {b.pickup?.name} · {b.slot}</T>
        <T v="small" bold color={theme.primary}>{b.drops} drops</T>
      </View>
      <T v="small" muted numberOfLines={1}>📍 {b.pickup?.address}</T>
      {b.areas?.length > 0 && <T v="small" muted numberOfLines={2}>Areas: {b.areas.filter(Boolean).join(', ') || '—'}</T>}
      {footer}
    </View>
  );
}

import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Badge, Button, Card, Empty, Header, Screen, Skeleton, T } from '../../components/ui';
import { api, rupees, timeAgo } from '../../lib/api';
import { useConfig } from '../../lib/config';

const LABEL: Record<string, string> = { payment_pending: 'Awaiting payment', placed: 'Placed', accepted: 'Accepted', preparing: 'Preparing', ready: 'Ready', out_for_delivery: 'On the way', delivered: 'Delivered', cancelled: 'Cancelled', rejected: 'Rejected' };

export default function Orders() {
  const { theme } = useConfig();
  const [rows, setRows] = useState<any[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(() => api('/user/orders').then(setRows).catch(() => setRows([])), []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const color = (s: string) => (s === 'delivered' ? theme.success : s === 'cancelled' || s === 'rejected' ? theme.danger : theme.primary);
  return (
    <Screen>
      <Header title="Your orders" back={false} />
      {rows === null ? <View style={{ padding: 16, gap: 12 }}>{[0, 1, 2].map((i) => <Skeleton key={i} h={110} />)}</View> : (
        <FlatList data={rows} keyExtractor={(o) => String(o.id)} contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 120 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
          ListEmptyComponent={<Empty emoji="🧾" title="No orders yet" sub="Your delicious history will show up here" action={<Button title="Order now" onPress={() => router.navigate('/')} />} />}
          renderItem={({ item: o, index }) => {
            const live = !['delivered', 'cancelled', 'rejected'].includes(o.status);
            return (
              <Animated.View>
                <Card onPress={() => router.push(`/order/${o.id}`)} style={live ? { borderWidth: 1.5, borderColor: theme.primary } : undefined}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <T v="h3" style={{ flex: 1 }} numberOfLines={1}>{o.partner_name}</T>
                    <Badge label={(live ? '● ' : '') + LABEL[o.status]} color={color(o.status)} bg={color(o.status) + '18'} />
                  </View>
                  <T v="small" muted numberOfLines={2} style={{ marginTop: 6 }}>{o.summary}</T>
                  <View style={{ flexDirection: 'row', marginTop: 10 }}>
                    <T v="small" muted style={{ flex: 1 }}>{o.code} · {timeAgo(o.created_at)}</T><T bold>{rupees(o.total_paise)}</T>
                  </View>
                  {live && <T v="small" color={theme.primary} bold style={{ marginTop: 8 }}>Track order ›</T>}
                </Card>
              </Animated.View>
            );
          }} />
      )}
    </Screen>
  );
}

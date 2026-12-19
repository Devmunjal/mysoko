import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { OrderCard } from '../../components/OrderCard';
import { Empty, Skeleton, T } from '../../components/ui';
import { api } from '../../lib/api';
import { useConfig } from '../../lib/config';

export default function History() {
  const { theme } = useConfig();
  const insets = useSafeAreaInsets();
  const [rows, setRows] = useState<any[] | null>(null);
  useFocusEffect(useCallback(() => { api('/rider/orders?status=done').then(setRows).catch(() => setRows([])); }, []));
  return (
    <View style={{ flex: 1, backgroundColor: theme.background, paddingTop: insets.top }}>
      <T v="hero" style={{ padding: 16 }}>History</T>
      <FlatList data={rows || []} keyExtractor={(o) => String(o.id)} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 130, gap: 12 }}
        ListHeaderComponent={rows === null ? <View style={{ gap: 12 }}><Skeleton h={150} /><Skeleton h={150} /></View> : undefined}
        ListEmptyComponent={rows ? <Empty emoji="🛵" title="No deliveries yet" sub="Your completed orders will show here" /> : undefined}
        renderItem={({ item, index }) => (
          <Animated.View>
            <OrderCard o={item} onPress={() => router.push(`/order/${item.id}`)} />
          </Animated.View>
        )} />
    </View>
  );
}

import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { FlatList, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Empty, Header, Pressy, Screen, Skeleton, T, useToast } from '../components/ui';
import { api, rupees } from '../lib/api';
import { useConfig } from '../lib/config';

const COLORS = ['#FF6B35', '#2EC4B6', '#8338EC', '#E63946', '#FFB703', '#2E7D5B'];

export function offerHeadline(o: any) {
  if (o.discount_type === 'percent') return `${o.value}% OFF` + (o.max_discount_paise ? ` up to ${rupees(o.max_discount_paise)}` : '');
  return `${rupees(o.value)} OFF`;
}

export default function Offers() {
  const { theme } = useConfig();
  const toast = useToast();
  const [list, setList] = useState<any[] | null>(null);
  useEffect(() => { api('/user/offers').then(setList).catch(() => api('/offers').then(setList).catch(() => setList([]))); }, []);
  const copy = async (code: string) => { await Clipboard.setStringAsync(code).catch(() => {}); toast(`Code ${code} copied — apply it in cart`); };

  return (
    <Screen>
      <Header title="Offers for you" subtitle="Tap a coupon to copy the code" />
      <FlatList data={list || []} keyExtractor={(o) => o.code} contentContainerStyle={{ padding: 16, gap: 14 }}
        ListHeaderComponent={list === null ? <View style={{ gap: 14 }}><Skeleton h={110} /><Skeleton h={110} /></View> : undefined}
        ListEmptyComponent={list ? <Empty emoji="🎟️" title="No offers right now" sub="Check back soon" /> : undefined}
        renderItem={({ item: o, index }) => {
          const c = COLORS[index % COLORS.length];
          return (
            <Animated.View>
              <Pressy onPress={() => copy(o.code)} style={{ flexDirection: 'row', backgroundColor: theme.surface, borderRadius: theme.radius, overflow: 'hidden' }}>
                <View style={{ width: 86, backgroundColor: c, alignItems: 'center', justifyContent: 'center', padding: 8 }}>
                  <T v="h2" color="#fff" center>{o.discount_type === 'percent' ? `${o.value}%` : rupees(o.value)}</T>
                  <T v="tiny" color="#fff">OFF</T>
                </View>
                {/* ticket notches */}
                <View style={{ position: 'absolute', left: 78, top: -8, width: 16, height: 16, borderRadius: 8, backgroundColor: theme.background }} />
                <View style={{ position: 'absolute', left: 78, bottom: -8, width: 16, height: 16, borderRadius: 8, backgroundColor: theme.background }} />
                <View style={{ flex: 1, padding: 14, gap: 4 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <T v="h3" style={{ flexShrink: 1 }}>{o.title || offerHeadline(o)}</T>
                    {o.personal && <View style={{ backgroundColor: c + '22', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 }}><T v="tiny" bold color={c}>Just for you</T></View>}
                  </View>
                  <T v="small" muted>{o.description || offerHeadline(o)}</T>
                  <T v="tiny" muted>
                    {o.min_order_paise ? `Min order ${rupees(o.min_order_paise)} · ` : ''}{o.first_order_only ? 'First order only · ' : ''}Valid till {new Date(o.valid_to).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                  </T>
                  <View style={{ alignSelf: 'flex-start', marginTop: 6, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 }}>
                    <T v="small" bold color={c}>{o.code}</T>
                  </View>
                </View>
              </Pressy>
            </Animated.View>
          );
        }} />
    </Screen>
  );
}

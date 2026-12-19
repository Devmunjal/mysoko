import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { SectionList, Switch, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Empty, FoodImage, Input, Ionicons, Pressy, Skeleton, T, VegDot, useToast } from '../../components/ui';
import { api, rupees } from '../../lib/api';
import { useConfig } from '../../lib/config';

export default function Menu() {
  const { theme } = useConfig();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<any[] | null>(null);
  const [q, setQ] = useState('');
  const load = useCallback(() => api('/partner/menu').then(setItems).catch((e) => toast(e.message, 'err')), []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const toggle = async (it: any, v: boolean) => {
    setItems((xs) => xs && xs.map((x) => (x.id === it.id ? { ...x, available: v } : x)));
    try { await api(`/partner/menu/${it.id}`, { method: 'PATCH', body: { available: v } }); toast(v ? `${it.name} is back` : `${it.name} marked sold out`); }
    catch (e: any) { toast(e.message, 'err'); load(); }
  };

  const sections = useMemo(() => {
    const g: Record<string, any[]> = {};
    (items || []).filter((i) => !q || i.name.toLowerCase().includes(q.toLowerCase())).forEach((i) => (g[i.category_name || (i.kind === 'food' ? 'Dishes' : 'Products')] ||= []).push(i));
    return Object.entries(g).map(([title, data]) => ({ title, data }));
  }, [items, q]);
  const soldOut = (items || []).filter((i) => !i.available).length;

  return (
    <View style={{ flex: 1, backgroundColor: theme.background, paddingTop: insets.top }}>
      <View style={{ padding: 16, gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
          <T v="hero" style={{ flex: 1 }}>Menu</T>
          {items && <T v="small" muted>{items.length} items{soldOut ? ` · ${soldOut} sold out` : ''}</T>}
        </View>
        <Input value={q} onChangeText={setQ} placeholder="Search your menu" icon="search" />
      </View>
      {items === null ? <View style={{ padding: 16, gap: 12 }}><Skeleton h={80} /><Skeleton h={80} /><Skeleton h={80} /></View> : (
        <SectionList sections={sections} keyExtractor={(i) => String(i.id)} stickySectionHeadersEnabled={false} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 140 }}
          ListEmptyComponent={<Empty emoji="🍽️" title="Your menu is empty" sub="Add your first dish with the + button" />}
          renderSectionHeader={({ section }) => <T v="h3" style={{ marginTop: 16, marginBottom: 8 }}>{section.title} <T muted v="small">({section.data.length})</T></T>}
          renderItem={({ item: it, index }) => (
            <Animated.View>
              <Pressy onPress={() => router.push(`/menu-item/${it.id}`)} scaleTo={0.98} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: theme.surface, borderRadius: 18, padding: 10, marginBottom: 10, opacity: it.available ? 1 : 0.55 }}>
                <FoodImage uri={it.image_url} seed={it.id} size={60} />
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>{it.kind === 'food' && <VegDot veg={it.is_veg} />}<T bold numberOfLines={1} style={{ flex: 1 }}>{it.name}</T></View>
                  <T v="small" muted>{rupees(it.price_paise)}{it.unit ? ` / ${it.unit}` : ''}{it.bestseller ? ' · ⭐ Bestseller' : ''}</T>
                  {!it.available && <T v="tiny" color={theme.danger} bold>SOLD OUT</T>}
                </View>
                <Switch value={it.available} onValueChange={(v) => toggle(it, v)} trackColor={{ true: theme.success, false: theme.line }} thumbColor="#fff" />
              </Pressy>
            </Animated.View>
          )} />
      )}
      <Animated.View style={{ position: 'absolute', right: 20, bottom: insets.bottom + 96 }}>
        <Pressy onPress={() => router.push('/menu-item/new')} style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: theme.primary, alignItems: 'center', justifyContent: 'center', shadowColor: theme.primary, shadowOpacity: 0.4, shadowRadius: 12, elevation: 8 }}>
          <Ionicons name="add" size={30} color="#fff" />
        </Pressy>
      </Animated.View>
    </View>
  );
}

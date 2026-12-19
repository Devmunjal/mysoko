import { LinearGradient } from 'expo-linear-gradient';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, ScrollView, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Badge, Card, Chip, Empty, FoodImage, Pressy, Skeleton, T, VegDot } from '../../components/ui';
import { passPrice, perMealPrice, planOffer, savePctVsShortest } from '../../lib/tiffin';
import { api, rupees } from '../../lib/api';
import { useConfig } from '../../lib/config';

export const MEAL_TEXT: Record<string, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', lunch_dinner: 'Lunch + Dinner' };
export const MEAL: Record<string, string> = { breakfast: '🌅 Breakfast', lunch: '☀️ Lunch', dinner: '🌙 Dinner', lunch_dinner: '☀️🌙 Lunch + Dinner' };

export default function Tiffin() {
  const { config, theme } = useConfig();
  const insets = useSafeAreaInsets();
  const [plans, setPlans] = useState<any[] | null>(null);
  const [subs, setSubs] = useState<any[]>([]);
  const [meal, setMeal] = useState('');
  useFocusEffect(useCallback(() => {
    api('/tiffin-plans').then(setPlans).catch(() => setPlans([]));
    api('/user/subscriptions').then((r) => setSubs(Array.isArray(r) ? r : r?.items ?? [])).catch(() => {});
  }, []));
  const list = useMemo(() => (plans || []).filter((p) => !meal || p.meal_type === meal), [plans, meal]);
  const active = subs.filter((s) => s.status === 'active');

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <FlatList data={list} keyExtractor={(p) => String(p.id)} contentContainerStyle={{ paddingBottom: 130 }}
        ListHeaderComponent={
          <>
            <LinearGradient colors={[theme.primary, theme.accent]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ paddingTop: insets.top + 16, padding: 20, borderBottomLeftRadius: 32, borderBottomRightRadius: 32 }}>
              <T v="hero" color="#fff">Daily tiffin</T>
              <T color="#fffe" style={{ marginTop: 4 }}>Ghar jaisa khana, roz time pe. Students & office-goers ke liye monthly plans.</T>
              {active.length > 0 && (
                <Pressy onPress={() => router.push('/subscriptions')} style={{ marginTop: 16, backgroundColor: '#fff', borderRadius: theme.radius, padding: 14 }}>
                  <T v="h3">Your active plan{active.length > 1 ? 's' : ''}</T>
                  {active.map((s) => (
                    <View key={s.id} style={{ marginTop: 8 }}>
                      <View style={{ flexDirection: 'row' }}><T v="small" bold style={{ flex: 1 }}>{s.plan_name}</T><T v="small" muted>{s.meals_delivered}/{s.meals_total} meals</T></View>
                      <View style={{ height: 6, borderRadius: 3, backgroundColor: '#eee', marginTop: 6, overflow: 'hidden' }}>
                        <Animated.View style={{ width: `${(s.meals_delivered / s.meals_total) * 100}%`, height: 6, backgroundColor: theme.success }} />
                      </View>
                    </View>
                  ))}
                  <T v="small" color={theme.primary} bold style={{ marginTop: 10 }}>Manage ›</T>
                </Pressy>
              )}
            </LinearGradient>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, padding: 16 }}>
              {[['', 'All'], ['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['dinner', 'Dinner'], ['lunch_dinner', 'Lunch + Dinner']].map(([k, l]) => <Chip key={k} label={l} active={meal === k} onPress={() => setMeal(k)} />)}
            </ScrollView>
            {plans === null && <View style={{ paddingHorizontal: 16, gap: 12 }}><Skeleton h={160} /><Skeleton h={160} /></View>}
          </>
        }
        ListEmptyComponent={plans ? <Empty emoji="🍱" title="No plans here yet" sub="Kitchens near you will add plans soon" /> : undefined}
        renderItem={({ item: p, index }) => {
          const perMeal = perMealPrice(p, config);
          const offer = planOffer(p, config).pct;
          const save = savePctVsShortest(p, plans || [], config);
          const tag = save > 0 ? `Save ${save}%` : offer > 0 ? `${offer}% off` : '';
          return (
            <View style={{ paddingHorizontal: 16, marginBottom: 12 }}>
              <Card onPress={() => router.push(`/plan/${p.id}`)} style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
                <FoodImage uri={p.image_url} seed={p.id + 7} size={84} emoji="🍱" />
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <VegDot veg={p.is_veg} />
                    <T v="h3" numberOfLines={1} style={{ flex: 1 }}>{p.name}</T>
                  </View>
                  <T v="small" muted numberOfLines={1}>{p.partner_name} · ★ {Number(p.rating).toFixed(1)}</T>
                  <T v="small" muted numberOfLines={1}>{MEAL_TEXT[p.meal_type] ?? p.meal_type} · {p.duration_days} days</T>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 8 }}>
                    <View style={{ flexShrink: 1 }}>
                      <T v="h3" color={theme.primary}>{rupees(perMeal)}<T v="small" muted> / meal</T></T>
                      <T v="tiny" muted numberOfLines={1}>{rupees(passPrice(p, config))} total · free delivery</T>
                    </View>
                    {tag ? <View style={{ backgroundColor: theme.success + '1A', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}><T v="tiny" bold color={theme.success}>{tag}</T></View> : null}
                  </View>
                </View>
              </Card>
            </View>
          );
        }} />
    </View>
  );
}

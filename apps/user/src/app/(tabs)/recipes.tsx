import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, ScrollView, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Chip, Empty, FoodImage, Input, Pressy, Skeleton, T, VegDot } from '../../components/ui';
import { api } from '../../lib/api';
import { useConfig } from '../../lib/config';

export const DIFF: Record<string, string> = { easy: '😊 Easy', medium: '👩‍🍳 Medium', hard: '🔥 Hard' };

export default function Recipes() {
  const { theme } = useConfig();
  const insets = useSafeAreaInsets();
  const [list, setList] = useState<any[] | null>(null);
  const [q, setQ] = useState('');
  const [tag, setTag] = useState('');
  useEffect(() => { api('/recipes').then(setList).catch(() => setList([])); }, []);

  const tags = useMemo(() => {
    const c: Record<string, number> = {};
    (list || []).forEach((r) => String(r.tags || '').split(',').map((t) => t.trim()).filter(Boolean).forEach((t) => (c[t] = (c[t] || 0) + 1)));
    return Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([t]) => t);
  }, [list]);
  const shown = (list || []).filter((r) => (!tag || String(r.tags).split(',').map((t) => t.trim()).includes(tag)) && (!q || (r.title + ' ' + r.description).toLowerCase().includes(q.toLowerCase())));

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <FlatList data={shown} keyExtractor={(r) => String(r.id)} numColumns={2} columnWrapperStyle={{ gap: 12, paddingHorizontal: 16 }} contentContainerStyle={{ gap: 12, paddingBottom: 130 }}
        ListHeaderComponent={
          <>
            <LinearGradient colors={[theme.accent, theme.primary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ paddingTop: insets.top + 16, padding: 20, borderBottomLeftRadius: 32, borderBottomRightRadius: 32, gap: 12 }}>
              <T v="hero" color="#fff">Ghar pe banao 👩‍🍳</T>
              <T color="#fffe">Recipe chuno, saara saaman ek tap mein mangao.</T>
              <Input value={q} onChangeText={setQ} placeholder="Search dal, paneer, halwa…" icon="search" />
            </LinearGradient>
            {tags.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, padding: 16, paddingBottom: 4 }}>
                <Chip label="All" active={!tag} onPress={() => setTag('')} />
                {tags.map((t) => <Chip key={t} label={'#' + t} active={tag === t} onPress={() => setTag(t)} />)}
              </ScrollView>
            )}
            {list === null && <View style={{ flexDirection: 'row', gap: 12, padding: 16 }}><Skeleton h={200} style={{ flex: 1 }} /><Skeleton h={200} style={{ flex: 1 }} /></View>}
          </>
        }
        ListEmptyComponent={list ? <Empty emoji="🥘" title="No recipes found" sub="Try another search" /> : undefined}
        renderItem={({ item: r, index }) => (
          <Animated.View style={{ flex: 1, maxWidth: '50%' }}>
            <Pressy onPress={() => router.push(`/recipe/${r.id}`)} style={{ backgroundColor: theme.surface, borderRadius: theme.radius, overflow: 'hidden' }}>
              <FoodImage uri={r.cover_url} seed={r.id + 3} w="100%" h={120} r={0} emoji="🥘" />
              <View style={{ padding: 12, gap: 4 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><VegDot veg={r.is_veg} /><T v="tiny" muted>{DIFF[r.difficulty]}</T></View>
                <T v="h3" numberOfLines={1}>{r.title}</T>
                <T v="small" muted numberOfLines={2}>{r.description}</T>
                <T v="tiny" color={theme.primary} style={{ marginTop: 4 }}>⏱ {r.prep_min + r.cook_min} min · 🍽 {r.servings}</T>
              </View>
            </Pressy>
          </Animated.View>
        )} />
    </View>
  );
}

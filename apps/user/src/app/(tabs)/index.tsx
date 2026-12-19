import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Dimensions, FlatList, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Badge, Card, FoodImage, Ionicons, Pressy, Section, Skeleton, T } from '../../components/ui';
import { CartBar, PartnerCard } from '../../components/cards';
import { perMealPrice, planOffer } from '../../lib/tiffin';
import { MEAL_TEXT } from './tiffin';
import { api, rupees } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useCart } from '../../lib/cart';
import { useConfig, type Theme } from '../../lib/config';

const W = Dimensions.get('window').width;
const MEAL: Record<string, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', lunch_dinner: 'Lunch + Dinner' };

function Banners({ banners, theme }: { banners: any[]; theme: Theme }) {
  const ref = useRef<FlatList>(null);
  const [idx, setIdx] = useState(0);
  const BW = W - 32;
  useEffect(() => {
    if (banners.length < 2) return;
    const t = setInterval(() => { const n = (idx + 1) % banners.length; ref.current?.scrollToOffset({ offset: n * (BW + 12), animated: true }); setIdx(n); }, 3500);
    return () => clearInterval(t);
  }, [idx, banners.length]);
  const tap = (b: any) => {
    if (b.action_type === 'partner') router.push(`/store/${b.action_value}`);
    else if (b.action_type === 'recipe') router.push(`/recipe/${b.action_value}`);
    else if (b.action_type === 'tiffin') router.push('/tiffin');
    else if (b.action_type === 'coupon') router.push('/offers');
  };
  return (
    <View>
      <FlatList ref={ref} data={banners} horizontal showsHorizontalScrollIndicator={false} snapToInterval={BW + 12} decelerationRate="fast" contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}
        keyExtractor={(b) => String(b.id)} onMomentumScrollEnd={(e) => setIdx(Math.round(e.nativeEvent.contentOffset.x / (BW + 12)))}
        renderItem={({ item: b }) => (
          <Pressy onPress={() => tap(b)} scaleTo={0.98}>
            <LinearGradient colors={[b.bg_color || theme.primary, theme.accent]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: BW, height: 150, borderRadius: theme.radius + 4, padding: 20, justifyContent: 'flex-end', overflow: 'hidden' }}>
              {b.image_url ? <Image source={{ uri: b.image_url }} style={{ position: 'absolute', inset: 0 }} contentFit="cover" /> : <Text style={{ position: 'absolute', right: -6, top: -10, fontSize: 110, opacity: 0.25 }}>🍱</Text>}
              <T v="h1" color="#fff" style={{ maxWidth: '85%' }}>{b.title}</T>
              <T color="#fffd" style={{ marginTop: 4 }}>{b.subtitle}</T>
            </LinearGradient>
          </Pressy>
        )} />
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 10 }}>
        {banners.map((b, i) => <View key={b.id} style={{ width: i === idx ? 18 : 6, height: 6, borderRadius: 3, backgroundColor: i === idx ? theme.primary : theme.line }} />)}
      </View>
    </View>
  );
}

export default function Home() {
  const { config, theme } = useConfig();
  const { me } = useAuth();
  const cart = useCart();
  const insets = useSafeAreaInsets();
  const [d, setD] = useState<any>(null);
  const [refreshing, setRefreshing] = useState(false);
  const load = useCallback(async () => { try { setD(await api('/home')); } catch { /* keep old */ } }, []);
  useEffect(() => { load(); }, [load]);

  const y = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => { y.value = e.contentOffset.y; });
  const headerStyle = useAnimatedStyle(() => ({ transform: [{ translateY: interpolate(y.value, [0, 120], [0, -40], Extrapolation.CLAMP) }], opacity: interpolate(y.value, [0, 100], [1, 0.0], Extrapolation.CLAMP) }));
  const searchStyle = useAnimatedStyle(() => ({ transform: [{ translateY: interpolate(y.value, [-100, 0], [30, 0], Extrapolation.CLAMP) }] }));

  const f = config.features;
  const section = (key: string, i: number) => {
    if (!d) return null;
    switch (key) {
      case 'stories':
        if (!f.stories || !d.stories.length) return null;
        return (
          <ScrollView key={key} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 14, paddingTop: 18 }}>
            {d.stories.map((s: any, j: number) => (
              <Animated.View key={s.id}>
                <Pressy onPress={() => router.push(`/story/${s.id}`)} style={{ alignItems: 'center', width: 72, gap: 6 }}>
                  <LinearGradient colors={[s.bg_color, theme.accent]} style={{ width: 70, height: 70, borderRadius: 35, padding: 3 }}>
                    <View style={{ flex: 1, borderRadius: 33, borderWidth: 3, borderColor: theme.background, overflow: 'hidden', backgroundColor: s.bg_color, alignItems: 'center', justifyContent: 'center' }}>
                      {s.thumb_url ? <Image source={{ uri: s.thumb_url }} style={{ width: '100%', height: '100%' }} /> : <Text style={{ fontSize: 26 }}>{['🍲', '🍕', '⚡', '🍱', '✨'][j % 5]}</Text>}
                    </View>
                  </LinearGradient>
                  <T v="tiny" numberOfLines={1}>{s.title}</T>
                </Pressy>
              </Animated.View>
            ))}
          </ScrollView>
        );
      case 'banners':
        return d.banners.length ? <Section key={key} title="" index={i}><Banners banners={d.banners} theme={theme} /></Section> : null;
      case 'categories':
        return d.categories.length ? (
          <Section key={key} title="What’s on your mind?" index={i}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}>
              {d.categories.map((c: any) => (
                <Pressy key={c.id} onPress={() => router.push({ pathname: '/search', params: { q: c.name } })} style={{ alignItems: 'center', gap: 6, width: 70 }}>
                  <View style={{ width: 66, height: 66, borderRadius: theme.radius, backgroundColor: theme.surface, alignItems: 'center', justifyContent: 'center' }}>
                    {c.icon_url ? <Image source={{ uri: c.icon_url }} style={{ width: 44, height: 44 }} /> : <Text style={{ fontSize: 30 }}>{c.emoji}</Text>}
                  </View>
                  <T v="tiny" center numberOfLines={1}>{c.name}</T>
                </Pressy>
              ))}
            </ScrollView>
          </Section>
        ) : null;
      case 'tiffin':
        return f.tiffin && d.tiffinPlans.length ? (
          <Section key={key} title="Daily tiffin plans" action="All plans" onAction={() => router.push('/tiffin')} index={i}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}>
              {d.tiffinPlans.map((p: any) => (
                <Card key={p.id} onPress={() => router.push(`/plan/${p.id}`)} style={{ width: 220, gap: 2 }}>
                  <T v="h3" numberOfLines={1}>{p.name}</T>
                  <T v="small" muted numberOfLines={1}>{p.partner_name}</T>
                  <T v="small" muted numberOfLines={1}>{MEAL_TEXT[p.meal_type] ?? p.meal_type} · {p.duration_days} days</T>
                  <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 10 }}>
                    <T v="h3" color={theme.primary}>{rupees(perMealPrice(p, config))}<T v="small" muted> / meal</T></T>
                    {planOffer(p, config).pct > 0 && <View style={{ backgroundColor: theme.success + '1A', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}><T v="tiny" bold color={theme.success}>{planOffer(p, config).pct}% off</T></View>}
                  </View>
                </Card>
              ))}
            </ScrollView>
          </Section>
        ) : null;
      case 'restaurants':
        return f.restaurants && d.restaurants.length ? (
          <Section key={key} title="Kitchens near you" index={i}>
            {d.restaurants.map((p: any, j: number) => <PartnerCard key={p.id} p={p} i={j} theme={theme} />)}
          </Section>
        ) : null;
      case 'recipes':
        return f.recipes && d.recipes.length ? (
          <Section key={key} title="👩‍🍳 Cook at home" action="All recipes" onAction={() => router.push('/recipes')} index={i}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}>
              {d.recipes.map((r: any) => (
                <Pressy key={r.id} onPress={() => router.push(`/recipe/${r.id}`)} style={{ width: 170 }}>
                  <FoodImage uri={r.cover_url} seed={r.id + 3} w={170} h={120} emoji="🥘" />
                  <T v="h3" numberOfLines={1} style={{ marginTop: 8 }}>{r.title}</T>
                  <T v="small" muted>{r.prep_min + r.cook_min} min · {r.difficulty}</T>
                </Pressy>
              ))}
            </ScrollView>
          </Section>
        ) : null;
      case 'stores':
        return f.marketplace && d.stores.length ? (
          <Section key={key} title="🛍️ Local stores" index={i}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}>
              {d.stores.map((p: any) => (
                <Card key={p.id} onPress={() => router.push(`/store/${p.id}`)} style={{ width: 160, padding: 10 }}>
                  <FoodImage uri={p.logo_url} seed={p.id} w={140} h={90} emoji={p.type === 'grocery' ? '🛒' : '🎁'} />
                  <T v="h3" numberOfLines={1} style={{ marginTop: 8 }}>{p.business_name}</T>
                  <T v="tiny" muted>{p.city}</T>
                </Card>
              ))}
            </ScrollView>
          </Section>
        ) : null;
    }
    return null;
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16} contentContainerStyle={{ paddingBottom: 140 }}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor="#fff" onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
        <LinearGradient colors={[theme.primary, theme.accent]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1.4 }} style={{ paddingTop: insets.top + 12, paddingHorizontal: 16, paddingBottom: 22, borderBottomLeftRadius: 32, borderBottomRightRadius: 32 }}>
          <Animated.View style={headerStyle}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Pressy onPress={() => router.push('/addresses')} style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Ionicons name="location" size={16} color="#fff" /><T v="h3" color="#fff">Deliver to</T><Ionicons name="chevron-down" size={16} color="#fff" /></View>
                <T v="small" color="#fffc" numberOfLines={1}>{config.delivery?.cities?.join(' · ')}</T>
              </Pressy>
              <Pressy onPress={() => router.push('/offers')} style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: '#fff3', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="pricetag" size={20} color="#fff" /></Pressy>
              <Pressy onPress={() => router.push('/account')} style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontWeight: '800', color: theme.primary, fontSize: 16 }}>{((me as any)?.name || '🙂')[0]}</Text>
              </Pressy>
            </View>
            <T v="hero" color="#fff" style={{ marginTop: 16 }}>{(me as any)?.name ? `Namaste ${(me as any).name.split(' ')[0]}! ` : ''}{config.home.greeting}</T>
          </Animated.View>
          <Animated.View style={searchStyle}>
            <Pressy onPress={() => router.push('/search')} scaleTo={0.98} style={{ marginTop: 14, backgroundColor: theme.surface, borderRadius: theme.radius - 2, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 14, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 12, elevation: 4 }}>
              <Ionicons name="search" size={20} color={theme.primary} /><T muted style={{ flex: 1 }}>{config.home.searchHint}</T><Ionicons name="mic-outline" size={20} color={theme.muted} />
            </Pressy>
          </Animated.View>
        </LinearGradient>

        {!d ? (
          <View style={{ padding: 16, gap: 14 }}>
            <View style={{ flexDirection: 'row', gap: 12 }}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} w={66} h={66} r={33} />)}</View>
            <Skeleton h={150} /><Skeleton h={20} w="50%" /><Skeleton h={200} /><Skeleton h={200} />
          </View>
        ) : (
          config.home.sections.map((k, i) => section(k, i))
        )}
        {d && d.offers?.length > 0 && (
          <Section title="🎉 Offers for you" index={9}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}>
              {d.offers.map((o: any) => (
                <Pressable key={o.code} onPress={() => router.push('/offers')}>
                  <View style={{ width: 220, borderRadius: theme.radius, borderWidth: 1.5, borderStyle: 'dashed', borderColor: theme.primary, backgroundColor: theme.soft, padding: 14, gap: 4 }}>
                    <T v="h3" color={theme.primary}>{o.code}</T><T v="small" numberOfLines={2}>{o.title}</T>
                  </View>
                </Pressable>
              ))}
            </ScrollView>
          </Section>
        )}
      </Animated.ScrollView>
      {cart.count > 0 && <CartBar />}
    </View>
  );
}


import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Dimensions, ScrollView, Text, View } from 'react-native';
import Animated, { Extrapolation, interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CartBar } from '../../components/cards';
import { Badge, Card, Chip, FoodImage, Ionicons, Pressy, Skeleton, Stepper, T, VegDot, useToast } from '../../components/ui';
import { passPrice, perMealPrice, planOffer } from '../../lib/tiffin';
import { api, rupees } from '../../lib/api';
import { useCart } from '../../lib/cart';
import { useConfig } from '../../lib/config';

const H = 260;
const W = Dimensions.get('window').width;

export default function Store() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { config, theme } = useConfig();
  const cart = useCart();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [p, setP] = useState<any>(null);
  const [vegOnly, setVegOnly] = useState(false);
  const [cat, setCat] = useState('All');

  useEffect(() => { api(`/partners/${id}`).then(setP).catch((e) => { toast(e.message, 'err'); router.back(); }); }, [id]);

  const y = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => { y.value = e.contentOffset.y; });
  const coverStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: interpolate(y.value, [-H, 0, H], [-H / 2, 0, H * 0.5]) }, { scale: interpolate(y.value, [-H, 0], [2, 1], Extrapolation.CLAMP) }],
  }));
  const barStyle = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [H - 120, H - 60], [0, 1], Extrapolation.CLAMP) }));

  const cats = useMemo(() => ['All', ...new Set<string>((p?.menu || []).map((m: any) => m.category_name || 'More'))], [p]);
  const menu = useMemo(() => (p?.menu || []).filter((m: any) => (!vegOnly || m.is_veg) && (cat === 'All' || (m.category_name || 'More') === cat)), [p, vegOnly, cat]);

  if (!p) return <View style={{ flex: 1, backgroundColor: theme.background, padding: 16, paddingTop: insets.top + 20, gap: 14 }}><Skeleton h={220} /><Skeleton h={24} w="60%" /><Skeleton h={90} /><Skeleton h={90} /><Skeleton h={90} /></View>;
  const partner = { id: p.id, name: p.business_name };

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <Animated.View style={[{ position: 'absolute', top: 0, left: 0, right: 0, height: H }, coverStyle]}>
        <FoodImage uri={p.cover_url} seed={p.id} w={W} h={H} r={0} />
        <View style={{ position: 'absolute', inset: 0, backgroundColor: '#0003' }} />
      </Animated.View>

      <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16} contentContainerStyle={{ paddingTop: H - 40, paddingBottom: 140 }}>
        <View style={{ backgroundColor: theme.background, borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingTop: 20 }}>
          <Animated.View style={{ paddingHorizontal: 16, gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <T v="h1" style={{ flex: 1 }}>{p.business_name}</T>
              <View style={{ alignItems: 'center', backgroundColor: theme.success, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4 }}>
                <Text style={{ color: '#fff', fontWeight: '800' }}>{Number(p.rating).toFixed(1)} ★</Text>
              </View>
            </View>
            <T muted>{p.cuisines}</T>
            <View style={{ flexDirection: 'row', gap: 14, marginTop: 4 }}>
              <T v="small"><Ionicons name="time-outline" size={13} /> {p.avg_prep_min + 10}–{p.avg_prep_min + 20} min</T>
              <T v="small"><Ionicons name="location-outline" size={13} /> {p.address ? `${p.address}, ` : ''}{p.city}</T>
            </View>
            {p.description ? <T v="small" muted style={{ marginTop: 6 }}>{p.description}</T> : null}
            {!p.is_open && <Badge label="Currently closed — you can browse the menu" color={theme.danger} bg={theme.danger + '18'} />}
          </Animated.View>

          {p.plans?.length > 0 && (
            <View style={{ marginTop: 18 }}>
              <T v="h2" style={{ paddingHorizontal: 16, marginBottom: 10 }}>🍱 Tiffin plans</T>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}>
                {p.plans.map((pl: any) => (
                  <Card key={pl.id} onPress={() => router.push(`/plan/${pl.id}`)} style={{ width: 220, backgroundColor: theme.soft }}>
                    <T v="h3" numberOfLines={1}>{pl.name}</T>
                    <T v="small" muted numberOfLines={2}>{pl.description}</T>
                    <T v="h2" color={theme.primary} style={{ marginTop: 6 }}>{rupees(passPrice(pl, config))}</T>
                    <T v="tiny" muted>{pl.duration_days} days · {rupees(perMealPrice(pl, config))}/meal · free delivery</T>
                    {planOffer(pl, config).pct > 0 && <T v="tiny" bold color={theme.success}>{planOffer(pl, config).pct}% OFF on this pass</T>}
                  </Card>
                ))}
              </ScrollView>
            </View>
          )}

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 8, paddingVertical: 16 }}>
            <Chip label="Veg only" icon="leaf" active={vegOnly} onPress={() => setVegOnly(!vegOnly)} />
            {cats.map((c) => <Chip key={c} label={c} active={cat === c} onPress={() => setCat(c)} />)}
          </ScrollView>

          {menu.map((m: any, i: number) => (
            <Animated.View key={m.id}
              style={{ flexDirection: 'row', gap: 14, paddingHorizontal: 16, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: theme.line, opacity: m.available ? 1 : 0.45 }}>
              <View style={{ flex: 1, gap: 4 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><VegDot veg={m.is_veg} />{m.bestseller && <Badge label="★ Bestseller" color="#B7791F" bg="#FFF4D6" />}</View>
                <T v="h3">{m.name}</T>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <T bold>{rupees(m.price_paise)}</T>
                  {m.mrp_paise > m.price_paise && <T v="small" muted style={{ textDecorationLine: 'line-through' }}>{rupees(m.mrp_paise)}</T>}
                  {m.unit ? <T v="small" muted>· {m.unit}</T> : null}
                </View>
                {m.description ? <T v="small" muted numberOfLines={2}>{m.description}</T> : null}
              </View>
              <View style={{ alignItems: 'center' }}>
                <FoodImage uri={m.image_url} seed={m.id} size={110} emoji={m.kind === 'grocery' ? '🛒' : m.kind === 'product' ? '🎁' : undefined} />
                <View style={{ marginTop: -18 }}>
                  {m.available && p.is_open ? (
                    <Stepper qty={cart.partnerId === p.id ? cart.qtyOf(m.id) : 0}
                      onAdd={() => cart.add(partner, { id: m.id, name: m.name, price_paise: m.price_paise, is_veg: m.is_veg, unit: m.unit })}
                      onRemove={() => cart.remove(m.id)} />
                  ) : <Badge label={m.available ? 'Closed' : 'Sold out'} color={theme.muted} bg={theme.surface} />}
                </View>
              </View>
            </Animated.View>
          ))}
          {!menu.length && <T muted center style={{ padding: 30 }}>No items match.</T>}
        </View>
      </Animated.ScrollView>

      <Animated.View style={[{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top + 56, backgroundColor: theme.surface, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 8, elevation: 4 }, barStyle]}>
        <T v="h3" center style={{ marginTop: insets.top + 16 }} numberOfLines={1}>{p.business_name}</T>
      </Animated.View>
      <Pressy onPress={() => router.back()} style={{ position: 'absolute', top: insets.top + 8, left: 14, width: 40, height: 40, borderRadius: 14, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 8, elevation: 4 }}>
        <Ionicons name="chevron-back" size={22} color="#1F1A17" />
      </Pressy>
      {cart.count > 0 && cart.partnerId === p.id && <CartBar bottom={16} />}
    </View>
  );
}

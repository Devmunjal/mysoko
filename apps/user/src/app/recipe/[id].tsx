import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import Animated, { interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CartBar } from '../../components/cards';
import { Button, Card, FoodImage, Ionicons, Pressy, Skeleton, T, VegDot, useToast } from '../../components/ui';
import { api, rupees } from '../../lib/api';
import { useCart } from '../../lib/cart';
import { useConfig } from '../../lib/config';
import { DIFF } from '../(tabs)/recipes';

const HERO = 280;

export default function Recipe() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { theme } = useConfig();
  const insets = useSafeAreaInsets();
  const cart = useCart();
  const toast = useToast();
  const [r, setR] = useState<any>(null);
  const [done, setDone] = useState<Set<number>>(new Set());
  const [skip, setSkip] = useState<Set<number>>(new Set()); // ingredients the user already has at home
  useEffect(() => { api(`/recipes/${id}`).then(setR).catch((e) => toast(e.message, 'err')); }, [id]);

  const y = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => { y.value = e.contentOffset.y; });
  const hero = useAnimatedStyle(() => ({ transform: [{ translateY: interpolate(y.value, [-100, 0, HERO], [-50, 0, HERO * 0.4]) }, { scale: interpolate(y.value, [-100, 0], [1.25, 1], 'clamp') }] }));
  const bar = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [HERO - 120, HERO - 60], [0, 1], 'clamp') }));

  // The cart holds one store at a time, so group buyable ingredients by store and offer the biggest group.
  const groups = useMemo(() => {
    const g: Record<number, { partner: { id: number; name: string }; items: any[] }> = {};
    (r?.ingredients || []).forEach((ing: any) => {
      const p = ing.product;
      if (!p || skip.has(ing.id)) return;
      (g[p.partner_id] ||= { partner: { id: p.partner_id, name: p.partner_name }, items: [] }).items.push(p);
    });
    return Object.values(g).sort((a, b) => b.items.length - a.items.length);
  }, [r, skip]);

  if (!r) return <View style={{ flex: 1, backgroundColor: theme.background, padding: 16, paddingTop: insets.top + 16, gap: 12 }}><Skeleton h={HERO} /><Skeleton h={30} w="60%" /><Skeleton h={120} /></View>;

  const addAll = async (g: (typeof groups)[number]) => {
    await cart.addMany(g.partner, g.items.map((p) => ({ id: p.id, name: p.name, price_paise: p.price_paise, unit: p.unit, is_veg: true })));
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    toast(`🛒 ${g.items.length} items from ${g.partner.name} added`);
  };
  const steps: string[] = Array.isArray(r.steps) ? r.steps : [];
  const progress = steps.length ? done.size / steps.length : 0;

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <Animated.View style={[{ position: 'absolute', top: 0, left: 0, right: 0, height: HERO }, hero]}>
        <FoodImage uri={r.cover_url} seed={r.id + 3} w="100%" h={HERO} r={0} emoji="🥘" />
        <LinearGradient colors={['#0006', 'transparent', '#0008']} style={{ position: 'absolute', inset: 0 }} />
      </Animated.View>
      <Animated.ScrollView onScroll={onScroll} scrollEventThrottle={16} contentContainerStyle={{ paddingTop: HERO - 36, paddingBottom: 160 }}>
        <View style={{ backgroundColor: theme.background, borderTopLeftRadius: 32, borderTopRightRadius: 32, padding: 20, gap: 16 }}>
          <Animated.View style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}><VegDot veg={r.is_veg} /><T v="small" muted>{DIFF[r.difficulty]}</T></View>
            <T v="h1">{r.title}</T>
            <T muted>{r.description}</T>
          </Animated.View>
          <Animated.View style={{ flexDirection: 'row', gap: 10 }}>
            {[['timer-outline', `${r.prep_min} min`, 'Prep'], ['flame-outline', `${r.cook_min} min`, 'Cook'], ['people-outline', String(r.servings), 'Serves']].map(([ic, v, l]) => (
              <View key={l} style={{ flex: 1, backgroundColor: theme.surface, borderRadius: 16, padding: 12, alignItems: 'center' }}>
                <Ionicons name={ic as any} size={20} color={theme.primary} /><T v="h3" style={{ marginTop: 4 }}>{v}</T><T v="tiny" muted>{l}</T>
              </View>
            ))}
          </Animated.View>

          {r.story ? (
            <Animated.View>
              <View style={{ backgroundColor: theme.soft, borderRadius: theme.radius, padding: 16, borderLeftWidth: 4, borderLeftColor: theme.primary }}>
                <T v="h3" style={{ marginBottom: 6 }}>📖 Kahani</T>
                <T style={{ lineHeight: 22, fontStyle: 'italic' }}>{r.story}</T>
              </View>
            </Animated.View>
          ) : null}

          <Animated.View>
            <Card>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                <T v="h2" style={{ flex: 1 }}>🧺 Saaman</T>
                <T v="tiny" muted>Tap to mark “ghar pe hai”</T>
              </View>
              {(r.ingredients || []).map((ing: any) => {
                const have = skip.has(ing.id);
                return (
                  <Pressy key={ing.id} scaleTo={0.98} onPress={() => setSkip((s) => { const n = new Set(s); n.has(ing.id) ? n.delete(ing.id) : n.add(ing.id); return n; })}
                    style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, gap: 10, borderTopWidth: 1, borderTopColor: theme.line, opacity: have ? 0.45 : 1 }}>
                    <Ionicons name={have ? 'home' : ing.product ? 'cart' : 'leaf-outline'} size={18} color={have ? theme.muted : theme.primary} />
                    <View style={{ flex: 1 }}>
                      <T bold style={have ? { textDecorationLine: 'line-through' } : undefined}>{ing.name}</T>
                      <T v="tiny" muted>{ing.quantity}{ing.product ? ` · ${ing.product.partner_name}` : ''}</T>
                    </View>
                    {ing.product ? <T v="small" bold>{rupees(ing.product.price_paise)}<T v="tiny" muted> /{ing.product.unit}</T></T> : null}
                  </Pressy>
                );
              })}
            </Card>
          </Animated.View>

          {groups.length > 1 && (
            <T v="small" muted>Saaman {groups.length} dukaanon mein hai. Ek order ek dukaan se hota hai, isliye har dukaan ka alag button hai.</T>
          )}
          {groups.slice(1).map((g) => (
            <Button key={g.partner.id} kind="outline" small icon="bag-add-outline" title={`Add ${g.items.length} from ${g.partner.name}`} onPress={() => addAll(g)} />
          ))}

          {steps.length > 0 && (
            <Animated.View style={{ gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <T v="h2" style={{ flex: 1 }}>👩‍🍳 Kaise banayein</T>
                <T v="small" color={theme.success} bold>{done.size}/{steps.length}</T>
              </View>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: theme.line, overflow: 'hidden' }}>
                <View style={{ height: 6, width: `${progress * 100}%`, backgroundColor: theme.success }} />
              </View>
              {steps.map((s, i) => {
                const on = done.has(i);
                return (
                  <Pressy key={i} scaleTo={0.98} onPress={() => { Haptics.selectionAsync().catch(() => {}); setDone((d) => { const n = new Set(d); n.has(i) ? n.delete(i) : n.add(i); return n; }); }}
                    style={{ flexDirection: 'row', gap: 12, backgroundColor: theme.surface, borderRadius: 16, padding: 14, borderWidth: 1.5, borderColor: on ? theme.success : 'transparent' }}>
                    <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: on ? theme.success : theme.soft, alignItems: 'center', justifyContent: 'center' }}>
                      {on ? <Animated.View><Ionicons name="checkmark" size={16} color="#fff" /></Animated.View> : <T v="small" bold color={theme.primary}>{i + 1}</T>}
                    </View>
                    <T style={{ flex: 1, lineHeight: 21, textDecorationLine: on ? 'line-through' : 'none', color: on ? theme.muted : theme.text }}>{s}</T>
                  </Pressy>
                );
              })}
              {progress === 1 && <Animated.View><T v="h2" center style={{ marginTop: 8 }}>🎉 Ban gaya! Enjoy karo</T></Animated.View>}
            </Animated.View>
          )}
        </View>
      </Animated.ScrollView>

      <Animated.View style={[{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top + 56, backgroundColor: theme.surface }, bar]} />
      <View style={{ position: 'absolute', top: insets.top + 8, left: 12, right: 12, flexDirection: 'row', alignItems: 'center' }}>
        <Pressy onPress={() => router.back()} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: '#fffe', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="chevron-back" size={22} color="#222" />
        </Pressy>
        <Animated.View style={[{ flex: 1, marginLeft: 12 }, bar]}><T v="h3" numberOfLines={1}>{r.title}</T></Animated.View>
      </View>

      {cart.count > 0 ? <CartBar bottom={Math.max(insets.bottom, 12) + 70} /> : null}
      {groups[0] && (
        <View style={{ position: 'absolute', left: 16, right: 16, bottom: Math.max(insets.bottom, 12) }}>
          <Button icon="cart" title={`Saara saaman mangao · ${rupees(groups[0].items.reduce((a, p) => a + p.price_paise, 0))}`} onPress={() => addAll(groups[0])} />
        </View>
      )}
    </View>
  );
}

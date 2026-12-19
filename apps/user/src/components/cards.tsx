import { router } from 'expo-router';
import { Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Badge, Card, FoodImage, Ionicons, Pressy, T } from './ui';
import { rupees } from '../lib/api';
import { useCart } from '../lib/cart';
import { useConfig, type Theme } from '../lib/config';

export function PartnerCard({ p, i, theme }: { p: any; i: number; theme: Theme }) {
  return (
    <Animated.View style={{ paddingHorizontal: 16, marginBottom: 14 }}>
      <Card onPress={() => router.push(`/store/${p.id}`)} style={{ padding: 0, overflow: 'hidden' }}>
        <View>
          <FoodImage uri={p.cover_url} seed={p.id} w="100%" h={150} r={0} />
          {!p.is_open && <View style={{ position: 'absolute', inset: 0, backgroundColor: '#000a', alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>Closed now</Text></View>}
          {p.featured && <View style={{ position: 'absolute', top: 12, left: 12 }}><Badge label="★ FEATURED" color="#fff" bg={theme.primary} /></View>}
          <View style={{ position: 'absolute', bottom: 10, right: 12, backgroundColor: '#fff', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 }}><Text style={{ fontWeight: '700', fontSize: 12 }}>{p.avg_prep_min + 10} min</Text></View>
        </View>
        <View style={{ padding: 14, gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <T v="h3" style={{ flex: 1 }} numberOfLines={1}>{p.business_name}</T>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: theme.success, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 8 }}>
              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>{Number(p.rating).toFixed(1)}</Text><Ionicons name="star" size={10} color="#fff" />
            </View>
          </View>
          <T v="small" muted numberOfLines={1}>{p.cuisines} · {p.city}</T>
          {p.is_pure_veg && <T v="tiny" color={theme.success}>🌱 PURE VEG</T>}
        </View>
      </Card>
    </Animated.View>
  );
}

export function CartBar({ bottom = 96 }: { bottom?: number }) {
  const cart = useCart();
  const { theme } = useConfig();
  const insets = useSafeAreaInsets();
  return (
    <Animated.View style={{ position: 'absolute', left: 16, right: 16, bottom: bottom + insets.bottom }}>
      <Pressy onPress={() => router.push('/cart')} style={{ backgroundColor: theme.success, borderRadius: theme.radius, padding: 14, flexDirection: 'row', alignItems: 'center', shadowColor: theme.success, shadowOpacity: 0.4, shadowRadius: 14, elevation: 8 }}>
        <View style={{ flex: 1 }}>
          <Animated.Text key={cart.count} style={{ color: '#fff', fontWeight: '800', fontSize: 15 }}>{cart.count} item{cart.count > 1 ? 's' : ''} · {rupees(cart.subtotal)}</Animated.Text>
          <Text style={{ color: '#fffc', fontSize: 12 }} numberOfLines={1}>from {cart.partnerName}</Text>
        </View>
        <Text style={{ color: '#fff', fontWeight: '800', fontSize: 15 }}>View cart </Text><Ionicons name="bag-handle" size={18} color="#fff" />
      </Pressy>
    </Animated.View>
  );
}

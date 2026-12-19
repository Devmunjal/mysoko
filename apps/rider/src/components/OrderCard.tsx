import { View } from 'react-native';
import { useConfig } from '../lib/config';
import { Badge, Card, Ionicons, T } from './ui';

export const rupees = (p: number) => '₹' + Math.round((p || 0) / 100).toLocaleString('en-IN');

export const STATUS_LABEL: Record<string, string> = {
  accepted: 'Kitchen accepted', preparing: 'Being prepared', ready: 'Ready for pickup', out_for_delivery: 'On the way', delivered: 'Delivered', cancelled: 'Cancelled', rejected: 'Rejected',
};

/** Pickup → drop summary used on the home list and history. */
export function OrderCard({ o, onPress, footer, available }: { o: any; onPress?: () => void; footer?: React.ReactNode; available?: boolean }) {
  const { theme } = useConfig();
  const dropLine = available ? [o.drop?.area, o.drop?.city].filter(Boolean).join(', ') : [o.drop?.line1, o.drop?.line2, o.drop?.city].filter(Boolean).join(', ');
  const ready = o.status === 'ready';
  return (
    <Card onPress={onPress} style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <T v="h3" style={{ flex: 1 }}>#{o.code}</T>
        <Badge label={STATUS_LABEL[o.status] || o.status} color={ready ? theme.success : theme.primary} bg={(ready ? theme.success : theme.primary) + '1A'} />
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ alignItems: 'center', paddingTop: 3 }}>
          <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: theme.primary }} />
          <View style={{ width: 2, flex: 1, backgroundColor: theme.line, marginVertical: 2 }} />
          <Ionicons name="location" size={14} color={theme.success} />
        </View>
        <View style={{ flex: 1, gap: 10 }}>
          <View><T bold>{o.pickup?.name}</T><T v="small" muted numberOfLines={1}>{o.pickup?.address}</T></View>
          <View><T bold>{available ? 'Drop area' : o.customer?.name || 'Customer'}</T><T v="small" muted numberOfLines={2}>{dropLine || '—'}</T></View>
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {o.payment_method === 'cod' && o.status !== 'delivered'
          ? <Badge label={`Collect ${rupees(o.total_paise)} cash`} color="#B7791F" bg="#B7791F1A" />
          : <Badge label={o.payment_method === 'cod' ? `Cash ${rupees(o.cod_collected_paise || o.total_paise)}` : 'Paid online'} color={theme.success} bg={theme.success + '1A'} />}
        <View style={{ flex: 1 }} />
        <T v="h3" color={theme.primary}>+{rupees(available ? o.payout_paise : o.rider_payout_paise || o.payout_paise || 0)}</T>
      </View>
      {footer}
    </Card>
  );
}

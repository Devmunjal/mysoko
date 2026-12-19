import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Alert, Linking, ScrollView, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Card, Ionicons, Pressy, T, type IconName } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useConfig } from '../../lib/config';
import { stopTracking } from '../../lib/tracking';
import { VEHICLES } from '../onboarding';

export default function Account() {
  const { me, logout } = useAuth();
  const { config, theme } = useConfig();
  const insets = useSafeAreaInsets();
  const v = VEHICLES.find((x) => x.value === me?.vehicle);
  const rows: [IconName, string, string, () => void, boolean][] = [
    ['create-outline', 'My profile', 'Name, photo, vehicle', () => router.push('/profile'), true],
    ['chatbubbles-outline', 'Help & support', 'Payout, cash or app issues', () => router.push('/support'), true],
    ['call-outline', 'Call My Soko', config.support?.phone || '', () => Linking.openURL(`tel:${config.support?.phone}`), !!config.support?.phone],
  ];
  const doLogout = async () => {
    // Go offline first so the rider disappears from the live map.
    try { await api('/rider/online', { body: { online: false } }); } catch { /* may already be offline */ }
    await stopTracking().catch(() => {});
    await logout();
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: theme.background }} contentContainerStyle={{ paddingBottom: 130 }}>
      <LinearGradient colors={[theme.primary, theme.secondary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ paddingTop: insets.top + 24, padding: 20, paddingBottom: 50, borderBottomLeftRadius: 32, borderBottomRightRadius: 32, alignItems: 'center', gap: 6 }}>
        <Animated.View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: '#fff', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
          {me?.photo_url ? <Image source={{ uri: me.photo_url }} style={{ width: 88, height: 88 }} /> : <T v="hero">{v?.emoji || '🛵'}</T>}
        </Animated.View>
        <T v="h1" color="#fff">{me?.name}</T>
        <T color="#fffd">+91 {me?.phone} · {me?.city}</T>
        <T v="small" color="#fffc">{v?.emoji} {v?.label} {me?.vehicle_no}</T>
      </LinearGradient>
      <View style={{ paddingHorizontal: 16, marginTop: -28, gap: 14 }}>
        <Card style={{ paddingVertical: 4 }}>
          {rows.filter((r) => r[4]).map(([icon, title, sub, onPress], i) => (
            <Animated.View key={title}>
              <Pressy onPress={onPress} scaleTo={0.98} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, borderTopWidth: i ? 1 : 0, borderTopColor: theme.line }}>
                <View style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: theme.soft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={icon} size={20} color={theme.primary} /></View>
                <View style={{ flex: 1 }}><T v="h3">{title}</T>{sub ? <T v="small" muted>{sub}</T> : null}</View>
                <Ionicons name="chevron-forward" size={18} color={theme.muted} />
              </Pressy>
            </Animated.View>
          ))}
        </Card>
        <Card style={{ gap: 6 }}>
          <T v="h3">Safety first 🪖</T>
          <T v="small" muted>Always wear a helmet. Never use the phone while riding — the app keeps sharing your location by itself.</T>
        </Card>
        <Button kind="ghost" icon="log-out-outline" title="Log out" onPress={() => Alert.alert('Log out?', 'You will go offline.', [{ text: 'Cancel' }, { text: 'Log out', style: 'destructive', onPress: doLogout }])} />
      </View>
    </ScrollView>
  );
}

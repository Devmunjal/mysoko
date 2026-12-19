import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, ScrollView, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Card, Input, Ionicons, Pressy, T, useToast, type IconName } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useConfig } from '../../lib/config';

function Row({ icon, title, sub, onPress, i }: { icon: IconName; title: string; sub?: string; onPress: () => void; i: number }) {
  const { theme } = useConfig();
  return (
    <Animated.View>
      <Pressy onPress={onPress} scaleTo={0.98} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 }}>
        <View style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: theme.soft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name={icon} size={20} color={theme.primary} /></View>
        <View style={{ flex: 1 }}><T v="h3">{title}</T>{sub ? <T v="small" muted>{sub}</T> : null}</View>
        <Ionicons name="chevron-forward" size={18} color={theme.muted} />
      </Pressy>
    </Animated.View>
  );
}

export default function Account() {
  const { config, theme } = useConfig();
  const { me, logout, reload } = useAuth();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState(me?.name || '');
  const [email, setEmail] = useState(me?.email || '');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try { await api('/user/me', { method: 'PUT', body: { name: name.trim(), email: email.trim(), avatar_url: me?.avatar_url || '' } }); await reload(); setEdit(false); toast('Profile saved'); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const sup = config.support;
  const rows: { icon: IconName; title: string; sub?: string; onPress: () => void; show?: boolean }[] = [
    { icon: 'receipt-outline', title: 'My orders', onPress: () => router.navigate('/orders') },
    { icon: 'calendar-outline', title: 'My tiffins', sub: 'Skip a meal, pause, change address or cancel', onPress: () => router.push('/subscriptions'), show: config.features.tiffin !== false },
    { icon: 'location-outline', title: 'Saved addresses', onPress: () => router.push('/addresses') },
    { icon: 'pricetags-outline', title: 'Offers & coupons', onPress: () => router.push('/offers') },
    { icon: 'gift-outline', title: 'Invite friends', sub: config.referral ? `You both get ₹${config.referral.referrerRewardPaise / 100}` : undefined, onPress: () => router.push('/referral'), show: config.referral?.enabled !== false },
    { icon: 'chatbubbles-outline', title: 'Help & support', sub: 'Chat with us', onPress: () => router.push('/support'), show: config.features.supportChat !== false },
    { icon: 'logo-whatsapp', title: 'WhatsApp us', sub: sup?.whatsapp, onPress: () => Linking.openURL(`https://wa.me/91${sup?.whatsapp}`), show: !!sup?.whatsapp },
    { icon: 'call-outline', title: 'Call us', sub: sup?.phone, onPress: () => Linking.openURL(`tel:${sup?.phone}`), show: !!sup?.phone },
  ];

  return (
    <ScrollView style={{ flex: 1, backgroundColor: theme.background }} contentContainerStyle={{ paddingBottom: 130 }}>
      <LinearGradient colors={[theme.primary, theme.accent]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ paddingTop: insets.top + 24, padding: 20, paddingBottom: 56, borderBottomLeftRadius: 32, borderBottomRightRadius: 32, alignItems: 'center', gap: 8 }}>
        <Animated.View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
          <T v="hero" color={theme.primary}>{(me?.name || '🙂').slice(0, 1).toUpperCase()}</T>
        </Animated.View>
        <T v="h1" color="#fff">{me?.name || 'Hello!'}</T>
        <T color="#fffd">+91 {me?.phone}</T>
      </LinearGradient>

      <View style={{ paddingHorizontal: 16, marginTop: -36, gap: 14 }}>
        <Card>
          {edit ? (
            <View style={{ gap: 12 }}>
              <Input label="Name" value={name} onChangeText={setName} placeholder="Your name" maxLength={60} />
              <Input label="Email (optional)" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" autoCapitalize="none" maxLength={120} />
              <View style={{ flexDirection: 'row', gap: 10 }}><Button title="Save" loading={busy} onPress={save} style={{ flex: 1 }} /><Button title="Cancel" kind="ghost" onPress={() => setEdit(false)} /></View>
            </View>
          ) : (
            <Pressy onPress={() => { setName(me?.name || ''); setEmail(me?.email || ''); setEdit(true); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Ionicons name="create-outline" size={20} color={theme.primary} />
              <T v="h3" style={{ flex: 1 }}>{me?.name ? 'Edit profile' : 'Add your name'}</T>
              <Ionicons name="chevron-forward" size={18} color={theme.muted} />
            </Pressy>
          )}
        </Card>
        <Card style={{ paddingVertical: 4 }}>
          {rows.filter((r) => r.show !== false).map((r, i) => <Row key={r.title} {...r} i={i} />)}
        </Card>
        <Button kind="ghost" icon="log-out-outline" title="Log out" onPress={() => Alert.alert('Log out?', '', [{ text: 'Cancel' }, { text: 'Log out', style: 'destructive', onPress: logout }])} />
        <T v="tiny" muted center>{config.appName} · Made with ❤️ for chhote shehar</T>
      </View>
    </ScrollView>
  );
}

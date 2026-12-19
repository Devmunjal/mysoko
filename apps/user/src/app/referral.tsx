import * as Clipboard from 'expo-clipboard';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ScrollView, Share, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Button, Card, Header, Input, Screen, Skeleton, T, useToast } from '../components/ui';
import { api, rupees } from '../lib/api';
import { useConfig } from '../lib/config';

export default function Referral() {
  const { config, theme } = useConfig();
  const toast = useToast();
  const [data, setData] = useState<any>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api('/user/referral').then(setData).catch((e) => toast(e.message, 'err')), [toast]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (!data) return <Screen><Header title="Invite friends" /><View style={{ padding: 16, gap: 12 }}><Skeleton h={200} /><Skeleton h={120} /></View></Screen>;
  const r = data.settings;
  const me = data.me ?? {};
  const appName = config.appName || 'My Soko';

  const share = () => Share.share({
    message: `${appName} pe ghar jaisa khana aur tiffin mangao! Mera code ${data.code} daalo — pehle order ke baad tumhe ${rupees(r.friendRewardPaise)} off milega 🍱`,
  }).catch(() => {});
  const copy = async () => { await Clipboard.setStringAsync(data.code).catch(() => {}); toast('Code copied'); };
  const apply = async () => {
    setBusy(true);
    try { const d = await api('/user/referral/apply', { body: { code } }); setData(d); toast('🎉 Code applied — your reward unlocks after your first delivery'); } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };

  return (
    <Screen>
      <Header title="Invite friends" />
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 60 }}>
        <Animated.View>
          <Card style={{ backgroundColor: theme.primary, alignItems: 'center', gap: 8, paddingVertical: 24 }}>
            <T style={{ fontSize: 44 }}>🎁</T>
            <T v="h2" color="#fff" center>You get {rupees(r.referrerRewardPaise)}, they get {rupees(r.friendRewardPaise)}</T>
            <T v="small" color="#ffffffcc" center>when your friend's first order is delivered{r.minOrderPaise ? ` · use on orders of ${rupees(r.minOrderPaise)}+` : ''}</T>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8, backgroundColor: '#ffffff26', borderRadius: 14, paddingHorizontal: 16, paddingVertical: 10 }}>
              <T v="h2" color="#fff" style={{ letterSpacing: 2 }}>{data.code}</T>
              <Button small kind="soft" title="Copy" onPress={copy} />
            </View>
          </Card>
        </Animated.View>
        <Button icon="share-social" title="Share with friends" onPress={share} />

        {me.canApply && (
          <Animated.View>
            <Card>
              <T v="h3" style={{ marginBottom: 8 }}>Got a friend's code?</T>
              <Input placeholder="Enter code" autoCapitalize="characters" value={code} onChangeText={setCode} />
              <Button small title="Apply" loading={busy} onPress={apply} style={{ marginTop: 10 }} />
            </Card>
          </Animated.View>
        )}
        {me.referredBy && <T v="small" muted center>You joined with {me.referredBy}'s code 💛</T>}

        {me.rewards?.length > 0 && (
          <Card>
            <T v="h3" style={{ marginBottom: 8 }}>Your rewards</T>
            {me.rewards.map((w: any) => (
              <View key={w.code} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 }}>
                <View><T bold>{rupees(w.value)} off · {w.code}</T><T v="tiny" muted>{w.used ? 'Used' : `Valid till ${new Date(w.validTo).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`}</T></View>
                {!w.used && <Button small kind="ghost" title="Copy" onPress={() => { Clipboard.setStringAsync(w.code).catch(() => {}); toast('Code copied — apply it in cart'); }} />}
              </View>
            ))}
          </Card>
        )}

        <Card>
          <T v="h3" style={{ marginBottom: 8 }}>Friends who joined ({me.friends?.length ?? 0})</T>
          {me.friends?.length ? me.friends.map((f: any, i: number) => (
            <View key={i} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 }}>
              <T>{f.name} <T v="tiny" muted>{f.phone}</T></T>
              <T v="small" color={f.rewarded ? theme.success : theme.muted}>{f.rewarded ? '✓ Rewarded' : 'Awaiting first order'}</T>
            </View>
          )) : <T v="small" muted>No one yet — share your code!</T>}
        </Card>
      </ScrollView>
    </Screen>
  );
}

import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Badge, Button, Card, Chip, Empty, Header, Input, Screen, T, useToast } from '../../components/ui';
import { api, APP, timeAgo } from '../../lib/api';
import { useConfig } from '../../lib/config';

const TOPICS = APP === 'user' ? ['Order late', 'Wrong / missing item', 'Payment issue', 'Tiffin plan', 'Other']
  : APP === 'rider' ? ['Payout / cash', 'Order issue', 'Customer not reachable', 'App / GPS problem', 'Other']
  : ['Payout / billing', 'Menu help', 'Order issue', 'App problem', 'Other'];

export default function Support() {
  const { theme } = useConfig();
  const toast = useToast();
  const { order } = useLocalSearchParams<{ order?: string }>();
  const [list, setList] = useState<any[]>([]);
  const [compose, setCompose] = useState(!!order);
  const [subject, setSubject] = useState(order ? 'Order issue' : '');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api(`/${APP}/support/tickets`).then(setList).catch(() => {}), []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const send = async () => {
    if (!subject.trim() || !message.trim()) return toast('Pick a topic and describe the problem', 'err');
    setBusy(true);
    try {
      const t = await api(`/${APP}/support/tickets`, { body: { subject: subject.trim(), message: message.trim(), order_id: order ? Number(order) : undefined } });
      setCompose(false); setMessage(''); router.push(`/support/${t.id}`);
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const tone = (s: string) => (s === 'resolved' || s === 'closed' ? theme.success : s === 'pending' ? theme.primary : '#B7791F');

  return (
    <Screen>
      <Header title="Help & support" subtitle="We usually reply within minutes" />
      <FlatList data={compose ? [] : list} keyExtractor={(t) => String(t.id)} contentContainerStyle={{ padding: 16, gap: 12 }} keyboardShouldPersistTaps="handled"
        ListHeaderComponent={compose ? (
          <Animated.View>
            <Card style={{ gap: 12 }}>
              <T v="h3">What's the problem?{order ? ` (order #${order})` : ''}</T>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{TOPICS.map((t) => <Chip key={t} label={t} active={subject === t} onPress={() => setSubject(t)} />)}</View>
              <Input value={message} onChangeText={setMessage} placeholder="Tell us what happened…" multiline style={{ minHeight: 90, textAlignVertical: 'top' }} maxLength={2000} />
              <View style={{ flexDirection: 'row', gap: 10 }}><Button title="Send" icon="send" loading={busy} onPress={send} style={{ flex: 1 }} /><Button title="Cancel" kind="ghost" onPress={() => setCompose(false)} /></View>
            </Card>
          </Animated.View>
        ) : <Button icon="add" title="New request" onPress={() => setCompose(true)} />}
        ListEmptyComponent={compose ? undefined : <Empty emoji="💬" title="No conversations yet" sub="Kuch bhi problem ho, hum yahin hain" />}
        renderItem={({ item: t, index }) => (
          <Animated.View>
            <Card onPress={() => router.push(`/support/${t.id}`)}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <T v="h3" style={{ flex: 1 }} numberOfLines={1}>{t.subject}</T>
                <Badge label={t.status === 'pending' ? 'replied' : t.status} color={tone(t.status)} bg={tone(t.status) + '1A'} />
              </View>
              <T v="small" muted numberOfLines={1} style={{ marginTop: 4 }}>{t.last_message}</T>
              <T v="tiny" muted style={{ marginTop: 4 }}>#{t.id} · {timeAgo(t.updated_at)}</T>
            </Card>
          </Animated.View>
        )} />
    </Screen>
  );
}

import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, TextInput, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Header, Ionicons, Pressy, Screen, T, useToast } from '../../components/ui';
import { api, APP } from '../../lib/api';
import { useConfig } from '../../lib/config';

export default function Chat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { theme } = useConfig();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [t, setT] = useState<any>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const listRef = useRef<FlatList>(null);
  const load = useCallback(() => api(`/${APP}/support/tickets/${id}`).then(setT).catch(() => {}), [id]);
  useEffect(() => { load(); const iv = setInterval(load, 8000); return () => clearInterval(iv); }, [load]);

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    setSending(true);
    try { await api(`/${APP}/support/tickets/${id}/messages`, { body: { body } }); setText(''); await load(); }
    catch (e: any) { toast(e.message, 'err'); } finally { setSending(false); }
  };
  const closed = t && (t.status === 'resolved' || t.status === 'closed');

  return (
    <Screen>
      <Header title={t?.subject || 'Support'} subtitle={t ? `#${t.id} · ${t.status === 'pending' ? 'replied' : t.status}` : ''} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <FlatList ref={listRef} data={t?.messages || []} keyExtractor={(m) => String(m.id)} contentContainerStyle={{ padding: 16, gap: 8 }}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
          renderItem={({ item: m }) => {
            const mine = m.sender_type === APP;
            return (
              <Animated.View style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '80%' }}>
                {!mine && <T v="tiny" muted style={{ marginBottom: 2, marginLeft: 6 }}>Support team</T>}
                <View style={{ backgroundColor: mine ? theme.primary : theme.surface, borderRadius: 18, borderBottomRightRadius: mine ? 4 : 18, borderBottomLeftRadius: mine ? 18 : 4, paddingHorizontal: 14, paddingVertical: 10 }}>
                  <T color={mine ? '#fff' : theme.text}>{m.body}</T>
                  <T v="tiny" color={mine ? '#fffb' : theme.muted} style={{ alignSelf: 'flex-end', marginTop: 2 }}>{new Date(m.created_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</T>
                </View>
              </Animated.View>
            );
          }}
          ListFooterComponent={closed ? <T v="small" muted center style={{ marginTop: 12 }}>✅ Marked resolved. Reply to reopen.</T> : undefined} />
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10, padding: 12, paddingBottom: insets.bottom + 10, backgroundColor: theme.surface }}>
          <TextInput value={text} onChangeText={setText} placeholder="Type a message…" placeholderTextColor={theme.muted} multiline maxLength={2000}
            style={{ flex: 1, maxHeight: 120, backgroundColor: theme.background, borderRadius: 20, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 10, color: theme.text, fontSize: 15 }} />
          <Pressy onPress={send} disabled={sending || !text.trim()} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: theme.primary, alignItems: 'center', justifyContent: 'center', opacity: text.trim() ? 1 : 0.5 }}>
            <Ionicons name="send" size={18} color="#fff" />
          </Pressy>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

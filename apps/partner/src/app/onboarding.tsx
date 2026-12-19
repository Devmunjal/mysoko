import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { ProfileForm } from '../components/ProfileForm';
import { Button, Card, Header, Screen, T } from '../components/ui';
import { useAuth } from '../lib/auth';
import { useConfig } from '../lib/config';

function Waiting({ onEdit }: { onEdit: () => void }) {
  const { me, reload, logout } = useAuth();
  const { config, theme } = useConfig();
  // Poll so the app opens itself the moment an admin approves.
  useEffect(() => { const t = setInterval(reload, 15000); return () => clearInterval(t); }, [reload]);
  const rejected = me?.status === 'rejected';
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 12 }}>
      <Animated.Text style={{ fontSize: 84 }}>{rejected ? '📝' : '⏳'}</Animated.Text>
      <Animated.View style={{ alignItems: 'center', gap: 8 }}>
        <T v="h1" center>{rejected ? 'Application needs changes' : 'Almost there!'}</T>
        <T muted center>{rejected ? me?.block_reason || 'Please update your details and submit again.' : `${me?.business_name} is under review. Our team usually approves within a few hours — this screen opens your dashboard automatically.`}</T>
      </Animated.View>
      <Card style={{ alignSelf: 'stretch', gap: 6, marginTop: 8 }}>
        <T v="h3">Meanwhile</T>
        <T v="small" muted>• Keep your FSSAI licence ready</T>
        <T v="small" muted>• Click good photos of your best dishes</T>
        <T v="small" muted>• Need help? {config.support?.phone ? `Call ${config.support.phone}` : 'Chat with us below'}</T>
      </Card>
      <Button title="Edit details" kind="soft" icon="create-outline" onPress={onEdit} style={{ alignSelf: 'stretch' }} />
      <Button title="Chat with support" kind="ghost" icon="chatbubbles-outline" onPress={() => router.push('/support')} />
      <Button title="Log out" kind="ghost" onPress={logout} />
    </View>
  );
}

export default function Onboarding() {
  const { me } = useAuth();
  const { theme } = useConfig();
  const [editing, setEditing] = useState(!me?.business_name);
  if (!editing && me?.business_name) {
    return <Screen><Waiting onEdit={() => setEditing(true)} /></Screen>;
  }
  return (
    <Screen>
      <Header title={me?.business_name ? 'Your store details' : 'Set up your store'} subtitle="Takes 2 minutes" back={false} />
      <View style={{ height: 4, backgroundColor: theme.line }}><View style={{ height: 4, width: '50%', backgroundColor: theme.primary }} /></View>
      <ProfileForm submitLabel={me?.status === 'rejected' ? 'Submit again' : 'Submit for approval'} onSaved={() => setEditing(false)} />
    </Screen>
  );
}

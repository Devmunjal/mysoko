import { router } from 'expo-router';
import { View } from 'react-native';
import { BillingView } from '../components/BillingView';
import { Button, Header, Screen } from '../components/ui';
import { useAuth } from '../lib/auth';

// Shown instead of the dashboard while a Pro-plan partner is blocked for an unpaid monthly fee.
export default function Dues() {
  const { logout } = useAuth();
  return (
    <Screen>
      <Header title="Plan & billing" back={false} />
      <BillingView blocked />
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8, paddingBottom: 24 }}>
        <Button small kind="ghost" icon="chatbubbles-outline" title="Support" onPress={() => router.push('/support')} />
        <Button small kind="ghost" title="Log out" onPress={logout} />
      </View>
    </Screen>
  );
}

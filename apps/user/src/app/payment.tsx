import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Button, T } from '../components/ui';
import { useConfig } from '../lib/config';
import { waitForPayment, type PayResult } from '../lib/pay';

// Deep link target: mysoko://payment?pid=..&status=.. (Razorpay redirect in store builds).
export default function Payment() {
  const { pid } = useLocalSearchParams<{ pid?: string; status?: string }>();
  const { theme } = useConfig();
  const [res, setRes] = useState<PayResult | null>(null);
  useEffect(() => { if (pid) waitForPayment(Number(pid)).then(setRes); else setRes('pending'); }, [pid]);

  return (
    <View style={{ flex: 1, backgroundColor: theme.background, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 14 }}>
      {!res ? <><ActivityIndicator size="large" color={theme.primary} /><T muted>Confirming payment…</T></> : (
        <>
          <Animated.Text style={{ fontSize: 80 }}>{res === 'paid' ? '✅' : res === 'failed' ? '❌' : '⏳'}</Animated.Text>
          <Animated.View><T v="h1" center>{res === 'paid' ? 'Payment successful' : res === 'failed' ? 'Payment failed' : 'Payment pending'}</T></Animated.View>
          <T muted center>{res === 'paid' ? 'Thank you! Your kitchen has your order.' : res === 'failed' ? 'No money was taken. Please try again.' : 'We’ll update your order as soon as the bank confirms.'}</T>
          <Button title="Go to my orders" onPress={() => router.replace('/orders')} style={{ alignSelf: 'stretch' }} />
        </>
      )}
    </View>
  );
}

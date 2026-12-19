import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { FadeOut } from 'react-native-reanimated';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { T, ToastProvider } from '../components/ui';
import { AuthProvider, useAuth } from '../lib/auth';
import { ConfigProvider, useConfig } from '../lib/config';

function Splash() {
  const { config, theme } = useConfig();
  return (
    <Animated.View exiting={FadeOut.duration(250)} style={{ position: 'absolute', inset: 0, zIndex: 10 }}>
      <LinearGradient colors={[theme.primary, theme.accent]} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
        {config.splashUrl ? <Image source={{ uri: config.splashUrl }} style={{ position: 'absolute', inset: 0 }} contentFit="cover" /> : null}
        <View>
          <View style={{ width: 96, height: 96, borderRadius: 30, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 20, elevation: 10 }}>
            {config.logoUrl ? <Image source={{ uri: config.logoUrl }} style={{ width: 96, height: 96 }} /> : <T v="hero" color={theme.primary}>🍲</T>}
          </View>
        </View>
        <Animated.View style={{ alignItems: 'center' }}>
          <T v="hero" color="#fff">{config.appName}</T>
          <T color="#fffd">{config.tagline}</T>
        </Animated.View>
      </LinearGradient>
    </Animated.View>
  );
}

function Maintenance() {
  const { config, theme } = useConfig();
  return (
    <View style={{ flex: 1, backgroundColor: theme.background, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 10 }}>
      <Animated.Text style={{ fontSize: 72 }}>🛠️</Animated.Text>
      <T v="h1" center>{config.appName}</T>
      <T muted center>{config.maintenance?.message}</T>
    </View>
  );
}

function RootNav() {
  const { loaded, config, theme } = useConfig();
  const { me } = useAuth();
  const duesBlocked = !!me && me.status === 'blocked' && me.blocked_for_dues;
  const live = !!me && me.status === 'approved' && !!me.business_name;
  const [minSplash, setMinSplash] = useState(true);
  useEffect(() => { const t = setTimeout(() => setMinSplash(false), 1200); return () => clearTimeout(t); }, []);
  const ready = loaded && me !== undefined && !minSplash;

  if (ready && config.maintenance?.enabled) return <Maintenance />;
  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <StatusBar style={theme.isDark ? 'light' : 'dark'} />
      {me !== undefined && (
        <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right', contentStyle: { backgroundColor: theme.background } }}>
          <Stack.Protected guard={!me}>
            <Stack.Screen name="login" options={{ animation: 'fade' }} />
          </Stack.Protected>
          {/* Dues-blocked: only the billing screen (and support) so they can pay and get unblocked. */}
          <Stack.Protected guard={!!me && duesBlocked}>
            <Stack.Screen name="dues" options={{ animation: 'fade' }} />
          </Stack.Protected>
          {/* Not approved yet (or profile not filled): onboarding / waiting screen. */}
          <Stack.Protected guard={!!me && !duesBlocked && !live}>
            <Stack.Screen name="onboarding" options={{ animation: 'fade' }} />
          </Stack.Protected>
          <Stack.Protected guard={!!me && !duesBlocked && live}>
            <Stack.Screen name="(tabs)" options={{ animation: 'fade' }} />
            <Stack.Screen name="profile" />
            <Stack.Screen name="billing" />
            <Stack.Screen name="menu-item/[id]" options={{ presentation: 'modal' }} />
          </Stack.Protected>
          <Stack.Protected guard={!!me}>
            <Stack.Screen name="payment" options={{ presentation: 'modal' }} />
            <Stack.Screen name="support/index" />
            <Stack.Screen name="support/[id]" />
          </Stack.Protected>
        </Stack>
      )}
      {!ready && <Splash />}
    </View>
  );
}

export default function Root() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ConfigProvider>
          <AuthProvider>
            <ToastProvider>
              <RootNav />
            </ToastProvider>
          </AuthProvider>
        </ConfigProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

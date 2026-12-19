import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Ionicons, T, useToast } from '../components/ui';
import { api, APP } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useConfig } from '../lib/config';

const LOGO = APP === 'rider' ? '🛵' : APP === 'partner' ? '🧑‍🍳' : '🍲';

export default function Login() {
  const { config, theme } = useConfig();
  const { login } = useAuth();
  const toast = useToast();
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [timer, setTimer] = useState(0);
  const otpRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const shake = useSharedValue(0);
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.value }] }));

  useEffect(() => { if (timer > 0) { const t = setTimeout(() => setTimer(timer - 1), 1000); return () => clearTimeout(t); } }, [timer]);

  const send = async () => {
    setBusy(true);
    try {
      await api('/auth/otp/send', { body: { phone, app: APP } });
      setStep('otp'); setTimer(30); setCode('');
      setTimeout(() => otpRef.current?.focus(), 400);
    } catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const verify = async (c: string) => {
    setBusy(true);
    try { await login(phone, c); } catch (e: any) {
      toast(e.message, 'err');
      shake.value = withSequence(withTiming(10, { duration: 50 }), withTiming(-10, { duration: 50 }), withTiming(6, { duration: 50 }), withTiming(0, { duration: 60 }));
      setCode('');
    } finally { setBusy(false); }
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.background }}>
      <LinearGradient colors={[theme.primary, theme.accent]} style={{ height: 320, borderBottomLeftRadius: 40, borderBottomRightRadius: 40 }}>
        <SafeAreaView edges={['top']} style={{ flex: 1 }}>
          <Animated.View style={{ position: 'absolute', bottom: 36, left: 24, right: 24 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 }}>
              <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: '#fff', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
                {config.logoUrl ? <Image source={{ uri: config.logoUrl }} style={{ width: 44, height: 44 }} /> : <Text style={{ fontSize: 22 }}>{LOGO}</Text>}
              </View>
              <T v="h1" color="#fff">{config.appName}</T>
            </View>
            <T color="#fffe">{config.tagline}</T>
          </Animated.View>
        </SafeAreaView>
      </LinearGradient>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, padding: 24 }}>
        {step === 'phone' ? (
          <Animated.View key="phone" style={{ gap: 16 }}>
            <T v="h1">Login or sign up</T>
            <T muted>{APP === 'user' ? 'Your mobile number is your My Soko account.' : APP === 'rider' ? 'New rider? Enter your number to join the delivery team.' : 'New here? Enter your number to register your store.'}</T>
            <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: theme.surface, borderRadius: theme.radius - 4, borderWidth: 1.5, borderColor: phone.length === 10 ? theme.primary : theme.line, paddingHorizontal: 16 }}>
              <Text style={{ fontSize: 18, fontWeight: '700', color: theme.text, marginRight: 8 }}>🇮🇳 +91</Text>
              <TextInput value={phone} onChangeText={(v) => setPhone(v.replace(/\D/g, '').slice(0, 10))} keyboardType="number-pad" autoFocus placeholder="98765 43210" placeholderTextColor={theme.muted} maxLength={10}
                style={{ flex: 1, fontSize: 20, letterSpacing: 1.5, paddingVertical: 16, color: theme.text, fontWeight: '600' }} />
              {phone.length === 10 && <Animated.View><Ionicons name="checkmark-circle" size={22} color={theme.success} /></Animated.View>}
            </View>
            <Button title="Get OTP" icon="arrow-forward" disabled={phone.length !== 10} loading={busy} onPress={send} />
            <T v="tiny" muted center>By continuing you agree to our Terms & Privacy Policy</T>
          </Animated.View>
        ) : (
          <Animated.View key="otp" style={{ gap: 16 }}>
            <Pressable onPress={() => setStep('phone')} hitSlop={10} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Ionicons name="chevron-back" size={18} color={theme.primary} /><Text style={{ color: theme.primary, fontWeight: '700' }}>+91 {phone}</Text>
            </Pressable>
            <T v="h1">Enter the 6-digit OTP</T>
            <Pressable onPress={() => otpRef.current?.focus()}>
              <Animated.View style={[{ flexDirection: 'row', gap: 10, justifyContent: 'space-between' }, shakeStyle]}>
                {Array.from({ length: 6 }).map((_, i) => {
                  const filled = !!code[i];
                  const active = i === code.length;
                  return (
                    <Animated.View key={i} style={{ flex: 1, height: 58, borderRadius: 14, borderWidth: 2, borderColor: active ? theme.primary : filled ? theme.text : theme.line, backgroundColor: theme.surface, alignItems: 'center', justifyContent: 'center' }}>
                      {filled && <Animated.Text style={{ fontSize: 24, fontWeight: '800', color: theme.text }}>{code[i]}</Animated.Text>}
                    </Animated.View>
                  );
                })}
              </Animated.View>
            </Pressable>
            <TextInput ref={otpRef} value={code} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="sms-otp" maxLength={6} style={{ position: 'absolute', opacity: 0, height: 1 }}
              onChangeText={(v) => { const c = v.replace(/\D/g, '').slice(0, 6); setCode(c); if (c.length === 6) verify(c); }} />
            <Button title="Verify & continue" loading={busy} disabled={code.length !== 6} onPress={() => verify(code)} />
            <Pressable disabled={timer > 0} onPress={send} style={{ alignSelf: 'center' }}>
              <T v="small" color={timer > 0 ? theme.muted : theme.primary} bold>{timer > 0 ? `Resend OTP in ${timer}s` : 'Resend OTP'}</T>
            </Pressable>
          </Animated.View>
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

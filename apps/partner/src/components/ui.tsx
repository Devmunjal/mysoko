import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type PressableProps, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, interpolate, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, withAlpha } from '../lib/config';

export type IconName = keyof typeof Ionicons.glyphMap;
export { Ionicons };

// ---------- text ----------
type Variant = 'hero' | 'h1' | 'h2' | 'h3' | 'body' | 'small' | 'tiny';
const SIZES: Record<Variant, [number, TextStyle['fontWeight']]> = { hero: [30, '800'], h1: [24, '800'], h2: [19, '800'], h3: [16, '700'], body: [15, '400'], small: [13, '500'], tiny: [11, '600'] };
export function T({ v = 'body', muted, color, bold, center, style, children, numberOfLines }: { v?: Variant; muted?: boolean; color?: string; bold?: boolean; center?: boolean; style?: StyleProp<TextStyle>; children: ReactNode; numberOfLines?: number }) {
  const t = useTheme();
  const [size, weight] = SIZES[v];
  return (
    <Text numberOfLines={numberOfLines} style={[{ fontSize: t.fs(size), fontWeight: bold ? '700' : weight, color: color ?? (muted ? t.muted : t.text), letterSpacing: size >= 19 ? -0.4 : 0, textAlign: center ? 'center' : undefined }, style]}>
      {children}
    </Text>
  );
}

// ---------- pressable with a subtle press-down ----------
const APressable = Animated.createAnimatedComponent(Pressable);
export function Pressy({ children, style, onPress, haptic = true, scaleTo = 0.98, disabled, ...rest }: PressableProps & { style?: StyleProp<ViewStyle>; haptic?: boolean; scaleTo?: number; children?: ReactNode }) {
  const s = useSharedValue(1);
  const a = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return (
    <APressable
      {...rest}
      disabled={disabled}
      onPressIn={() => { s.value = withTiming(scaleTo, { duration: 90, easing: Easing.out(Easing.quad) }); }}
      onPressOut={() => { s.value = withTiming(1, { duration: 140, easing: Easing.out(Easing.quad) }); }}
      onPress={(e) => { if (haptic) Haptics.selectionAsync().catch(() => {}); onPress?.(e); }}
      style={[style, a]}
    >
      {children}
    </APressable>
  );
}

export function Button({ title, onPress, kind = 'primary', loading, disabled, icon, style, small }: { title: string; onPress?: () => void; kind?: 'primary' | 'outline' | 'ghost' | 'danger' | 'soft'; loading?: boolean; disabled?: boolean; icon?: IconName; style?: StyleProp<ViewStyle>; small?: boolean }) {
  const t = useTheme();
  const bg = kind === 'primary' ? t.primary : kind === 'danger' ? t.danger : kind === 'soft' ? t.soft : 'transparent';
  const fg = kind === 'primary' || kind === 'danger' ? '#fff' : kind === 'outline' ? t.text : t.primary;
  return (
    <Pressy onPress={onPress} disabled={disabled || loading}
      style={[{ backgroundColor: bg, borderRadius: t.radius - 4, paddingVertical: small ? 9 : 15, paddingHorizontal: small ? 14 : 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: disabled ? 0.5 : 1, borderWidth: kind === 'outline' ? 1.5 : 0, borderColor: t.line },
        kind === 'primary' && { shadowColor: t.primary, shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 4 }, style]}>
      {loading ? <ActivityIndicator color={fg} /> : <>{icon && <Ionicons name={icon} size={small ? 16 : 18} color={fg} />}<Text style={{ color: fg, fontWeight: '700', fontSize: t.fs(small ? 14 : 16) }}>{title}</Text></>}
    </Pressy>
  );
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  const t = useTheme();
  const st = [{ backgroundColor: t.surface, borderRadius: t.radius, padding: 14, shadowColor: '#000', shadowOpacity: t.isDark ? 0 : 0.06, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, elevation: 2 }, style];
  return onPress ? <Pressy onPress={onPress} style={st} scaleTo={0.98}>{children}</Pressy> : <View style={st}>{children}</View>;
}

export function Chip({ label, active, onPress, icon }: { label: string; active?: boolean; onPress?: () => void; icon?: IconName }) {
  const t = useTheme();
  return (
    <Pressy onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 99, backgroundColor: active ? t.primary : t.surface, borderWidth: 1, borderColor: active ? t.primary : t.line }}>
      {icon && <Ionicons name={icon} size={14} color={active ? '#fff' : t.text} />}
      <Text style={{ color: active ? '#fff' : t.text, fontWeight: '600', fontSize: t.fs(13) }}>{label}</Text>
    </Pressy>
  );
}

export function Badge({ label, color, bg }: { label: string; color?: string; bg?: string }) {
  const t = useTheme();
  return <View style={{ alignSelf: 'flex-start', backgroundColor: bg ?? t.soft, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 }}><Text style={{ color: color ?? t.primary, fontWeight: '700', fontSize: t.fs(11) }}>{label}</Text></View>;
}

export function Input(props: TextInputProps & { icon?: IconName; label?: string }) {
  const t = useTheme();
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      {props.label && <T v="small" style={{ fontWeight: '600' }}>{props.label}</T>}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: t.surface, borderRadius: t.radius - 6, borderWidth: 1.5, borderColor: focus ? t.primary : t.line, paddingHorizontal: 14 }}>
        {props.icon && <Ionicons name={props.icon} size={18} color={t.muted} />}
        <TextInput placeholderTextColor={t.muted} {...props} onFocus={(e) => { setFocus(true); props.onFocus?.(e); }} onBlur={(e) => { setFocus(false); props.onBlur?.(e); }}
          style={[{ flex: 1, paddingVertical: 13, fontSize: t.fs(15), color: t.text }, props.style]} />
      </View>
    </View>
  );
}

// ---------- skeleton shimmer ----------
export function Skeleton({ w, h, r, style }: { w?: number | `${number}%`; h: number; r?: number; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const p = useSharedValue(0);
  useEffect(() => { p.value = withRepeat(withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.ease) }), -1, true); }, []);
  const a = useAnimatedStyle(() => ({ opacity: interpolate(p.value, [0, 1], [0.45, 1]) }));
  return <Animated.View style={[{ width: w ?? '100%', height: h, borderRadius: r ?? t.radius - 6, backgroundColor: withAlpha(t.text, 0.08) }, a, style]} />;
}

// ---------- food image with graceful fallback ----------
const EMOJI = ['🍛', '🍕', '🥟', '🥞', '🍜', '🥗', '🍲', '🌯', '🍱', '🧆', '🥘', '🍳'];
const GRADS = [['#FFB199', '#FF6B35'], ['#FFE29F', '#FFA99F'], ['#A1FFCE', '#2EC4B6'], ['#FBD786', '#F7797D'], ['#C6FFDD', '#7BC67B'], ['#FDC830', '#F37335']];
export function FoodImage({ uri, seed = 0, size, w, h, r, emoji, style }: { uri?: string; seed?: number; size?: number; w?: number | `${number}%`; h?: number; r?: number; emoji?: string; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const W = w ?? size ?? 72, H = h ?? size ?? 72;
  const rad = r ?? t.radius - 4;
  if (uri) return <Image source={{ uri }} style={[{ width: W, height: H, borderRadius: rad }, style as any]} contentFit="cover" transition={250} />;
  // No photo yet: one calm, consistent placeholder (soft brand tint + dish emoji), not a different colour per item.
  return (
    <View style={[{ width: W, height: H, borderRadius: rad, alignItems: 'center', justifyContent: 'center', backgroundColor: t.soft }, style]}>
      <Text style={{ fontSize: Math.min(typeof H === 'number' ? H : 72, 120) * 0.4 }}>{emoji ?? EMOJI[seed % EMOJI.length]}</Text>
    </View>
  );
}

export function VegDot({ veg }: { veg: boolean }) {
  const c = veg ? '#2BB673' : '#E63946';
  return <View style={{ width: 14, height: 14, borderWidth: 1.5, borderColor: c, borderRadius: 3, alignItems: 'center', justifyContent: 'center' }}><View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c }} /></View>;
}

// ---------- qty stepper ----------
export function Stepper({ qty, onAdd, onRemove, compact }: { qty: number; onAdd: () => void; onRemove: () => void; compact?: boolean }) {
  const t = useTheme();
  const h = compact ? 32 : 36;
  if (!qty) {
    return (
      <Pressy onPress={onAdd} style={{ height: h, minWidth: 84, borderRadius: 10, borderWidth: 1.5, borderColor: t.primary, backgroundColor: t.surface, alignItems: 'center', justifyContent: 'center', shadowColor: t.primary, shadowOpacity: 0.15, shadowRadius: 8, elevation: 2 }}>
        <Text style={{ color: t.primary, fontWeight: '800', fontSize: t.fs(14) }}>ADD</Text>
      </Pressy>
    );
  }
  return (
    <Animated.View style={{ height: h, minWidth: 84, borderRadius: 10, backgroundColor: t.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <Pressy onPress={onRemove} style={{ paddingHorizontal: 10, height: h, justifyContent: 'center' }}><Ionicons name="remove" size={16} color="#fff" /></Pressy>
      <Animated.Text key={qty} style={{ color: '#fff', fontWeight: '800', fontSize: t.fs(14) }}>{qty}</Animated.Text>
      <Pressy onPress={onAdd} style={{ paddingHorizontal: 10, height: h, justifyContent: 'center' }}><Ionicons name="add" size={16} color="#fff" /></Pressy>
    </Animated.View>
  );
}

// ---------- layout ----------
export function Screen({ children, style, edges = ['top'] }: { children: ReactNode; style?: StyleProp<ViewStyle>; edges?: ('top' | 'bottom')[] }) {
  const t = useTheme();
  return <SafeAreaView edges={edges} style={[{ flex: 1, backgroundColor: t.background }, style]}>{children}</SafeAreaView>;
}

export function Header({ title, subtitle, right, back = true }: { title: string; subtitle?: string; right?: ReactNode; back?: boolean }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 10 }}>
      {back && (
        <Pressy onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: t.surface, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="chevron-back" size={22} color={t.text} />
        </Pressy>
      )}
      <View style={{ flex: 1 }}>
        <T v="h2" numberOfLines={1}>{title}</T>
        {subtitle && <T v="small" muted numberOfLines={1}>{subtitle}</T>}
      </View>
      {right}
    </View>
  );
}

export function Empty({ emoji, title, sub, action }: { emoji: string; title: string; sub?: string; action?: ReactNode }) {
  return (
    <Animated.View style={{ alignItems: 'center', padding: 40, gap: 8 }}>
      <Animated.Text style={{ fontSize: 64 }}>{emoji}</Animated.Text>
      <T v="h3" center>{title}</T>
      {sub && <T muted center>{sub}</T>}
      {action && <View style={{ marginTop: 12 }}>{action}</View>}
    </Animated.View>
  );
}

export function Section({ title, action, onAction, children, index = 0 }: { title: string; action?: string; onAction?: () => void; children: ReactNode; index?: number }) {
  const t = useTheme();
  return (
    <Animated.View style={{ marginTop: 22 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, marginBottom: 12 }}>
        <T v="h2" style={{ flex: 1 }}>{title}</T>
        {action && <Pressable onPress={onAction} hitSlop={10}><Text style={{ color: t.primary, fontWeight: '700', fontSize: t.fs(13) }}>{action} ›</Text></Pressable>}
      </View>
      {children}
    </Animated.View>
  );
}

export const S = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center' }, between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' } });

// ---------- toast ----------
const ToastCtx = createContext<(msg: string, kind?: 'ok' | 'err') => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ id: number; msg: string; kind: 'ok' | 'err' } | null>(null);
  const insets = useSafeAreaInsets();
  const show = useCallback((msg: string, kind: 'ok' | 'err' = 'ok') => {
    const id = Date.now();
    setToast({ id, msg, kind });
    if (kind === 'err') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    setTimeout(() => setToast((x) => (x?.id === id ? null : x)), 2600);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {toast && (
        <Animated.View key={toast.id} entering={FadeIn.duration(180)} exiting={FadeOut.duration(150)} pointerEvents="none"
          style={{ position: 'absolute', top: insets.top + 8, left: 16, right: 16, backgroundColor: toast.kind === 'err' ? '#E63946' : '#1F1A17', borderRadius: 16, padding: 14, flexDirection: 'row', gap: 10, alignItems: 'center', shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 20, elevation: 10 }}>
          <Ionicons name={toast.kind === 'err' ? 'alert-circle' : 'checkmark-circle'} size={20} color="#fff" />
          <Text style={{ color: '#fff', fontWeight: '600', flex: 1 }}>{toast.msg}</Text>
        </Animated.View>
      )}
    </ToastCtx.Provider>
  );
}

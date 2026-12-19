import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import Animated, { Easing, cancelAnimation, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Ionicons, Pressy, T } from '../../components/ui';
import { api } from '../../lib/api';

const DURATION = 5000;

function Bar({ state, progress }: { state: 'done' | 'active' | 'todo'; progress: any }) {
  const a = useAnimatedStyle(() => ({ width: `${(state === 'done' ? 1 : state === 'active' ? progress.value : 0) * 100}%` }));
  return <View style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: '#fff5', overflow: 'hidden' }}><Animated.View style={[{ height: 3, backgroundColor: '#fff' }, a]} /></View>;
}

export default function Story() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const [stories, setStories] = useState<any[]>([]);
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const progress = useSharedValue(0);

  useEffect(() => {
    api('/stories').then((all: any[]) => { setStories(all); setI(Math.max(0, all.findIndex((s) => String(s.id) === id))); }).catch(() => router.back());
  }, [id]);

  const next = () => setI((x) => { if (x + 1 >= stories.length) { router.back(); return x; } return x + 1; });
  const prev = () => setI((x) => Math.max(0, x - 1));

  useEffect(() => {
    if (!stories.length) return;
    progress.value = 0;
    progress.value = withTiming(1, { duration: DURATION, easing: Easing.linear }, (fin) => { if (fin) runOnJS(next)(); });
    return () => cancelAnimation(progress);
  }, [i, stories.length]);

  useEffect(() => {
    if (!stories.length) return;
    if (paused) cancelAnimation(progress);
    else progress.value = withTiming(1, { duration: DURATION * (1 - progress.value), easing: Easing.linear }, (fin) => { if (fin) runOnJS(next)(); });
  }, [paused]);

  const s = stories[i];
  if (!s) return <View style={{ flex: 1, backgroundColor: '#000' }} />;
  const open = (path: string) => { router.back(); setTimeout(() => router.push(path as any), 50); };

  return (
    <View style={{ flex: 1, backgroundColor: s.bg_color || '#000' }}>
      <Animated.View key={s.id} style={{ position: 'absolute', inset: 0 }}>
        {s.media_url && s.media_type === 'image'
          ? <Image source={{ uri: s.media_url }} style={{ flex: 1 }} contentFit="cover" />
          : <LinearGradient colors={[s.bg_color || '#FF6B35', '#000']} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <Animated.Text style={{ fontSize: 110 }}>{s.recipe_id ? '🍲' : s.partner_id ? '🛍️' : '✨'}</Animated.Text>
            </LinearGradient>}
        <LinearGradient colors={['#0009', 'transparent', 'transparent', '#000c']} locations={[0, 0.2, 0.6, 1]} style={{ position: 'absolute', inset: 0 }} />
      </Animated.View>

      {/* left third = previous, rest = next, long press = pause */}
      <View style={{ position: 'absolute', inset: 0, flexDirection: 'row' }}>
        <Pressable style={{ flex: 1 }} onPress={prev} onLongPress={() => setPaused(true)} onPressOut={() => setPaused(false)} delayLongPress={200} />
        <Pressable style={{ flex: 2 }} onPress={next} onLongPress={() => setPaused(true)} onPressOut={() => setPaused(false)} delayLongPress={200} />
      </View>

      <View style={{ position: 'absolute', top: insets.top + 8, left: 12, right: 12, gap: 12 }} pointerEvents="box-none">
        <View style={{ flexDirection: 'row', gap: 4 }}>{stories.map((x, k) => <Bar key={x.id} state={k < i ? 'done' : k === i ? 'active' : 'todo'} progress={progress} />)}</View>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <T v="h3" color="#fff" style={{ flex: 1 }}>{s.title}</T>
          <Pressy onPress={() => router.back()} style={{ padding: 6 }}><Ionicons name="close" size={26} color="#fff" /></Pressy>
        </View>
      </View>

      <View style={{ position: 'absolute', left: 20, right: 20, bottom: insets.bottom + 24, gap: 16 }} pointerEvents="box-none">
        <Animated.View key={'c' + s.id}><T v="h1" color="#fff">{s.caption}</T></Animated.View>
        {s.recipe_id ? <Button icon="book" title="Recipe dekho" onPress={() => open(`/recipe/${s.recipe_id}`)} /> : null}
        {s.partner_id ? <Button icon="storefront" title="Order now" onPress={() => open(`/store/${s.partner_id}`)} /> : null}
      </View>
    </View>
  );
}

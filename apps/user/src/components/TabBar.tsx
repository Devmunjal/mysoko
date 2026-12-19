import { Tabs } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useConfig } from '../lib/config';
import { Ionicons, Pressy, type IconName } from './ui';

export type TabIcons = Record<string, [IconName, IconName, string]>;
type BottomTabBarProps = Parameters<NonNullable<React.ComponentProps<typeof Tabs>['tabBar']>>[0];

function TabIcon({ focused, name, color, icons }: { focused: boolean; name: string; color: string; icons: TabIcons }) {
  return <Ionicons name={icons[name]?.[focused ? 1 : 0] ?? 'ellipse'} size={22} color={color} />;
}

/** Floating tab bar with a sliding highlight; optional red count badges per tab. */
export function AnimatedTabBar({ state, emitter, navigateToTab, descriptors, icons, badges = {} }: BottomTabBarProps & { icons: TabIcons; badges?: Record<string, number> }) {
  const { theme } = useConfig();
  const insets = useSafeAreaInsets();
  const [w, setW] = useState(0);
  const routes = state.routes.filter((r) => (descriptors[r.key].options as any).href !== null);
  const tabW = w / Math.max(routes.length, 1);
  const activeIndex = Math.max(0, routes.findIndex((r) => r.key === state.routes[state.index].key));
  const x = useSharedValue(0);
  useEffect(() => { x.value = withTiming(activeIndex * tabW, { duration: 220, easing: Easing.out(Easing.cubic) }); }, [activeIndex, tabW]);
  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  return (
    <View style={{ position: 'absolute', left: 14, right: 14, bottom: Math.max(insets.bottom, 12), backgroundColor: theme.surface, borderRadius: 26, height: 66, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 24, shadowOffset: { width: 0, height: 8 }, elevation: 12 }}
      onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 && (
        <Animated.View style={[{ position: 'absolute', top: 8, left: 0, width: tabW, height: 50, alignItems: 'center' }, pill]}>
          <View style={{ width: tabW - 14, height: 50, borderRadius: 18, backgroundColor: theme.soft }} />
        </Animated.View>
      )}
      <View style={{ flexDirection: 'row', flex: 1 }}>
        {routes.map((r) => {
          const focused = state.routes[state.index].key === r.key;
          const color = focused ? theme.primary : theme.muted;
          return (
            <Pressy key={r.key} scaleTo={0.9} onPress={() => { const e = emitter.emit({ type: 'tabPress', target: r.key, canPreventDefault: true }); if (!focused && !e.defaultPrevented) navigateToTab(r.key); }}
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2 }}>
              <View>
                <TabIcon focused={focused} name={r.name} color={color} icons={icons} />
                {badges[r.name] ? <Animated.View style={{ position: 'absolute', top: -4, right: -10, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: theme.danger, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}><Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>{badges[r.name]}</Text></Animated.View> : null}
              </View>
              <Text style={{ fontSize: 11, fontWeight: focused ? '800' : '600', color }}>{icons[r.name]?.[2]}</Text>
            </Pressy>
          );
        })}
      </View>
    </View>
  );
}


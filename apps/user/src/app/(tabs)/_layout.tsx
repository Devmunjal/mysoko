import { Tabs } from 'expo-router';
import { AnimatedTabBar, type TabIcons } from '../../components/TabBar';
import { useConfig } from '../../lib/config';

const ICONS: TabIcons = {
  index: ['home-outline', 'home', 'Home'],
  tiffin: ['calendar-outline', 'calendar', 'Tiffin'],
  recipes: ['book-outline', 'book', 'Recipes'],
  orders: ['receipt-outline', 'receipt', 'Orders'],
  account: ['person-outline', 'person', 'Me'],
};

export default function TabsLayout() {
  const { config } = useConfig();
  return (
    <Tabs tabBar={(p) => <AnimatedTabBar {...p} icons={ICONS} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="tiffin" options={{ href: config.features.tiffin ? undefined : null }} />
      <Tabs.Screen name="recipes" options={{ href: config.features.recipes ? undefined : null }} />
      <Tabs.Screen name="orders" />
      <Tabs.Screen name="account" />
    </Tabs>
  );
}

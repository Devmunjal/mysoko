import { Tabs } from 'expo-router';
import { useEffect, useState } from 'react';
import { AnimatedTabBar, type TabIcons } from '../../components/TabBar';
import { api } from '../../lib/api';
import { useConfig } from '../../lib/config';

const ICONS: TabIcons = {
  index: ['flame-outline', 'flame', 'Orders'],
  menu: ['restaurant-outline', 'restaurant', 'Menu'],
  tiffin: ['calendar-outline', 'calendar', 'Tiffin'],
  account: ['storefront-outline', 'storefront', 'Store'],
};

export default function TabsLayout() {
  const { config } = useConfig();
  const [pending, setPending] = useState(0);
  useEffect(() => {
    const load = () => api('/partner/stats').then((s) => setPending(s.pendingOrders)).catch(() => {});
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, []);
  return (
    <Tabs tabBar={(p) => <AnimatedTabBar {...p} icons={ICONS} badges={{ index: pending }} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="menu" />
      <Tabs.Screen name="tiffin" options={{ href: config.features.tiffin === false ? null : undefined }} />
      <Tabs.Screen name="account" />
    </Tabs>
  );
}

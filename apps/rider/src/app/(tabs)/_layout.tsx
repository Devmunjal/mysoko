import { Tabs } from 'expo-router';
import { AnimatedTabBar, type TabIcons } from '../../components/TabBar';

const ICONS: TabIcons = {
  index: ['navigate-outline', 'navigate', 'Deliver'],
  earnings: ['wallet-outline', 'wallet', 'Earnings'],
  history: ['time-outline', 'time', 'History'],
  account: ['person-outline', 'person', 'Me'],
};

export default function TabsLayout() {
  return (
    <Tabs tabBar={(p) => <AnimatedTabBar {...p} icons={ICONS} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="earnings" />
      <Tabs.Screen name="history" />
      <Tabs.Screen name="account" />
    </Tabs>
  );
}

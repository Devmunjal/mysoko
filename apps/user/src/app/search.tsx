import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, ScrollView, View } from 'react-native';
import { PartnerCard } from '../components/cards';
import { Chip, Empty, Header, Input, Screen, Skeleton } from '../components/ui';
import { api } from '../lib/api';
import { useConfig } from '../lib/config';

const TYPES = [
  { key: '', label: 'All' },
  { key: 'restaurant', label: '🍽️ Restaurants' },
  { key: 'home_kitchen', label: '🏠 Home kitchens' },
  { key: 'grocery', label: '🛒 Grocery' },
  { key: 'store', label: '🎁 Stores' },
];

export default function Search() {
  const params = useLocalSearchParams<{ q?: string; type?: string }>();
  const { theme } = useConfig();
  const [q, setQ] = useState(params.q || '');
  const [type, setType] = useState(params.type || '');
  const [rows, setRows] = useState<any[] | null>(null);

  useEffect(() => {
    setRows(null);
    const t = setTimeout(() => {
      api(`/partners?q=${encodeURIComponent(q)}&type=${type}`).then(setRows).catch(() => setRows([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q, type]);

  return (
    <Screen>
      <Header title="Search" />
      <View style={{ paddingHorizontal: 16 }}>
        <Input icon="search" placeholder="Dish, kitchen or store…" value={q} onChangeText={setQ} autoFocus={!params.q} returnKeyType="search" />
      </View>
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, padding: 16 }}>
          {TYPES.map((t) => <Chip key={t.key} label={t.label} active={type === t.key} onPress={() => setType(t.key)} />)}
        </ScrollView>
      </View>
      {rows === null ? (
        <View style={{ padding: 16, gap: 14 }}><Skeleton h={200} /><Skeleton h={200} /></View>
      ) : (
        <FlatList data={rows} keyExtractor={(p) => String(p.id)} contentContainerStyle={{ paddingBottom: 40 }}
          renderItem={({ item, index }) => <PartnerCard p={item} i={index} theme={theme} />}
          ListEmptyComponent={<Empty emoji="🔍" title="Nothing found" sub="Try another dish or kitchen name" />} />
      )}
    </Screen>
  );
}

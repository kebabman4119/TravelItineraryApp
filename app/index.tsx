/**
 * Stage (a) placeholder: proves the seed data loads on a phone.
 * Stage (b) replaces this with trip setup -> taste chips -> swipe deck.
 */
import { useEffect, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';

import { SampleDataBanner } from '../src/components/SampleDataBanner';
import type { Destination } from '../src/core/types';
import { SEED_FILES } from '../src/data/seed';
import { seedDestinationCatalog } from '../src/data/sources';

export default function Home() {
  const [destinations, setDestinations] = useState<Destination[]>([]);

  useEffect(() => {
    seedDestinationCatalog.listDestinations().then(setDestinations);
  }, []);

  return (
    <View style={styles.container}>
      <SampleDataBanner />
      <Text style={styles.title}>Where are you?</Text>
      <FlatList
        data={destinations}
        keyExtractor={(d) => d.id}
        renderItem={({ item }) => {
          const seed = SEED_FILES[item.id];
          return (
            <View style={styles.card}>
              <Text style={styles.name}>
                {item.name}, {item.country}
              </Text>
              <Text style={styles.summary}>{item.summary}</Text>
              <Text style={styles.meta}>
                {seed.attractions.attractions.length} attractions ·{' '}
                {seed.neighborhoods.features.length} neighborhoods
              </Text>
            </View>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 16, backgroundColor: '#fff' },
  title: { fontSize: 24, fontWeight: '700', marginBottom: 12 },
  card: { padding: 16, borderRadius: 12, backgroundColor: '#F3F5F7', marginBottom: 12 },
  name: { fontSize: 18, fontWeight: '600' },
  summary: { marginTop: 4, color: '#333' },
  meta: { marginTop: 8, color: '#666', fontSize: 12 },
});

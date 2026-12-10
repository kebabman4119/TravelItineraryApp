import { StyleSheet, Text, View } from 'react-native';

import { LIVE_DISCLAIMER } from '../data/sources';

/**
 * Data notice: curated seed cities are SAMPLE DATA TO VERIFY; live cities come
 * straight from OpenStreetMap and Wikipedia with no safety sources checked.
 */
export function SampleDataBanner({ live }: { live?: boolean }) {
  return (
    <View style={styles.banner} accessibilityRole="alert">
      <Text style={styles.text}>
        {live ? LIVE_DISCLAIMER : 'Sample data to verify: places, hours and prices are approximate.'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { backgroundColor: '#FFF4CC', padding: 10, borderRadius: 8, marginBottom: 12 },
  text: { color: '#5C4700', fontSize: 13 },
});

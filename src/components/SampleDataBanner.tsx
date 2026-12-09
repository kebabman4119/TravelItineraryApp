import { StyleSheet, Text, View } from 'react-native';

/** Shown wherever seed data is displayed until the data has been verified. */
export function SampleDataBanner() {
  return (
    <View style={styles.banner} accessibilityRole="alert">
      <Text style={styles.text}>
        Sample data to verify: places, hours and prices are approximate.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { backgroundColor: '#FFF4CC', padding: 10, borderRadius: 8, marginBottom: 12 },
  text: { color: '#5C4700', fontSize: 13 },
});

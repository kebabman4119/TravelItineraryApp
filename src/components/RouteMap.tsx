/** Phones (Expo Go): the map page runs inside react-native-webview. */
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

export function RouteMap({ html, height = 320 }: { html: string; height?: number }) {
  return (
    <View style={[styles.box, { height }]}>
      <WebView
        originWhitelist={['*']}
        source={{ html, baseUrl: 'https://localhost/' }}
        style={styles.web}
        javaScriptEnabled
        domStorageEnabled
        setSupportMultipleWindows={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 14, overflow: 'hidden', backgroundColor: '#F3F5F7' },
  web: { flex: 1, backgroundColor: 'transparent' },
});

/**
 * Phones (Expo Go): the map page runs inside react-native-webview. The page is
 * built once; later route changes are injected, so edits redraw without a reload.
 */
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from './Text';
import { WebView } from 'react-native-webview';

import { buildMapHtml, MAP_PICK_TYPE, MAP_READY_TYPE, type MapData, type MapSource } from '../core/mapHtml';

export function RouteMap({
  data,
  source,
  height = 320,
  onPick,
  title = 'Route map',
}: {
  data: MapData;
  source: MapSource;
  height?: number;
  /** Picker maps: called with a place's id when its pin is tapped. */
  onPick?: (id: string) => void;
  title?: string;
}) {
  const pick = useRef(onPick);
  pick.current = onPick;
  const [html] = useState(() => buildMapHtml(data, source));
  const [loaded, setLoaded] = useState(false);
  // WebView's typings don't declare `ref`, but the component forwards it to the native view.
  const web = useRef<{ injectJavaScript: (js: string) => void } | null>(null);
  const latest = useRef(data);
  latest.current = data;
  const push = () => {
    web.current?.injectJavaScript(`window.__setData && window.__setData(${JSON.stringify(latest.current)}); true;`);
  };

  useEffect(push, [data]);

  return (
    <View style={[styles.box, { height }]}>
      {/* Behind the transparent map page, so it shows while the page and tiles load. */}
      {loaded ? null : <Text style={styles.loading}>Loading map…</Text>}
      <WebView
        {...({ ref: web } as object)}
        originWhitelist={['*']}
        source={{ html, baseUrl: 'https://localhost/' }}
        style={styles.web}
        accessibilityLabel={title}
        javaScriptEnabled
        domStorageEnabled
        cacheEnabled
        cacheMode="LOAD_CACHE_ELSE_NETWORK"
        onLoadEnd={push}
        onMessage={(e) => {
          try {
            const m = JSON.parse(e.nativeEvent.data);
            if (m?.type === MAP_READY_TYPE) setLoaded(true);
            else if (m?.type === MAP_PICK_TYPE && typeof m.id === 'string') pick.current?.(m.id);
          } catch {
            /* not ours */
          }
        }}
        setSupportMultipleWindows={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { position: 'absolute', left: 0, right: 0, top: '45%', textAlign: 'center', color: '#6E6259', fontSize: 14 },
  box: { borderRadius: 18, overflow: 'hidden', backgroundColor: '#F1E9DC', borderWidth: 1, borderColor: '#E7DDD0' },
  web: { flex: 1, backgroundColor: 'transparent' },
});

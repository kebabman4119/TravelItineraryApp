/**
 * Phones (Expo Go): the map page runs inside react-native-webview. The page is
 * built once; later route changes are injected, so edits redraw without a reload.
 */
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { buildMapHtml, type MapData, type MapSource } from '../core/mapHtml';

export function RouteMap({ data, source, height = 320 }: { data: MapData; source: MapSource; height?: number }) {
  const [html] = useState(() => buildMapHtml(data, source));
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
      <WebView
        {...({ ref: web } as object)}
        originWhitelist={['*']}
        source={{ html, baseUrl: 'https://localhost/' }}
        style={styles.web}
        javaScriptEnabled
        domStorageEnabled
        cacheEnabled
        cacheMode="LOAD_CACHE_ELSE_NETWORK"
        onLoadEnd={push}
        setSupportMultipleWindows={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 14, overflow: 'hidden', backgroundColor: '#F3F5F7' },
  web: { flex: 1, backgroundColor: 'transparent' },
});

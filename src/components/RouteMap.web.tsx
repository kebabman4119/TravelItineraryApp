/**
 * Browser: the map page in a sandboxed iframe. The page is built once; later
 * route changes are posted into it, so edits redraw without a reload.
 */
import { createElement, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from './Text';

import { buildMapHtml, MAP_MESSAGE_TYPE, MAP_PICK_TYPE, MAP_READY_TYPE, type MapData, type MapSource } from '../core/mapHtml';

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
  const frame = useRef<HTMLIFrameElement | null>(null);
  const [loaded, setLoaded] = useState(false);
  const latest = useRef(data);
  latest.current = data;
  const post = () => frame.current?.contentWindow?.postMessage({ type: MAP_MESSAGE_TYPE, data: latest.current }, '*');

  useEffect(post, [data]);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      try {
        const m = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
        if (m?.type === MAP_READY_TYPE) setLoaded(true);
        else if (m?.type === MAP_PICK_TYPE && typeof m.id === 'string') pick.current?.(m.id);
      } catch {
        /* not ours */
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  return (
    <View style={[styles.box, { height }]}>
      {/* Behind the transparent map page, so it shows while the page and tiles load. */}
      {loaded ? null : <Text style={styles.loading}>Loading map…</Text>}
      {createElement('iframe', {
        ref: frame,
        srcDoc: html,
        title,
        sandbox: 'allow-scripts allow-popups',
        onLoad: post,
        style: { border: 0, width: '100%', height: '100%' },
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { position: 'absolute', left: 0, right: 0, top: '45%', textAlign: 'center', color: '#6E6259', fontSize: 14 },
  box: { borderRadius: 18, overflow: 'hidden', backgroundColor: '#F1E9DC', borderWidth: 1, borderColor: '#E7DDD0' },
});

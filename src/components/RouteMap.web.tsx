/**
 * Browser: the map page in a sandboxed iframe. The page is built once; later
 * route changes are posted into it, so edits redraw without a reload.
 */
import { createElement, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { buildMapHtml, MAP_MESSAGE_TYPE, type MapData, type MapSource } from '../core/mapHtml';

export function RouteMap({ data, source, height = 320 }: { data: MapData; source: MapSource; height?: number }) {
  const [html] = useState(() => buildMapHtml(data, source));
  const frame = useRef<HTMLIFrameElement | null>(null);
  const latest = useRef(data);
  latest.current = data;
  const post = () => frame.current?.contentWindow?.postMessage({ type: MAP_MESSAGE_TYPE, data: latest.current }, '*');

  useEffect(post, [data]);

  return (
    <View style={[styles.box, { height }]}>
      {createElement('iframe', {
        ref: frame,
        srcDoc: html,
        title: 'Route map',
        sandbox: 'allow-scripts allow-popups',
        onLoad: post,
        style: { border: 0, width: '100%', height: '100%' },
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 14, overflow: 'hidden', backgroundColor: '#F3F5F7' },
});

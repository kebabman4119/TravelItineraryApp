/** Browser: the same map page in a sandboxed iframe. */
import { createElement } from 'react';
import { StyleSheet, View } from 'react-native';

export function RouteMap({ html, height = 320 }: { html: string; height?: number }) {
  return (
    <View style={[styles.box, { height }]}>
      {createElement('iframe', {
        srcDoc: html,
        title: 'Route map',
        sandbox: 'allow-scripts allow-popups',
        style: { border: 0, width: '100%', height: '100%' },
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 14, overflow: 'hidden', backgroundColor: '#F3F5F7' },
});

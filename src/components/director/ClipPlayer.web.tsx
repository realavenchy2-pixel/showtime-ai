import { StyleSheet, View } from 'react-native';

import { color, radius } from '@/theme/tokens';

/** A clip to watch before it goes anywhere: a moment of the call, or an edit out of the shoot. */
export function ClipPlayer({ url, aspect = 9 / 16 }: { url: string; aspect?: number }) {
  return (
    <View style={[styles.box, { aspectRatio: aspect, maxWidth: aspect < 0.7 ? 270 : aspect < 1.1 ? 340 : undefined }]}>
      <video key={url} src={url} controls playsInline style={{ width: '100%', height: '100%', objectFit: 'contain', background: '#000', display: 'block' }} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: '100%', alignSelf: 'center', borderRadius: radius.l, overflow: 'hidden', backgroundColor: color.flat },
});

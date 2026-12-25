import { StyleSheet, View } from 'react-native';

import { color, radius } from '@/theme/tokens';

/** A kept moment of the call, to watch before it goes anywhere. */
export function ClipPlayer({ url }: { url: string }) {
  return (
    <View style={styles.box}>
      <video key={url} src={url} controls playsInline style={{ width: '100%', height: '100%', objectFit: 'contain', background: '#000', display: 'block' }} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: '100%', maxWidth: 270, aspectRatio: 9 / 16, alignSelf: 'center', borderRadius: radius.l, overflow: 'hidden', backgroundColor: color.flat },
});

import { Image } from 'expo-image';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Film } from '@/components/icons';
import type { ShownVideo } from '@/engine/types';
import { color } from '@/theme/tokens';

/** A picture of the video they showed, or a place for one. */
export function ShownStill({ shown, style }: { shown: ShownVideo; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.box, style]}>
      {shown.thumb ? <Image source={{ uri: shown.thumb }} style={StyleSheet.absoluteFill} contentFit="cover" accessibilityLabel={shown.title ?? 'The video you showed'} /> : <Film size={22} color={color.smoke} />}
    </View>
  );
}

const styles = StyleSheet.create({ box: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: color.flat } });

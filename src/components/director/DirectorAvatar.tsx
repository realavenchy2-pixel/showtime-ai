import { Image } from 'expo-image';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { AudioLines, Clapperboard } from '@/components/icons';
import { isLiveOne, useDirector } from '@/live/cast';
import { color } from '@/theme/tokens';

/** The artist's director, small: their face next to everything they say. */
export function DirectorAvatar({ size = 30, style }: { size?: number; style?: StyleProp<ViewStyle> }) {
  const director = useDirector();
  return (
    <View style={[styles.box, { width: size, height: size, borderRadius: size / 2 }, style]} accessibilityLabel={director?.name ?? 'Your director'}>
      {director?.image ? (
        <Image source={{ uri: director.image }} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top center" />
      ) : isLiveOne(director?.id) ? (
        <AudioLines size={Math.round(size * 0.55)} color={color.success} strokeWidth={2.4} />
      ) : (
        <Clapperboard size={Math.round(size * 0.5)} color={color.chalk} strokeWidth={2} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairline },
});

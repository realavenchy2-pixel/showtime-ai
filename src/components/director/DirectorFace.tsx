import { Image } from 'expo-image';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import type { CastMember } from '@/live/client';
import { color } from '@/theme/tokens';

// The phone app shows the director's picture; the live face is on the web app for now.

export function DirectorFace({ style }: { style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.box, style]} />;
}

export function MyCamera({ style }: { style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.box, style]} />;
}

/** A director before the call: their picture. */
export function DirectorLoop({ member, style }: { member?: CastMember; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.box, style]} pointerEvents="none">
      {member?.image ? <Image source={{ uri: member.image }} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top center" /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden', backgroundColor: color.flat },
});

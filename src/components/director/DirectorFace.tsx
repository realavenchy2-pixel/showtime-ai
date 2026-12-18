import { Image } from 'expo-image';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Clapperboard } from '@/components/icons';
import { color } from '@/theme/tokens';

/** The director's face. The phone app shows the still; the live face is on the web app for now. */
export function DirectorFace({ style, image }: { style?: StyleProp<ViewStyle>; image?: string }) {
  return (
    <View style={[styles.box, style]} accessibilityLabel="Your director">
      {image ? <Image source={{ uri: image }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Clapperboard size={22} color={color.smoke} />}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: color.flat },
});

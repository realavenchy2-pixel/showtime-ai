import type { CSSProperties } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { linkOf } from '@/engine/shown';
import type { ShownVideo } from '@/engine/types';
import { color } from '@/theme/tokens';

import { ShownStill } from './ShownStill';

const fill: CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block', border: 0, background: '#000' };

/**
 * The video they showed, playing over and over with its sound off: they're talking over it, and a director who
 * hears it through the speaker would take it for them. A link plays in the player it comes with.
 */
export function ShownPlayer({ shown, clip, style }: { shown: ShownVideo; clip?: string; style?: StyleProp<ViewStyle> }) {
  const link = shown.url && shown.plays !== false ? linkOf(shown.url) : undefined;
  return (
    <View style={[styles.box, style]}>
      {clip ? (
        <video key={clip} src={clip} muted loop autoPlay playsInline style={{ ...fill, objectFit: 'contain' }} aria-label="The video you showed" />
      ) : link?.can ? (
        <iframe
          key={link.id}
          src={`https://www.youtube-nocookie.com/embed/${link.id}?autoplay=1&mute=1&playsinline=1&rel=0&loop=1&playlist=${link.id}`}
          title={shown.title ?? 'The video you showed'}
          allow="autoplay; encrypted-media; picture-in-picture"
          referrerPolicy="strict-origin-when-cross-origin"
          style={fill}
        />
      ) : (
        <ShownStill shown={shown} style={StyleSheet.absoluteFill} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({ box: { overflow: 'hidden', backgroundColor: color.stage } });

import { StyleSheet, View } from 'react-native';

import type { Format } from '@/engine/types';
import { haptic } from '@/lib/haptics';
import { color, radius, space } from '@/theme/tokens';

import { Press } from './Press';
import { T } from './T';

const OPTIONS: { id: Format; title: string; hold: string; posts: string }[] = [
  { id: '9:16', title: 'Vertical', hold: 'Phone upright', posts: 'TikTok, Reels, Shorts' },
  { id: '16:9', title: 'Wide', hold: 'Phone sideways', posts: 'YouTube' },
];

/**
 * What the video is shot in. Asked before anything is planned: where the phone goes, how it's held and
 * how each shot is framed all follow it.
 */
export function FormatPick({ value, onChange, disabled }: { value: Format; onChange: (f: Format) => void; disabled?: boolean }) {
  return (
    <View style={styles.wrap}>
      <T v="heading">What format do you want to shoot in?</T>
      <View style={styles.row} accessibilityRole="radiogroup">
        {OPTIONS.map((o) => {
          const on = value === o.id;
          return (
            <Press
              key={o.id}
              onPress={() => {
                haptic.select();
                onChange(o.id);
              }}
              disabled={disabled}
              style={[styles.option, on && styles.on]}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${o.title}. ${o.hold}. ${o.posts}`}>
              <View style={styles.drawing}>
                <View style={[styles.phone, o.id === '16:9' && styles.side, on && styles.phoneOn]}>
                  <View style={[styles.lens, o.id === '16:9' && styles.lensSide]} />
                </View>
              </View>
              <T v="label">{o.title}</T>
              <T v="caption" c="smoke" style={styles.center}>
                {o.hold}
              </T>
              <T v="caption" c="ash" style={styles.center}>
                {o.posts}
              </T>
            </Press>
          );
        })}
      </View>
      <T v="caption" c="smoke">
        I can resize it to any format after. That crops in around you, so shoot the one you&apos;ll post first.
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.m },
  row: { flexDirection: 'row', gap: space.s },
  option: { flex: 1, alignItems: 'center', gap: 2, padding: space.m, borderRadius: radius.m, borderWidth: 1, borderColor: color.hairline },
  // Picked is white; pink stays on the one thing to do now.
  on: { borderColor: color.chalk, backgroundColor: color.flat },
  drawing: { height: 58, alignItems: 'center', justifyContent: 'center' },
  phone: { width: 27, height: 50, borderRadius: 6, borderWidth: 2, borderColor: color.ash, alignItems: 'center', paddingTop: 4 },
  side: { width: 50, height: 27, paddingTop: 0, alignItems: 'flex-start', justifyContent: 'center', paddingLeft: 4 },
  phoneOn: { borderColor: color.chalk },
  lens: { width: 8, height: 3, borderRadius: 2, backgroundColor: color.smoke },
  lensSide: { width: 3, height: 8 },
  center: { textAlign: 'center' },
});

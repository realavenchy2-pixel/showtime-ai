import { ScrollView, StyleSheet, View } from 'react-native';

import { CAMERA_LOOKS } from '@/engine/cameraLooks';
import type { CameraLookId } from '@/engine/types';
import { color, radius, space } from '@/theme/tokens';

import { Press } from '../Press';
import { T } from '../T';
import { DIAL_STOP, useDial } from './useDial';

const NAME = 104;

/** The camera dial on the viewfinder: just names, because the picture behind it is the preview. */
export function LookDial({ value, onPass, onPick }: { value?: CameraLookId; onPass: (id: CameraLookId) => void; onPick: (id: CameraLookId) => void }) {
  const dial = useDial({ value, stop: NAME, gap: 0, onPass, onPick });
  return (
    <View style={styles.dial} onLayout={dial.onLayout}>
      <View style={styles.mark} />
      <ScrollView {...dial.wheel}>
        {CAMERA_LOOKS.map((l, i) => (
          <View key={l.id} style={DIAL_STOP}>
            <Press onPress={() => dial.choose(i)} style={styles.name} accessibilityRole="radio" accessibilityState={{ selected: l.id === value }} accessibilityLabel={`${l.name}. ${l.feel}`}>
              <T v="label" c={i === dial.middle ? 'chalk' : 'smoke'} numberOfLines={1}>
                {l.name}
              </T>
            </Press>
          </View>
        ))}
      </ScrollView>
      <T v="caption" c="smoke" numberOfLines={1} style={styles.feel} accessibilityLiveRegion="polite">
        {CAMERA_LOOKS[dial.middle].feel}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  dial: { alignSelf: 'stretch', marginTop: space.s, borderRadius: radius.m, backgroundColor: 'rgba(0,0,0,0.74)', overflow: 'hidden', paddingBottom: 6 },
  mark: { alignSelf: 'center', width: 2, height: 6, borderRadius: 1, backgroundColor: color.chalk },
  name: { width: NAME, height: 34, alignItems: 'center', justifyContent: 'center' },
  feel: { textAlign: 'center', paddingHorizontal: space.m },
});

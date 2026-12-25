import { StyleSheet, View } from 'react-native';

import { T } from '@/components/T';
import { Toggle } from '@/components/Toggle';
import { endCall } from '@/live/call';
import { setTalking, useTalking } from '@/live/talking';
import { color, radius, space } from '@/theme/tokens';

/**
 * Talking to the director, on or off. On by default. Off, nothing rings and nothing speaks: they write
 * everything in the chat, and every step works the same by tapping.
 */
export function TalkingSwitch() {
  const on = useTalking();
  return (
    <View style={styles.row}>
      <View style={styles.words}>
        <T v="callout">Talk out loud</T>
        <T v="caption" c="smoke">
          {on ? "Can't talk? Type on the call, or turn this off." : 'Off. Your director types to you instead.'}
        </T>
      </View>
      <Toggle
        value={on}
        label="Talk out loud"
        onChange={(next) => {
          setTalking(next);
          if (!next) endCall();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingHorizontal: space.m, paddingVertical: space.m, borderRadius: radius.m, backgroundColor: color.flat },
  words: { flex: 1, minWidth: 0, gap: 2 },
});

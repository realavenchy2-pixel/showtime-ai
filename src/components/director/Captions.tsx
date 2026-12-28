import { StyleSheet, View } from 'react-native';

import { T } from '@/components/T';
import { firstName } from '@/lib/names';
import { useCall, type CallState } from '@/live/callState';

/** Nobody's words are up: whose turn it is, or why the director can't hear them. */
function between(s: CallState, who: string): string {
  if (s.holding) return `${who}'s listening`;
  if (s.thinking) return '';
  if (s.noMic) return 'Your mic is off for this site. Type, or allow it and call back.';
  if (s.muted) return s.typing ? '' : s.loud ? "It's loud in there, so your mic's off" : 'Your mic is off';
  return s.hearing || s.typing ? '' : `Go ahead, ${who}'s listening`;
}

/** What's being said on the call, a few words at a time. `beside` goes next to the director's face instead of under it. */
export function Captions({ name, beside }: { name: string; beside?: boolean }) {
  const s = useCall();
  const theirs = s.caption?.from === 'director';
  return (
    <View style={beside ? undefined : styles.box} accessibilityLiveRegion="polite">
      <T v={theirs ? 'heading' : 'body'} c={theirs ? 'chalk' : 'smoke'} style={beside ? undefined : styles.center}>
        {s.caption?.text ?? between(s, firstName(name))}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { minHeight: 52, justifyContent: 'flex-end' },
  center: { textAlign: 'center' },
});

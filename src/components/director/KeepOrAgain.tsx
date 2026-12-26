import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { Check, RotateCcw } from '@/components/icons';
import { space } from '@/theme/tokens';

export interface TakeChoice {
  /** What the director said about it. Undefined while they're still watching. */
  verdict?: 'keep' | 'again';
  onKeep: () => void;
  onAgain: () => void;
  /** What keeping it does next, for a screen reader. */
  hint?: string;
}

/**
 * After a take: keep it, or run it back. The two never trade places, so a verdict landing under a thumb
 * can't change what the tap does. What the director said is the pink one.
 */
export function KeepOrAgain({ verdict, onKeep, onAgain, hint }: TakeChoice) {
  return (
    <View style={styles.row}>
      <Button label="Keep it" icon={Check} variant={verdict === 'keep' ? 'primary' : 'secondary'} onPress={onKeep} style={styles.half} accessibilityHint={hint} />
      <Button label="Run it back" icon={RotateCcw} variant={verdict === 'again' ? 'primary' : 'secondary'} onPress={onAgain} style={styles.half} accessibilityHint="Shoots this scene again" />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.m },
  half: { flex: 1, minHeight: 58, paddingHorizontal: space.m },
});

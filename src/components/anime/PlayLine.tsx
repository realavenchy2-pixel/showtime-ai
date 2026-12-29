import { StyleSheet, View } from 'react-native';

import { dollars, GAME_MODES } from '@/engine/game';
import type { GamePlay } from '@/engine/types';
import { space } from '@/theme/tokens';

import { T } from '../T';

/** What's being played in a shot of a game snippet, where, how bad it's got, what it pays, and who texts. */
export function PlayLine({ play }: { play: GamePlay }) {
  return (
    <View style={styles.row}>
      <T v="micro" c="smoke">
        {[GAME_MODES[play.mode].name, play.area].filter(Boolean).join(', ')}
      </T>
      {play.heat ? <T v="micro" c="accentText">{`Heat ${play.heat}`}</T> : null}
      {play.cash ? <T v="micro" c="success">{`+${dollars(play.cash)}`}</T> : null}
      {play.text ? (
        <T v="caption" c="smoke" style={styles.text}>
          {`${play.from ?? 'Text'}: ${play.text}`}
        </T>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.m, rowGap: 2 },
  text: { width: '100%' },
});

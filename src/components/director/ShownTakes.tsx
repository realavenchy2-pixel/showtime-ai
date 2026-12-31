import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { Check } from '@/components/icons';
import { T } from '@/components/T';
import { canFollow, followShown, roomForAll, stopFollowing } from '@/engine/actions';
import { filming } from '@/engine/crew';
import { fitOf, follows, needsHands, takeLines, takesTitle } from '@/engine/follow';
import { usd, videoPrice } from '@/engine/pricing';
import { useApp } from '@/engine/store';
import type { Project } from '@/engine/types';
import { haptic } from '@/lib/haptics';
import { color, radius, space } from '@/theme/tokens';

/** More than this is a wall of text: the first of them, and the rest a tap away. */
const MOST = 10;
const AT_FIRST = 7;

/** How the video they showed is shot, a take at a time, and the one tap that shoots theirs the same way. */
export function ShownTakes({ project }: { project: Project }) {
  const [all, setAll] = useState(false);
  const takes = project.shown?.takes;
  if (!takes?.length) return null;
  const change = (fn: (p: Project) => Project) => {
    haptic.select();
    useApp.getState().apply(project.id, fn);
  };
  const lines = takeLines(takes);
  const cut = !all && lines.length > MOST;
  const on = follows(project);
  const fit = on ? fitOf(project) : undefined;
  const short = fit && fit.takes < fit.of ? fit : undefined;
  // More of the song can cost more, and that's said before it's tapped.
  const wider = short && videoPrice(roomForAll(project)) > videoPrice(project) ? ` and make it ${usd(videoPrice(roomForAll(project)))}` : '';
  const open = canFollow(project);
  return (
    <View style={styles.wrap}>
      <T v="callout">{takesTitle(takes)}</T>
      <View style={styles.list}>
        {(cut ? lines.slice(0, AT_FIRST) : lines).map((x, i) => (
          <View key={i} style={styles.row} accessible accessibilityLabel={`${x.n ? `Take ${x.n}` : 'Cut'}, ${x.seconds}. ${x.say}`}>
            <View style={[styles.n, !x.n && styles.cut]}>{x.n ? <T v="micro">{x.n}</T> : null}</View>
            <T v={x.n ? 'body' : 'caption'} c={x.n ? 'chalk' : 'smoke'} style={styles.flex}>
              {x.say}
            </T>
            <T v="caption" c="smoke">
              {x.seconds}
            </T>
          </View>
        ))}
      </View>
      {cut ? <Button label={`Show all ${lines.length}`} variant="quiet" onPress={() => setAll(true)} /> : null}
      {needsHands(takes) && filming(project) !== 'friend' ? (
        <T v="caption" c="smoke">
          {filming(project) === 'follows' ? 'The camera moves while you perform. Your stand turns with you, so you walk it instead.' : 'The camera moves while you perform, so somebody has to hold the phone, or it goes on a stand that follows you.'}
        </T>
      ) : null}
      {on ? (
        <View style={styles.on}>
          <Check size={16} color={color.success} strokeWidth={3} />
          <T v="callout" style={styles.flex}>
            Yours is shot like this
          </T>
        </View>
      ) : null}
      {short ? (
        <>
          <T v="caption" c="smoke">{`The part you picked has room for ${short.takes === 1 ? 'the first one' : `the first ${short.takes}`}. All ${short.of} run ${Math.round(short.seconds)} seconds.`}</T>
          <Button label={`Use ${Math.round(short.seconds)} seconds${wider}`} variant="secondary" onPress={() => change(roomForAll)} />
        </>
      ) : null}
      {!open ? null : on ? <Button label="Not after all" variant="quiet" onPress={() => change(stopFollowing)} /> : <Button label="Shoot mine like this" variant="secondary" onPress={() => change(followShown)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  wrap: { gap: space.m },
  list: { gap: space.s },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.m },
  n: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: color.rig },
  cut: { width: 6, height: 6, borderRadius: radius.pill, marginHorizontal: 8, marginTop: 6 },
  on: { flexDirection: 'row', alignItems: 'center', gap: space.s },
});

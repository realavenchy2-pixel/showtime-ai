import { ScrollView, StyleSheet, View } from 'react-native';

import { Check, Clapperboard, Film, Scissors } from '@/components/icons';
import { Press } from '@/components/Press';
import { T } from '@/components/T';
import { canFollow, followShown, stopFollowing } from '@/engine/actions';
import { canEditLike, setEditWish } from '@/engine/editWish';
import { follows } from '@/engine/follow';
import { pickFromIt, wantsIt } from '@/engine/shown';
import { useApp } from '@/engine/store';
import type { Project } from '@/engine/types';
import { haptic } from '@/lib/haptics';
import { say } from '@/live/call';
import { color, radius, space } from '@/theme/tokens';

import { FADE } from './fade';

/**
 * What they could take from the video they showed, one tap each. It goes in the plan right there. On a call
 * the director hears about it too, the way they'd hear it said out loud, and all of it at once is one of them:
 * shot like that, take for take. `onAnother`: none of these is it.
 */
export function ShownPicks({ project, onCall, onAnother }: { project: Project; onCall?: boolean; onAnother?: () => void }) {
  const picks = project.shown?.picks ?? [];
  const takes = onCall && canFollow(project) ? (project.shown?.takes ?? []).filter((t) => t.who === 'artist').length : 0;
  if (!picks.length && !takes) return null;
  const tap = (label: string) => {
    haptic.select();
    const adding = !wantsIt(project, label);
    useApp.getState().apply(project.id, (p) => pickFromIt(p, label));
    if (onCall && adding) say(`I want that from it: ${label}.`);
  };
  const like = follows(project);
  const shootIt = () => {
    haptic.select();
    useApp.getState().apply(project.id, like ? stopFollowing : followShown);
    if (!like) say('Shoot mine like that one, take for take.');
  };
  const edited = !!project.edit?.like;
  const editIt = () => {
    haptic.select();
    useApp.getState().apply(project.id, (p) => setEditWish(p, { like: !edited }));
    if (!edited) say('Edit mine like that one.');
  };
  const chips = picks.map(({ label, why }) => {
    const on = wantsIt(project, label);
    return (
      <Press key={label} onPress={() => tap(label)} style={[onCall ? styles.chip : styles.row, on && styles.on]} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`${label}. ${why}`}>
        {onCall ? (
          <>
            {on ? <Check size={14} color={color.stage} strokeWidth={3} /> : null}
            <T v="callout" c={on ? 'stage' : 'chalk'}>
              {label}
            </T>
          </>
        ) : (
          <>
            <View style={styles.flex}>
              <T v="callout" c={on ? 'stage' : 'chalk'}>
                {label}
              </T>
              <T v="caption" c={on ? 'rig' : 'smoke'}>
                {why}
              </T>
            </View>
            <View style={[styles.box, on && styles.boxOn]}>{on ? <Check size={14} color={color.chalk} strokeWidth={3} /> : null}</View>
          </>
        )}
      </Press>
    );
  });
  return (
    <View style={styles.wrap}>
      <T v="micro" c={onCall ? 'chalk' : 'smoke'} style={onCall && styles.overThem}>
        What do you want from it?
      </T>
      {onCall ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={[styles.bleed, FADE]} contentContainerStyle={styles.chips}>
          {takes ? (
            <Press onPress={shootIt} style={[styles.chip, like && styles.on]} accessibilityRole="checkbox" accessibilityState={{ checked: like }} accessibilityLabel={`Shoot yours like it, in ${takes === 1 ? '1 take' : `${takes} takes`}`}>
              {like ? <Check size={14} color={color.stage} strokeWidth={3} /> : <Clapperboard size={16} color={color.chalk} />}
              <T v="callout" c={like ? 'stage' : 'chalk'}>{`Shoot it like this, ${takes === 1 ? '1 take' : `${takes} takes`}`}</T>
            </Press>
          ) : null}
          {canEditLike(project) ? (
            <Press onPress={editIt} style={[styles.chip, edited && styles.on]} accessibilityRole="checkbox" accessibilityState={{ checked: edited }} accessibilityLabel="Edit yours like it">
              {edited ? <Check size={14} color={color.stage} strokeWidth={3} /> : <Scissors size={16} color={color.chalk} />}
              <T v="callout" c={edited ? 'stage' : 'chalk'}>
                Edit it like this
              </T>
            </Press>
          ) : null}
          {chips}
          {onAnother ? (
            <Press onPress={onAnother} style={[styles.chip, styles.another]} accessibilityLabel="Show them another video">
              <Film size={16} color={color.chalk} />
              <T v="callout">Show another</T>
            </Press>
          ) : null}
        </ScrollView>
      ) : (
        <View style={styles.rows}>{chips}</View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  wrap: { gap: space.s },
  // It can sit on the director's own picture.
  overThem: { textShadowColor: color.stage, textShadowRadius: 8, textShadowOffset: { width: 0, height: 0 } },
  bleed: { flexGrow: 0, marginHorizontal: -space.l },
  chips: { gap: space.s, paddingHorizontal: space.l },
  chip: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.l, borderRadius: radius.pill, backgroundColor: color.scrim, borderWidth: 1, borderColor: color.hairlineStrong },
  another: { borderStyle: 'dashed', gap: space.s },
  rows: { gap: space.s },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.m, borderRadius: radius.m, backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairline },
  on: { backgroundColor: color.chalk, borderColor: color.chalk },
  box: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: color.smoke, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: color.stage, borderColor: color.stage },
});

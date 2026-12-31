import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { ChevronRight, Film, X } from '@/components/icons';
import { Press } from '@/components/Press';
import { StageGlyph } from '@/components/StageGlyph';
import { T } from '@/components/T';
import { stopFollowing } from '@/engine/actions';
import { putAway } from '@/engine/shown';
import { useApp } from '@/engine/store';
import type { Project } from '@/engine/types';
import { haptic } from '@/lib/haptics';
import { firstName } from '@/lib/names';
import { useDirector } from '@/live/cast';
import { color, radius, space } from '@/theme/tokens';

import { ShownPicks } from './ShownPicks';
import { ShownStill } from './ShownStill';
import { ShownTakes } from './ShownTakes';
import { ShowVideo } from './ShowVideo';

/** On the plan they type themselves: show the director a video, what they saw in it, and what to take from it. */
export function ShownCard({ project }: { project: Project }) {
  const [open, setOpen] = useState(false);
  const director = useDirector();
  const name = director ? firstName(director.name) : 'Your director';
  const { shown } = project;
  const show = () => {
    haptic.select();
    setOpen(true);
  };
  return (
    <View style={styles.wrap}>
      {shown ? (
        <View style={styles.card}>
          <View style={styles.top}>
            <ShownStill shown={shown} style={shown.wide === false ? styles.tall : styles.wide} />
            <View style={styles.flex}>
              <T v="callout" numberOfLines={2}>
                {shown.title ?? 'The video you showed'}
              </T>
              {shown.by ? (
                <T v="caption" c="smoke" numberOfLines={1}>
                  {shown.by}
                </T>
              ) : null}
              {shown.watching ? (
                <View style={styles.watching} accessibilityLiveRegion="polite">
                  <StageGlyph status="working" size={14} />
                  <T v="caption" c="smoke">{`${name}'s watching it`}</T>
                </View>
              ) : null}
            </View>
            <Press
              onPress={() => {
                haptic.select();
                useApp.getState().apply(project.id, (p) => putAway(stopFollowing(p)));
              }}
              hitSlop={8}
              style={styles.off}
              accessibilityLabel="Take this video off">
              <X size={18} color={color.smoke} />
            </Press>
          </View>
          {shown.error ? <T v="callout">{shown.error}</T> : null}
          {shown.hits ? <T v="body">{shown.hits}</T> : null}
          {/* Broken down, how it's shot says more than what was in it. */}
          {shown.takes?.length ? (
            <ShownTakes project={project} />
          ) : (
            shown.saw?.map((line) => (
              <T key={line} v="caption" c="smoke">
                {line}
              </T>
            ))
          )}
          <ShownPicks project={project} />
          {shown.watching ? null : <Button label="Show another one" variant="quiet" onPress={show} />}
        </View>
      ) : (
        <Press onPress={show} scaleTo={0.99} style={[styles.card, styles.door]} accessibilityLabel={`Show ${name} a video you love`}>
          <View style={styles.icon}>
            <Film size={20} color={color.chalk} />
          </View>
          <View style={styles.flex}>
            <T v="callout">{`Show ${director ? name : 'your director'} a video`}</T>
            <T v="caption" c="smoke">
              One you want yours to look like. They break it down: how many takes, how long, and how to shoot each one.
            </T>
          </View>
          <ChevronRight size={18} color={color.smoke} />
        </Press>
      )}
      <ShowVideo visible={open} onClose={() => setOpen(false)} projectId={project.id} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  wrap: { gap: space.s },
  card: { gap: space.m, padding: space.m, borderRadius: radius.m, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
  door: { flexDirection: 'row', alignItems: 'center', minHeight: 68 },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: color.rig },
  top: { flexDirection: 'row', gap: space.m, alignItems: 'flex-start' },
  wide: { width: 112, aspectRatio: 16 / 9, borderRadius: radius.s },
  tall: { width: 54, aspectRatio: 9 / 16, borderRadius: radius.s },
  watching: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  off: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
});

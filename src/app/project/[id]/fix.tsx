import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { DirectorSays } from '@/components/anime/DirectorSays';
import { Button } from '@/components/Button';
import { CallButton } from '@/components/director/CallButton';
import { Check, ChevronDown, ChevronRight, X } from '@/components/icons';
import { PlayerView } from '@/components/player/PlayerView';
import { Press } from '@/components/Press';
import { Header, Screen } from '@/components/Screen';
import { FillPanel } from '@/components/stage/FillPanel';
import { T } from '@/components/T';
import { dropFix, fixesUp, fixMade, fixState, leaveFixes, openFixes } from '@/engine/fixes';
import { useApp, useProject } from '@/engine/store';
import { haptic } from '@/lib/haptics';
import { color, radius, space } from '@/theme/tokens';

const SAYS = { open: 'Tap to do it', making: 'Making it now', ready: "It's in", failed: "Didn't work. Tap to try it again" } as const;

/** Make it perfect: what should be something else on screen, one at a time, before the b-roll goes on. */
export default function FixScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const project = useProject(id);
  const apply = useApp((s) => s.apply);
  const [picked, setPicked] = useState<string>();
  if (!project) return <Screen header={<Header title="Video not found" fallback="/" />}>{null}</Screen>;
  const fixes = project.fixes ?? [];
  const left = openFixes(project);
  const up = fixesUp(project);
  const on = (fixes.some((f) => f.id === picked) || picked === 'more' ? picked : undefined) ?? (picked === '' ? undefined : left[0]?.id);
  const making = fixes.some((f) => fixState(project, f) === 'making');
  const go = () => {
    apply(project.id, leaveFixes);
    router.replace(`/project/${project.id}`);
  };
  return (
    <Screen
      header={<Header kicker={project.title} title="Make it perfect" fallback={`/project/${project.id}`} right={<CallButton project={project} />} />}
      footer={<Button label={!up ? 'Back to the video' : left.length ? 'Leave the rest, keep going' : 'Keep going'} variant={left.length ? 'secondary' : 'primary'} onPress={go} />}>
      <DirectorSays line={left.length ? 'Here is what we said we would change. Pick the moment, tap the part of the picture, and I do the rest.' : making ? "I'm on it. You can keep going, it lands by itself." : 'All of it is in. Want anything else different?'} />
      <PlayerView project={project} effects={false} label="Your video so far" />
      <View style={styles.list}>
        {fixes.map((f) => {
          const state = fixState(project, f);
          const can = state === 'open' || state === 'failed';
          const open = can && on === f.id;
          return (
            <View key={f.id} style={styles.card}>
              <View style={styles.head}>
                <Press disabled={!can} onPress={() => setPicked(open ? '' : f.id)} scaleTo={0.99} style={styles.open} accessibilityLabel={`${f.what}. ${SAYS[state]}`} accessibilityState={{ expanded: open }}>
                  {state === 'ready' ? <Check size={18} color={color.chalk} /> : open ? <ChevronDown size={18} color={color.smoke} /> : <ChevronRight size={18} color={color.smoke} />}
                  <View style={styles.flex}>
                    <T v="callout">{f.what}</T>
                    <T v="caption" c="smoke">
                      {SAYS[state]}
                    </T>
                  </View>
                </Press>
                {can ? (
                  <Press
                    onPress={() => {
                      haptic.select();
                      apply(project.id, (p) => dropFix(p, f.id));
                    }}
                    hitSlop={8}
                    style={styles.x}
                    accessibilityLabel={`Leave out: ${f.what}`}>
                    <X size={18} color={color.smoke} />
                  </Press>
                ) : null}
              </View>
              {open ? <FillPanel key={f.id} project={project} start={f.draw ?? f.what} only onMade={(ids) => apply(project.id, (p) => fixMade(p, f.id, ids))} /> : null}
            </View>
          );
        })}
        <View style={styles.card}>
          <Press onPress={() => setPicked(on === 'more' ? '' : 'more')} scaleTo={0.99} style={[styles.head, styles.open]} accessibilityLabel="Change something else" accessibilityState={{ expanded: on === 'more' }}>
            {on === 'more' ? <ChevronDown size={18} color={color.smoke} /> : <ChevronRight size={18} color={color.smoke} />}
            <View style={styles.flex}>
              <T v="callout">Something else</T>
              <T v="caption" c="smoke">
                Take out a sign, add dancers behind you, swap the car
              </T>
            </View>
          </Press>
          {on === 'more' ? <FillPanel project={project} /> : null}
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  list: { gap: space.m },
  card: { borderRadius: radius.m, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
  head: { flexDirection: 'row', alignItems: 'center' },
  open: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.l, minHeight: 64 },
  x: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
});

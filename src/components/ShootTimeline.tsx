import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { sendToSwitch, setSceneSwitch } from '@/engine/actions';
import { formatTime } from '@/engine/director';
import { nothingToSwitch, shootTimeline, switchOpens } from '@/engine/production';
import { FRAMING_NAME } from '@/engine/shots';
import { useApp } from '@/engine/store';
import type { Project } from '@/engine/types';
import { haptic } from '@/lib/haptics';
import { makeLocations } from '@/live/session';
import { color, radius, space } from '@/theme/tokens';

import { Dialog } from './Dialog';
import { Press } from './Press';
import { T } from './T';

/**
 * The planned shoot at a glance: every scene in order, how long it runs, and whether it gets switched
 * into a new place or stays as shot. Tap a scene's tag to flip it, until the switch starts.
 */
export function ShootTimeline({ project }: { project: Project }) {
  const apply = useApp((s) => s.apply);
  // Shot where you are, a scene going somewhere new changes the price: asked first.
  const [upgrading, setUpgrading] = useState<number | null>(null);
  const scenes = shootTimeline(project);
  if (scenes.length === 0) return null;
  const real = project.backgrounds === 'real';
  const opens = switchOpens(project);
  const canFlip = !opens && project.plates === 'none' && project.shots.length === 0 && !project.job;
  const switched = scenes.filter((s) => s.switched).length;
  const total = Math.max(0.001, scenes[scenes.length - 1].end - scenes[0].start);
  const summary = real
    ? canFlip
      ? 'Shot where you are. Want a scene somewhere new? Tap its tag.'
      : opens
        ? `Shot where you are. Scenes in new places open in ${opens}.`
        : 'Shot where you are: no switch on this video.'
    : nothingToSwitch(project)
      ? 'Every scene stays as shot, so the switch is skipped.'
      : switched === scenes.length
        ? `All ${scenes.length} scenes get switched into new places.`
        : `${switched} ${switched === 1 ? 'scene gets' : 'scenes get'} switched, ${scenes.length - switched} ${scenes.length - switched === 1 ? 'stays' : 'stay'} as shot.`;

  return (
    <View style={styles.wrap} accessibilityLabel={`Shoot timeline. ${summary}`}>
      <View style={styles.bar}>
        {scenes.map((s) => (
          <View
            key={s.index}
            style={[styles.segment, { flexGrow: Math.max(0.05, (s.end - s.start) / total) }, s.switched ? styles.segSwitch : styles.segReal, s.shot && styles.segShot]}
          />
        ))}
      </View>
      <T v="caption" c="smoke">
        {summary}
      </T>
      {scenes.map((s) => (
        <View key={s.index} style={styles.row}>
          <T v="micro" c="ash" style={styles.n}>{`${s.index + 1}`}</T>
          <View style={styles.flex}>
            <T v="callout" numberOfLines={1}>
              {s.title}
            </T>
            <T v="caption" c="smoke" numberOfLines={1}>
              {[`${formatTime(s.start)}–${formatTime(s.end)}`, s.framing ? FRAMING_NAME[s.framing] : '', s.spot && s.switched ? `film it in ${s.spot}` : '', s.takes ? `${s.takes} ${s.takes === 1 ? 'take' : 'takes'}` : '', s.shot ? 'locked' : !s.ready ? 'lock its background' : '']
                .filter(Boolean)
                .join(' · ')}
            </T>
          </View>
          <Press
            disabled={!canFlip}
            onPress={() => {
              haptic.select();
              if (real) return setUpgrading(s.index);
              apply(project.id, (p) => setSceneSwitch(p, s.index, !s.switched));
              if (!s.switched) makeLocations(project.id);
            }}
            style={[styles.tag, s.switched ? styles.tagSwitch : styles.tagReal]}
            accessibilityRole="switch"
            accessibilityState={{ checked: s.switched, disabled: !canFlip }}
            accessibilityLabel={`Scene ${s.index + 1}: ${s.switched ? 'switched' : 'kept as shot'}`}
            accessibilityHint={canFlip ? (s.switched ? 'Keep it as shot instead' : 'Switch it into a new place instead') : undefined}>
            <T v="micro" c="chalk">
              {s.switched ? 'Switch' : 'As shot'}
            </T>
          </Press>
        </View>
      ))}
      <Dialog
        visible={upgrading !== null}
        title={upgrading !== null ? `Put scene ${upgrading + 1} somewhere new?` : ''}
        body="I build a new place around you for that scene and switch you into it. Every other scene stays exactly as shot. It's $39 a minute in new places, less what this video has paid already."
        confirmLabel="Put it somewhere new"
        onCancel={() => setUpgrading(null)}
        onConfirm={() => {
          if (upgrading !== null) {
            apply(project.id, (p) => sendToSwitch(p, upgrading));
            makeLocations(project.id);
          }
          setUpgrading(null);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.s, padding: space.l, borderRadius: radius.l, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
  bar: { flexDirection: 'row', gap: 3, height: 14 },
  segment: { borderRadius: 4, flexBasis: 0 },
  segSwitch: { backgroundColor: color.hairlineStrong },
  segReal: { backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairlineStrong },
  segShot: { opacity: 0.55 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, paddingVertical: space.xs },
  n: { width: 16, textAlign: 'center' },
  flex: { flex: 1, minWidth: 0 },
  tag: { paddingHorizontal: space.m, paddingVertical: 6, borderRadius: radius.pill, borderWidth: 1 },
  tagSwitch: { backgroundColor: color.rig, borderColor: color.hairlineStrong },
  tagReal: { backgroundColor: 'transparent', borderColor: color.hairlineStrong },
});

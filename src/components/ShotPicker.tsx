import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { canChangeShot, readScene, setSceneShot, suggestedShot, type Scene } from '@/engine/production';
import { energyWords, FRAMING_NAME, setupList, shotTitle, type SetupItem } from '@/engine/shots';
import { useApp } from '@/engine/store';
import type { Framing, Project, SetGuide } from '@/engine/types';
import { haptic } from '@/lib/haptics';
import { color, radius, space } from '@/theme/tokens';

import { DirectorAvatar } from './director/DirectorAvatar';
import { Armchair, Footprints, HandGrab, MicVocal, PersonStanding } from './icons';
import { Press } from './Press';
import { T } from './T';

/** Close first: that's the question the artist is really asking. */
const OPTIONS: { framing: Framing; says: string }[] = [
  { framing: 'close', says: 'Your face' },
  { framing: 'medium', says: 'Waist up' },
  { framing: 'wide', says: 'Head to toe' },
];

function iconFor(item: SetupItem, pose: SetGuide['pose']) {
  if (item.kind === 'pose') return pose === 'sit' ? Armchair : pose === 'hang' ? HandGrab : PersonStanding;
  if (item.kind === 'mic' || item.kind === 'stand') return MicVocal;
  if (item.kind === 'seat') return Armchair;
  if (item.kind === 'bar') return HandGrab;
  return Footprints;
}

/** What each framing looks like in this video's frame: you, cut where the shot cuts you. */
function FramingArt({ framing, upright, on }: { framing: Framing; upright: boolean; on: boolean }) {
  const [w, h] = upright ? [34, 60] : [72, 42];
  const cx = w / 2;
  // The head's size sets the shot; everything else hangs from it.
  const r = framing === 'close' ? h * 0.19 : framing === 'medium' ? h * 0.1 : h * 0.055;
  const top = framing === 'close' ? h * 0.2 : framing === 'medium' ? h * 0.18 : h * 0.12;
  const cy = top + r;
  const shoulder = r * 2.1;
  const neck = cy + r * 1.25;
  const hip = neck + r * 4.6;
  const foot = hip + r * 6.4;
  const ink = on ? color.chalk : color.smoke;
  return (
    <Svg width={w} height={h} viewBox={`0 0 ${w} ${h}`}>
      <Rect x={0.75} y={0.75} width={w - 1.5} height={h - 1.5} rx={4} fill={color.stage} stroke={on ? color.chalk : color.hairlineStrong} strokeWidth={1.5} />
      <Circle cx={cx} cy={cy} r={r} fill={ink} />
      <Path d={`M${cx - shoulder} ${Math.min(h - 2, hip)}V${neck + r}q0 ${-r} ${r} ${-r}h${(shoulder - r) * 2}q${r} 0 ${r} ${r}V${Math.min(h - 2, hip)}z`} fill={ink} />
      {foot < h ? <Path d={`M${cx - shoulder * 0.75} ${hip}h${shoulder * 1.5}l${-r * 0.3} ${foot - hip}h${-r}l${-r * 0.35} ${-(foot - hip) * 0.8}l${-r * 0.35} ${(foot - hip) * 0.8}h${-r}z`} fill={ink} /> : null}
    </Svg>
  );
}

/**
 * Close or not: the director says which, from what the song does in the scene, and the artist has the
 * last word. The suggestion stays marked whatever gets picked. The set guide follows the pick.
 */
export function ShotPicker({ project, scene, guide }: { project: Project; scene: Scene; guide: SetGuide }) {
  const apply = useApp((s) => s.apply);
  const open = canChangeShot(project, scene.index);
  const suggested = suggestedShot(project, scene.index);
  const energy = energyWords(readScene(project, scene));
  const why = suggested?.why ?? guide.why;
  // How you're placed and what you hold: the switch keeps your body exactly as shot, so it has to be real.
  const needs = setupList(guide, project.backgrounds === 'real');
  const where = guide.zoom === 1 ? 'Front camera, 1x' : `${guide.zoom}x zoom`;
  const upright = !!guide.upright;
  return (
    <View style={styles.wrap}>
      <View style={styles.says}>
        <DirectorAvatar size={44} />
        <View style={styles.flex}>
          <T v="label">{suggested ? `I'd shoot this one ${suggested.framing === 'close' ? 'close' : suggested.framing === 'wide' ? 'wide' : 'waist up'}` : shotTitle(guide)}</T>
          <T v="caption" c="smoke">
            {/* A live director already says what the song does there in its reason. */}
            {[energy && !(project.live?.director && why) ? `${energy}.` : '', why].filter(Boolean).join(' ')}
          </T>
        </View>
      </View>
      <View style={styles.options} accessibilityRole="radiogroup" accessibilityLabel={`Shot for scene ${scene.index + 1}`}>
        {OPTIONS.map((o) => {
          const on = guide.framing === o.framing;
          const mine = suggested?.framing === o.framing;
          if (!open && !on) return null;
          return (
            <Press
              key={o.framing}
              disabled={!open}
              onPress={() => {
                if (on) return;
                haptic.select();
                apply(project.id, (p) => setSceneShot(p, scene.index, o.framing, { by: 'artist' }));
              }}
              style={[styles.option, on && styles.optionOn]}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${FRAMING_NAME[o.framing]}, ${o.says.toLowerCase()}${mine ? ', the director suggests it' : ''}`}>
              <FramingArt framing={o.framing} upright={upright} on={on} />
              <T v="callout" c={on ? 'chalk' : 'smoke'}>
                {FRAMING_NAME[o.framing]}
              </T>
              <T v="micro" c={mine ? 'accentText' : 'ash'}>
                {mine ? 'My pick' : o.says}
              </T>
            </Press>
          );
        })}
      </View>
      <T v="caption" c="ash">{`${upright ? 'Phone upright' : 'Phone sideways'} · ${where} · ${guide.camera.z.toFixed(1)} m (${(guide.camera.z * 3.281).toFixed(1)} ft) away`}</T>
      {needs.length ? (
        <View style={styles.needs}>
          <T v="micro" c="accentText">
            Before you shoot
          </T>
          {needs.map((item) => {
            const Icon = iconFor(item, guide.pose);
            return (
              <View key={item.kind} style={styles.need}>
                <Icon size={18} color={color.chalk} />
                <View style={styles.flex}>
                  <T v="callout">{item.title}</T>
                  <T v="caption" c="smoke">
                    {item.say}
                  </T>
                </View>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  says: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  flex: { flex: 1 },
  wrap: { gap: space.s },
  options: { flexDirection: 'row', gap: space.s, marginTop: space.xs },
  option: { flex: 1, alignItems: 'center', gap: 4, paddingVertical: space.m, paddingHorizontal: space.xs, borderRadius: radius.m, borderWidth: 1, borderColor: color.hairline, backgroundColor: color.flat },
  // Picked is white; pink stays for the one thing to do now.
  optionOn: { borderColor: color.chalk, backgroundColor: color.rig },
  needs: { gap: space.s, padding: space.m, borderRadius: radius.m, backgroundColor: color.rig },
  need: { flexDirection: 'row', gap: space.s, alignItems: 'flex-start' },
});

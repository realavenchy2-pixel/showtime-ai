import { router } from 'expo-router';
import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { bitCount, bitsOf, bitTakes, bitUp, guideNow, keepBit, pickBit } from '@/engine/bits';
import { Check, ChevronDown, ChevronUp, Download, Lock, Sparkles, X } from '@/components/icons';
import { filming, filmLine, friendFilms, friendName, moveLine, setFilming } from '@/engine/crew';
import { oneClip } from '@/engine/byHand';
import { toYou } from '@/engine/follow';
import { modeOf } from '@/engine/formats';
import { removeTake } from '@/engine/actions';
import { formatTime } from '@/engine/director';
import { autoStills, canChangeShot, coverageTakes, isRealLook, isSceneLocked, locationRef, lockScene, sceneName, scenesOf, setSceneShot, shotList, takesFor, unlockScene, type Scene } from '@/engine/production';
import { coverFor, FRAMING_NAME } from '@/engine/shots';
import { useApp } from '@/engine/store';
import type { Project, Take } from '@/engine/types';
import { haptic } from '@/lib/haptics';
import { useOwner } from '@/live/account';
import { makeSwitchPreviews } from '@/live/session';
import { mediaUrlNow } from '@/media/library';
import { color, radius, space } from '@/theme/tokens';

import { Button } from '../Button';
import { Frame } from '../Frame';
import { MediaImage } from '../MediaImage';
import { Press } from '../Press';
import { SceneSteps } from '../SceneSteps';
import { SetGuide3D } from '../SetGuide3D';
import { ShootTimeline } from '../ShootTimeline';
import { ShotPicker } from '../ShotPicker';
import { T } from '../T';
import { HandDoor, kitName } from './HandKit';
import { SaveRaw } from './SaveRaw';

/**
 * The shoot, one scene at a time and nothing else on the screen: where it is, the director's shot, the
 * set guide, your takes and what the director said about them. Lock it in and the next one opens.
 */
export function SceneShoot({ project, index, onGo }: { project: Project; index: number; onGo: (i: number) => void }) {
  const scenes = scenesOf(project);
  const scene = scenes[index];
  const real = project.backgrounds === 'real';
  // Start frames are for the switch: shooting where you are, there's nothing to match.
  const stills = real ? [] : autoStills(project);
  // What each scene looks like switched, made as soon as it has a best take and a background.
  const due = stills.map((s) => `${s.scene}:${s.takeId}:${s.location?.id ?? ''}`).join('|');
  useEffect(() => {
    if (due) makeSwitchPreviews(project.id);
  }, [due, project.id]);
  const [whole, setWhole] = useState(false);
  if (!scene) return null;
  const still = stills.find((s) => s.scene === index);
  return (
    <>
      <SceneSteps scenes={scenes} index={index} done={(i) => isSceneLocked(project, i)} onGo={onGo} />
      <SceneBlock key={scene.section.id} project={project} scene={scene} />
      {still ? <Switched project={project} scene={scene} still={still} /> : null}
      <Press onPress={() => setWhole((v) => !v)} style={styles.stepsToggle} accessibilityRole="button" accessibilityState={{ expanded: whole }}>
        <T v="callout">{whole ? 'Hide the whole shoot' : 'See the whole shoot'}</T>
        {whole ? <ChevronUp size={18} color={color.smoke} /> : <ChevronDown size={18} color={color.smoke} />}
      </Press>
      {whole ? <ShootTimeline project={project} /> : null}
    </>
  );
}

/** A frame of the scene's best take, its background, and the artist switched into it. */
function Switched({ project, scene, still }: { project: Project; scene: Scene; still: ReturnType<typeof autoStills>[number] }) {
  const [big, setBig] = useState(false);
  const kind = scene.look && scene.look.location !== 'custom' ? scene.look.location : 'darkVoid';
  const preview = project.previews?.[still.scene];
  const fresh = preview && preview.takeId === still.takeId && preview.refId === still.location?.id ? preview : undefined;
  const uri = fresh?.state === 'ready' && fresh.mediaId ? mediaUrlNow(fresh.mediaId) : undefined;
  return (
    <View style={styles.block}>
      <T v="heading">You, switched</T>
      <View style={styles.matchRow}>
        <View style={styles.matchThumb}>
          <Frame kind="room" thumb={still.thumb} relit={false} rounded={false} fill />
        </View>
        <T v="caption" c="smoke">
          +
        </T>
        <View style={styles.matchThumb}>
          {still.location?.mediaId ? <MediaImage mediaId={still.location.mediaId} uri={still.location.uri} style={StyleSheet.absoluteFill} /> : still.location?.uri ? <Image source={{ uri: still.location.uri }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Frame kind={kind} noArtist relit rounded={false} fill />}
        </View>
        <T v="caption" c="smoke">
          =
        </T>
        <Press onPress={() => setBig((v) => !v)} disabled={!uri} style={styles.matchThumb} accessibilityLabel={uri ? 'See yourself switched, bigger' : 'Switched preview'}>
          {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
        </Press>
        <T v="caption" c="smoke" style={styles.flex}>
          {fresh?.state === 'making' ? 'Switching you in' : fresh?.state === 'failed' ? "The preview didn't come back. Your take is fine." : uri ? 'Tap to see it bigger' : 'From your best take'}
        </T>
      </View>
      {big && uri ? <Image source={{ uri }} style={styles.bigPreview} contentFit="cover" accessibilityLabel="You, switched" /> : null}
    </View>
  );
}

function SceneBlock({ project, scene }: { project: Project; scene: Scene }) {
  const apply = useApp((s) => s.apply);
  const takes = takesFor(project, scene.index);
  const locked = isSceneLocked(project, scene.index);
  // The AI editor's best take, and the best of any other framing: the cut moves between them.
  const carry = coverageTakes(project, scene.index);
  const guide = guideNow(project, scene.index);
  const bits = bitsOf(project);
  const shotAt = [...new Set(takes.map((t) => t.framing ?? guide?.framing))].filter((f) => f !== undefined);
  const cover = guide ? coverFor(guide) : undefined;
  const offerCover = !bits.length && !!guide && !!cover && takes.length > 0 && shotAt.length === 1 && !shotAt.includes(cover) && canChangeShot(project, scene.index);
  const ref = locationRef(scene.look);
  const kind = scene.look && scene.look.location !== 'custom' ? scene.look.location : 'darkVoid';
  // Kept as shot in a switched video: no background, no switch.
  const kept = project.backgrounds !== 'real' && !!scene.look?.real;
  const real = isRealLook(project, scene.look);
  const name = sceneName(scene).split(' · ').pop();
  // A scene named after its real spot already says where to film it.
  const spot = scene.look?.spot && scene.look.spot !== name ? scene.look.spot : undefined;
  const lyrics = shotList(project)[scene.index]?.lyrics;
  const [allSteps, setAllSteps] = useState(false);
  const [raw, setRaw] = useState<Take>();
  const owner = useOwner();

  return (
    <View style={styles.scene}>
      {raw ? <SaveRaw project={project} take={raw} onClose={() => setRaw(undefined)} /> : null}
      <View style={styles.sceneTop}>
        <View style={styles.flex}>
          <T v="title" accessibilityRole="header">
            {name}
          </T>
          <T v="caption" c="smoke">{`Scene ${scene.index + 1} · ${formatTime(scene.section.start)} to ${formatTime(scene.section.end)} of the song${guide?.say ? ` · ${Math.round(scene.section.end - scene.section.start)} seconds` : ''}`}</T>
        </View>
        {locked ? (
          <View style={styles.lockedPill}>
            <Lock size={12} color={color.stage} />
            <T v="micro" c="stage">
              Locked in
            </T>
          </View>
        ) : null}
      </View>
      {lyrics ? (
        <T v="body" c="smoke" numberOfLines={3}>{`"${lyrics}"`}</T>
      ) : null}

      {real ? null : (
        <View style={styles.place}>
          {ref?.mediaId ? <MediaImage mediaId={ref.mediaId} uri={ref.uri} style={StyleSheet.absoluteFill} /> : ref?.uri ? <Image source={{ uri: ref.uri }} style={StyleSheet.absoluteFill} contentFit="cover" /> : <Frame kind={kind} noArtist relit rounded={false} />}
          <View style={styles.placeTag}>
            <T v="micro">Where you end up</T>
          </View>
        </View>
      )}

      {spot || scene.look?.stage || kept ? (
        <View style={styles.where}>
          <T v="callout">{kept ? `As shot${spot ? `: ${spot}` : ''}` : spot ? `Film it in: ${spot}` : 'How to sell it'}</T>
          {!kept && scene.look?.stage ? (
            <T v="caption" c="smoke">
              {scene.look.stage}
            </T>
          ) : kept ? (
            <T v="caption" c="smoke">
              No switch on this scene: what&apos;s behind you is what people see.
            </T>
          ) : null}
        </View>
      ) : null}

      {bits.length ? <BitList project={project} locked={locked} /> : null}

      {/* What you got so far comes before how to set it up: once there's a take, it's about the take. */}
      {takes.length ? (
        <View style={styles.block}>
          {takes.map((t, i) => (
            <View key={t.id} style={styles.take}>
              <View style={styles.takeThumb}>
                <Frame kind="room" thumb={t.thumb} relit={false} rounded={false} fill />
              </View>
              <View style={styles.flex}>
                <T v="callout">{t.bit ? `${bits.find((b) => b.id === t.bit)?.title ?? 'Take'}, take ${takes.filter((o) => o.bit === t.bit).indexOf(t) + 1}` : t.scene === scene.index ? `${scene.take ? 'Try' : 'Take'} ${i + 1}` : `${t.label}, runs through here`}</T>
                <T v="caption" c="smoke">{`${formatTime(t.end - t.start)}${t.framing ? ` · ${FRAMING_NAME[t.framing]}` : ''}${t.flag ? ` · ${t.flag}` : ''}`}</T>
                {t.review ? (
                  <T v="caption" c={t.review.verdict === 'keep' ? 'success' : 'accentText'}>
                    {`${t.review.verdict === 'keep' ? 'Keeper' : 'Run it back'}${t.review.note ? `: ${t.review.note}` : ''}`}
                  </T>
                ) : null}
              </View>
              {/* With one take there's nothing to be best of. */}
              {takes.length > 1 && carry.some((c) => c.id === t.id) ? (
                <View style={styles.bestPill}>
                  <Sparkles size={12} color={color.accentText} />
                  <T v="micro" c="accentText">
                    Best
                  </T>
                </View>
              ) : null}
              {t.mediaId ? (
                <Press onPress={() => setRaw(t)} hitSlop={4} style={styles.drop} accessibilityLabel={`Save take ${i + 1}, raw`}>
                  <Download size={18} color={color.smoke} />
                </Press>
              ) : null}
              {!locked && !project.shootLocked ? (
                <Press onPress={() => apply(project.id, (p) => removeTake(p, t.id))} hitSlop={8} style={styles.drop} accessibilityLabel={`Delete take ${i + 1}`}>
                  <X size={18} color={color.ash} />
                </Press>
              ) : null}
            </View>
          ))}
          {offerCover && cover ? (
            <View style={styles.cover}>
              <T v="caption" c="smoke">{`Want it to hit harder? Shoot it again as a ${FRAMING_NAME[cover].toLowerCase()} and I cut between the two on the beat.`}</T>
              <Button
                label={`Set up a ${FRAMING_NAME[cover].toLowerCase()} take`}
                variant="quiet"
                onPress={() => {
                  haptic.select();
                  apply(project.id, (p) => setSceneShot(p, scene.index, cover, { by: 'artist' }));
                }}
              />
            </View>
          ) : shotAt.length > 1 ? (
            <T v="caption" c="smoke">{`I'll cut between your ${shotAt.map((f) => FRAMING_NAME[f!].toLowerCase()).join(' and ')} on the beat.`}</T>
          ) : null}
        </View>
      ) : null}

      {owner && oneClip(project) ? <HandDoor project={project} /> : null}

      {guide && !locked && !project.shootLocked ? (
        <>
          {bits.length ? null : <ShotPicker project={project} scene={scene} guide={guide} />}
          {bits.length ? <SetGuide3D key={guide.bit?.id} guide={guide} height={280} /> : <SetGuide3D guide={guide} height={240} how={filming(project)} onHow={(how) => apply(project.id, (p) => setFilming(p, how))} />}
          {bits.length ? (
            <T v="body">{guide.bit?.say}</T>
          ) : friendFilms(project) ? (
            <T v="body">{`${friendName(project)}: ${filmLine(guide)} ${moveLine(guide)}`}</T>
          ) : guide.walk || guide.hold ? (
            <T v="body">{guide.walk?.say ?? guide.hold}</T>
          ) : guide.say && guide.move !== 'still' ? (
            <T v="body">{`${toYou(guide.say)} Get somebody to hold the phone for it, or a stand that follows you. On one that stays put, I add the moves after.`}</T>
          ) : null}
          {/* The 3D and the list above show most of it: the full steps are one tap away. */}
          <Press onPress={() => setAllSteps((v) => !v)} style={styles.stepsToggle} accessibilityRole="button" accessibilityState={{ expanded: allSteps }}>
            <T v="callout" c="chalk">
              {allSteps ? 'Hide the steps' : `Show all ${guide.steps.length} steps`}
            </T>
            {allSteps ? <ChevronUp size={18} color={color.smoke} /> : <ChevronDown size={18} color={color.smoke} />}
          </Press>
          {allSteps ? guide.steps.map((step, i) => <T key={i} v="caption" c="smoke">{`${i + 1}. ${step}`}</T>) : null}
        </>
      ) : null}
    </View>
  );
}

/** The few bits it's shot in, what's in, and the one that's up. Any of them can be shot again. */
function BitList({ project, locked }: { project: Project; locked: boolean }) {
  const apply = useApp((s) => s.apply);
  const up = bitUp(project);
  const carry = bitTakes(project);
  return (
    <View style={styles.bits} accessibilityRole="radiogroup" accessibilityLabel="What it's shot in">
      {bitsOf(project).map((b, i) => {
        const on = !locked && b.id === up?.id;
        const done = !!carry.get(b.id)?.kept;
        return (
          <Press
            key={b.id}
            onPress={() => {
              haptic.select();
              apply(project.id, (p) => pickBit(p, b.id));
            }}
            disabled={locked || on || !!project.shootLocked}
            style={[styles.bit, on && styles.bitOn]}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${i + 1}. ${b.title}${done ? ', got it' : ''}`}>
            {done ? <Check size={14} color={on ? color.stage : color.success} /> : <T v="micro" c={on ? 'stage' : 'smoke'}>{String(i + 1)}</T>}
            <T v="callout" c={on ? 'stage' : 'chalk'}>
              {b.title}
            </T>
          </Press>
        );
      })}
    </View>
  );
}

/**
 * The scene's one thing to do, always in reach: pick its background, record it, or lock it in. Locked,
 * it points to the next one.
 */
export function SceneFooter({ project, index, next, onGo }: { project: Project; index: number; next?: number; onGo: (i: number | undefined) => void }) {
  const apply = useApp((s) => s.apply);
  const owner = useOwner();
  const scene = scenesOf(project)[index];
  if (!scene) return null;
  const n = index + 1;
  const takes = takesFor(project, index).length;
  const locked = isSceneLocked(project, index);
  const record = () => router.push(`/project/${project.id}/record?scene=${index}${friendFilms(project) ? '&cam=back' : ''}`);
  if (locked) {
    return (
      <>
        {next !== undefined ? <Button label={`On to scene ${next + 1}`} onPress={() => onGo(next)} /> : null}
        <Button
          label={`Open scene ${n} again`}
          variant="quiet"
          onPress={() => {
            onGo(index);
            apply(project.id, (p) => unlockScene(p, index));
          }}
        />
      </>
    );
  }
  // The background is locked first, so you know exactly where you're going.
  if (!isRealLook(project, scene.look) && !!scene.look?.options?.length && !scene.look.locationLocked) {
    return <Button label={`Pick scene ${n}'s background`} onPress={() => router.push(`/project/${project.id}/looks`)} />;
  }
  // Scene 1 places a video nobody picked a part for, so it goes first.
  if (project.takes.length === 0 && index > 0 && !project.partPicked) return <Button label="Shoot scene 1 first" onPress={() => onGo(0)} />;
  const [bit, count] = [bitUp(project), bitCount(project)];
  if (bit && count) {
    const mine = project.takes.some((t) => t.bit === bit.id);
    return mine ? (
      <>
        <Button
          label="Keep it"
          icon={Check}
          onPress={() => {
            haptic.success();
            apply(project.id, (p) => keepBit(p));
          }}
        />
        <Button label="Run it again" variant="quiet" onPress={record} />
      </>
    ) : (
      <>
        <Button label={`Record: ${bit.title.toLowerCase()}`} onPress={record} />
        {count.done ? (
          <Button
            label="That's enough, lock it in"
            variant="quiet"
            onPress={() => {
              haptic.success();
              apply(project.id, (p) => lockScene(p, index));
              onGo(undefined);
            }}
          />
        ) : null}
      </>
    );
  }
  if (takes === 0) return <Button label={`Record scene ${n}`} onPress={record} />;
  // The owner's band goes behind him by hand, so that's what's next. As it was shot is one tap under it.
  if (owner && modeOf(project) === 'band' && oneClip(project)) {
    return (
      <>
        <Button label={kitName(project)} onPress={() => router.push(`/project/${project.id}/byhand` as never)} />
        <Button label="Run it again" variant="secondary" onPress={record} />
        <Button
          label="Leave it how I shot it"
          variant="quiet"
          onPress={() => {
            apply(project.id, (p) => lockScene(p, index));
            onGo(undefined);
          }}
        />
      </>
    );
  }
  return (
    <>
      <Button
        label={`Lock in scene ${n}`}
        icon={Check}
        onPress={() => {
          haptic.success();
          apply(project.id, (p) => lockScene(p, index));
          onGo(undefined);
        }}
      />
      <Button label="Run it again" variant="quiet" onPress={record} />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  block: { gap: space.m },
  scene: { gap: space.l },
  sceneTop: { flexDirection: 'row', alignItems: 'flex-start', gap: space.m },
  place: { width: '100%', aspectRatio: 16 / 9, borderRadius: radius.l, overflow: 'hidden', backgroundColor: color.flat },
  placeTag: { position: 'absolute', left: space.s, top: space.s, paddingHorizontal: space.s, paddingVertical: 4, borderRadius: radius.s, backgroundColor: color.scrim },
  lockedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: space.s,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: color.success,
  },
  take: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  takeThumb: {
    width: 44,
    height: 62,
    borderRadius: radius.s,
    overflow: 'hidden',
    backgroundColor: color.flat,
  },
  drop: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  bestPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: space.s,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: color.accentSoft,
  },
  cover: { gap: space.xs },
  bits: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  bit: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: space.m, borderRadius: radius.pill, borderWidth: 1, borderColor: color.hairlineStrong, backgroundColor: color.curtain },
  bitOn: { backgroundColor: color.chalk, borderColor: color.chalk },
  stepsToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  matchRow: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  where: {
    gap: 2,
    padding: space.m,
    borderRadius: radius.m,
    backgroundColor: color.flat,
  },
  matchThumb: {
    width: 64,
    height: 48,
    borderRadius: radius.s,
    overflow: 'hidden',
    backgroundColor: color.flat,
  },
  bigPreview: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: radius.m,
    backgroundColor: color.flat,
  },
});

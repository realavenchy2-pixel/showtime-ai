import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { animeProgress, animeTalk, animeStarted, animeStep, type AnimeStep, rethinkAnime, setAnimeLyrics, setGameRadio, setGameScreen, shotDone } from '@/engine/anime';
import { renameVersion } from '@/engine/edits';
import { videoPrice } from '@/engine/pricing';
import { useApp } from '@/engine/store';
import type { AnimePlan, AnimeShot, Project } from '@/engine/types';
import { latestVersion, versionTitle } from '@/engine/versions';
import { makeAnime, moveAnime, newAnime, keepHero } from '@/lib/animeRun';
import { cancelExport, runExport } from '@/lib/exportRun';
import { haptic } from '@/lib/haptics';
import { openPaywall } from '@/lib/paying';
import { prepareExportAudio } from '@/media/exporter';
import { color, radius, space } from '@/theme/tokens';

import { Button } from '../Button';
import { DingMe } from '../DingMe';
import { ChevronRight, Download } from '../icons';
import { MediaImage } from '../MediaImage';
import { FinishedVideo } from '../player/FinishedVideo';
import { PlayerView } from '../player/PlayerView';
import { Press } from '../Press';
import { CallButton } from '../director/CallButton';
import { Header, Screen, SectionTitle } from '../Screen';
import { JobBar } from '../stage/StageChrome';
import { VersionFiles, VersionsList } from '../stage/TouchUp';
import { StageGlyph } from '../StageGlyph';
import { T } from '../T';
import { TitleField } from '../TitleField';
import { Toggle } from '../Toggle';
import { DirectorSays } from './DirectorSays';
import { ShotMedia } from './ShotMedia';
import { ShotSheet } from './ShotSheet';

/** A bar and a line for work that's counted in shots. The bar can be further than the count: a shot is drawn, then it moves. */
function Progress({ label, done, of, share }: ReturnType<typeof animeProgress>) {
  return (
    <View style={styles.progress} accessibilityLabel={`${label}, ${done} of ${of}`}>
      <View style={styles.progressHead}>
        <T v="callout" style={styles.flex}>
          {label}
        </T>
        <T v="label" c="accent" style={styles.tabular}>{`${done} of ${of}`}</T>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${Math.round(share * 100)}%` }]} />
      </View>
    </View>
  );
}

/** What the director says about it, from the first drawing on. */
function lineFor(a: AnimePlan, step: AnimeStep, over: boolean, saved: boolean): string {
  const stuck = a.shots.filter((s) => s.error).length;
  const talk = animeTalk(a.style);
  if (a.error) return a.error;
  if (over) return 'Give me a minute with that one. The rest stay as they are.';
  if (stuck && step === 'ready') return "The new one didn't come out, so I kept the one you had.";
  if (stuck) return stuck === 1 ? "One shot didn't come out. Tap it to see why, or run it again." : `${stuck} shots didn't come out. Tap one to see why, or run them again.`;
  switch (step) {
    case 'hero':
      return a.hero.who === 'me' ? 'Is that you? Say yes and I build every shot around you. Nothing else gets made until you do.' : "Is that the one? Say yes and I build every shot around them.";
    case 'drawn':
      return `These are still pictures. Play them with the song, tap any you'd change, then I make all of it move.`;
    case 'moving':
      return a.shots.every((s) => s.art) ? 'Real video now, one shot at a time. Play it: the ones that are in already move.' : a.hero.art ? `Every shot starts moving as soon as it's ${talk.made}. Tap any of them when it lands.` : `${talk.making} your hero first, so it's the same one in every shot. Then they all start to move.`;
    case 'ready':
      return saved ? "Saved. Post it while it's hot." : "Watch it through. Tap any shot you'd change.";
    default:
      return a.hero.error ?? (a.shots.some((s) => s.art) ? `Your hero stays the same in every shot. Tap any ${talk.picture} when it lands.` : `${talk.making} your hero first, so it's the same one in every shot.`);
  }
}

/** One shot being made again, with the rest standing. */
function OneShot({ label }: { label: string }) {
  return (
    <View style={styles.one} accessibilityLiveRegion="polite">
      <StageGlyph status="working" size={18} />
      <T v="callout">{label}</T>
    </View>
  );
}

/** From the first drawing to the saved file: the pictures as they land, the song under them, and one thing to do next. */
export function AnimeWork({ project }: { project: Project }) {
  const apply = useApp((s) => s.apply);
  const { height } = useWindowDimensions();
  const [open, setOpen] = useState<string>();
  const a = project.anime!;
  const step = animeStep(a);
  const talk = animeTalk(a.style);
  const n = a.shots.length;
  const drawn = a.shots.filter((s) => s.art).length;
  const moving = a.shots.filter(shotDone).length;
  const stuck = a.shots.filter((s) => s.error).length;
  const all = drawn === n;
  const exporting = project.job?.stage === 'export';
  const saved = project.exportState.done;
  const latest = latestVersion(project);
  const wide = project.formats[0] === '16:9';
  // Just one of them's being done over: say which, not how many of six.
  const making = a.shots.filter((s) => s.making);
  const again = (s: AnimeShot) => s.making === 'words' || !!s.tries;
  const over = making.length === 1 && !a.hero.making && again(making[0]) && a.shots.every((s) => s === making[0] || s.art) ? making[0] : undefined;
  const overN = over ? a.shots.indexOf(over) + 1 : 0;

  const save = async () => {
    // Before anything waits: wake the song's player while this is still the tap.
    const outcome = await runExport(project.id, prepareExportAudio(project.song));
    if (outcome === 'unpaid') openPaywall({ back: `/project/${project.id}/anime`, doing: 'export', due: videoPrice(project) });
    if (outcome === 'done') haptic.success();
  };

  const footer = exporting ? (
    <>
      <JobBar project={project} />
      {project.job?.external ? <Button label="Cancel" variant="quiet" onPress={() => cancelExport(project.id)} /> : null}
    </>
  ) : over ? (
    <OneShot label={over.making === 'words' ? `Writing shot ${overN} again` : over.making === 'art' ? `${talk.making} shot ${overN} again` : `Making shot ${overN} move`} />
  ) : step === 'hero' ? (
    <>
      <Button label={a.hero.who === 'me' ? "That's me. Build it" : "That's the one. Build it"} onPress={() => void keepHero(project.id)} />
      <Button label="Change something" variant="quiet" onPress={() => setOpen('hero')} />
    </>
  ) : step === 'drawing' || step === 'moving' ? (
    <>
      <Progress {...animeProgress(a)} />
      <DingMe />
    </>
  ) : step === 'board' ? (
    <>
      <Button label={drawn || a.hero.art ? `Keep ${talk.making.toLowerCase()}` : 'Try it again'} onPress={() => void makeAnime(project.id)} />
      {animeStarted(a) ? null : <Button label="Change the setup" variant="quiet" onPress={() => apply(project.id, rethinkAnime)} />}
    </>
  ) : step === 'drawn' ? (
    <>
      <Button label={moving || stuck ? 'Finish making it move' : 'Make it move'} onPress={() => void moveAnime(project.id)} />
      <T v="caption" c="ash" style={styles.center}>
        Turns every picture into real video. A few minutes, and I&apos;ll ding you.
      </T>
    </>
  ) : saved ? null : (
    <>
      <Button label="Save it" icon={Download} onPress={() => void save()} />
      <T v="caption" c="ash" style={styles.center}>
        Vertical, 1080p, with your song in it. Ready for TikTok, Reels and Shorts.
      </T>
    </>
  );

  const tallest = Math.round(height * 0.5);
  const player = <PlayerView project={project} effects maxHeight={tallest} label={step === 'drawn' ? 'Still pictures, before they move' : step === 'moving' ? `${moving} of ${n} moving` : undefined} />;

  return (
    <Screen header={<Header kicker={talk.name} title={a.title ? `${project.title}: ${a.title}` : project.title} fallback="/" right={<CallButton project={project} />} />} footer={footer}>
      {step === 'hero' && a.hero.art ? (
        <View style={styles.cast}>
          <MediaImage mediaId={a.hero.art.mediaId} style={StyleSheet.absoluteFill} label="Your character" />
        </View>
      ) : null}
      {!all ? null : saved && latest ? <FinishedVideo mediaId={latest.files?.[0]?.mediaId} aspect={wide ? 16 / 9 : 9 / 16} maxHeight={tallest} otherwise={player} /> : player}
      <DirectorSays line={lineFor(a, step, !!over, saved)} />

      {saved && latest ? (
        <View style={styles.block}>
          <SectionTitle>Your video</SectionTitle>
          <TitleField value={versionTitle(latest)} onChange={(title) => apply(project.id, (p) => renameVersion(p, latest.id, title))} label="Title of this video" />
          <VersionFiles project={project} version={latest} />
          <Button label="Make another one from this song" variant="secondary" onPress={() => router.replace(newAnime(project.song!, { style: a.style, city: a.city, ride: a.ride }) as never)} />
        </View>
      ) : null}

      {step === 'hero' ? null : (
      <View style={styles.block}>
        <SectionTitle detail={all ? 'Tap one to change it. The rest stay as they are.' : undefined}>The shots</SectionTitle>
        <View style={styles.grid}>
          {a.shots.map((s, i) => (
            <Tile key={s.id} shot={s} n={i + 1} wide={wide} onPress={() => setOpen(s.id)} />
          ))}
        </View>
      </View>
      )}

      {step === 'hero' ? null : (
      <Press onPress={() => setOpen('hero')} disabled={!a.hero.art} scaleTo={0.99} style={styles.hero} accessibilityLabel="The hero. Tap to change them">
        <View style={styles.heroPicture}>
          {a.hero.art ? <MediaImage mediaId={a.hero.art.mediaId} style={StyleSheet.absoluteFill} label="The hero" /> : a.hero.making ? <StageGlyph status="working" size={20} /> : null}
        </View>
        <View style={styles.flex}>
          <T v="callout">{a.hero.who === 'me' ? "The hero. That's you" : 'The hero. Tap to make it you'}</T>
          <T v="caption" c="smoke" numberOfLines={2}>
            {a.hero.look}
          </T>
        </View>
        {a.hero.art ? <ChevronRight size={18} color={color.smoke} /> : null}
      </Press>
      )}

      {all && a.style === 'game' ? (
        <View style={styles.toggleRow}>
          <View style={styles.flex}>
            <T v="callout">Game screen</T>
            <T v="caption" c="smoke">
              The map, the mission, the heat, the money and your song on the radio.
            </T>
          </View>
          <Toggle value={a.hud !== false} onChange={(on) => apply(project.id, (p) => setGameScreen(p, on))} label="Game screen" disabled={exporting} />
        </View>
      ) : null}
      {all && a.style === 'game' && a.hud !== false && !exporting ? (
        <View style={styles.block}>
          <SectionTitle detail="What people read when your song comes on in it.">On the radio</SectionTitle>
          <TitleField value={a.radio?.song ?? project.song?.title ?? ''} onChange={(song) => apply(project.id, (p) => setGameRadio(p, { song }))} label="Song name on the radio" />
          <TitleField value={a.radio?.artist ?? ''} onChange={(artist) => apply(project.id, (p) => setGameRadio(p, { artist }))} label="Artist name on the radio" placeholder="Your artist name" />
        </View>
      ) : null}

      {all && project.song?.lyrics.length ? (
        <View style={styles.toggleRow}>
          <View style={styles.flex}>
            <T v="callout">Words on screen</T>
            <T v="caption" c="smoke">
              Each one lands as it&apos;s said.
            </T>
          </View>
          <Toggle value={!!project.fx.effects.kineticLyrics} onChange={(on) => apply(project.id, (p) => setAnimeLyrics(p, on))} label="Words on screen" disabled={exporting} />
        </View>
      ) : null}

      <VersionsList project={project} skipLatest={saved} />
      {open ? <ShotSheet project={project} shotId={open} onClose={() => setOpen(undefined)} /> : null}
    </Screen>
  );
}

function Tile({ shot, n, wide, onPress }: { shot: AnimeShot; n: number; wide: boolean; onPress: () => void }) {
  const state = shot.making === 'clip' ? 'Making it move' : shot.making === 'art' ? 'Making it' : shot.making === 'words' ? 'Writing' : undefined;
  return (
    <Press onPress={onPress} disabled={!shot.art && !shot.error} style={[styles.tile, wide ? styles.tileWide : styles.tileTall]} accessibilityLabel={`Shot ${n}. ${shot.beat}${state ? `. ${state}` : ''}${shot.error ? `. ${shot.error}` : ''}`}>
      <ShotMedia shot={shot} label={shot.beat} play />
      {!shot.art ? (
        <View style={styles.waiting}>
          {shot.making ? <StageGlyph status="working" size={20} /> : null}
          <T v="caption" c={shot.making ? 'smoke' : 'ash'} style={styles.center} numberOfLines={4}>
            {shot.beat}
          </T>
        </View>
      ) : null}
      <View style={styles.badge}>
        <T v="micro">{n}</T>
      </View>
      {shot.art && state ? (
        <View style={styles.state}>
          <StageGlyph status="working" size={14} />
          <T v="micro">{state}</T>
        </View>
      ) : shot.error ? (
        <View style={[styles.state, styles.trouble]}>
          <T v="micro" c="stage">
            Take a look
          </T>
        </View>
      ) : null}
    </Press>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  center: { textAlign: 'center' },
  tabular: { fontVariant: ['tabular-nums'] },
  block: { gap: space.m },
  one: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.m, minHeight: 58 },
  progress: { gap: space.s, paddingVertical: space.s },
  progressHead: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  track: { height: 4, borderRadius: 2, backgroundColor: color.rig, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2, backgroundColor: color.accent },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  tile: { borderRadius: radius.m, overflow: 'hidden', backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
  tileTall: { width: '31.6%', aspectRatio: 9 / 16 },
  tileWide: { width: '48.6%', aspectRatio: 16 / 9 },
  waiting: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.s, padding: space.s },
  badge: { position: 'absolute', top: 6, left: 6, minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: color.scrim },
  state: { position: 'absolute', left: 6, right: 6, bottom: 6, minHeight: 26, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', borderRadius: radius.s, backgroundColor: color.scrim },
  trouble: { backgroundColor: color.chalk },
  hero: { flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.m, borderRadius: radius.m, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
  cast: { width: '100%', aspectRatio: 16 / 9, borderRadius: radius.m, overflow: 'hidden', backgroundColor: color.flat },
  heroPicture: { width: 112, aspectRatio: 16 / 9, borderRadius: radius.s, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: color.flat },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 56 },
});

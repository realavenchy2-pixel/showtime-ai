import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { videoRange } from '@/engine/actions';
import { actionOf, ANIME_SECONDS, ANIME_STYLES, animeNeeds, animePart, animeTalk, animeWords, setAnimeSetup, setAnimeWords } from '@/engine/anime';
import { formatTime } from '@/engine/director';
import { GAME_ACTIONS, GAME_CITIES } from '@/engine/game';
import { drawnKind, PRICE, usd } from '@/engine/pricing';
import { useApp } from '@/engine/store';
import type { GameActionId, GameCityId, Project } from '@/engine/types';
import { knownOver } from '@/engine/words';
import { writeAnime } from '@/lib/animeRun';
import { ANIME_PICTURE } from '@/lib/animeStyles';
import { haptic } from '@/lib/haptics';
import { hearPart } from '@/lib/hear';
import { useOwner } from '@/live/account';
import { removeMedia } from '@/media/library';
import { pickImage } from '@/media/pick';
import { pictureData } from '@/media/pictures';
import { useSongPreview } from '@/media/preview';
import { color, radius, space, type } from '@/theme/tokens';

import { Button } from '../Button';
import { Chips } from '../Chips';
import { Check, ImagePlus, Pause, Play } from '../icons';
import { MediaImage } from '../MediaImage';
import { Press } from '../Press';
import { RangeBar } from '../RangeBar';
import { Header, Screen, SectionTitle } from '../Screen';
import { StageGlyph } from '../StageGlyph';
import { T } from '../T';
import { showToast } from '../Toast';
import { DirectorSays } from './DirectorSays';

/** Somewhere to start, for a quick post: a tap fills the box and they can change it. */
const IDEAS = ['Rooftop chase in a storm', 'Me against a giant', 'From nothing to the throne', 'Racing the sun home'];
/** Kinds of ride, never a make: what they'd call it on the block. */
const RIDES = ['Old school box on big rims', 'Candy red drop top', 'Blacked out truck', 'Low exotic, loud', 'Street bike'];
/** What it has to have in it, when it's all action. */
const WILD = ['Jump a bridge while it opens', 'Straight through a glass mall', 'A tank in downtown traffic', 'Off a roof and into a drop top'];
const MISSIONS = ['Low rider cruise, then a chase under the train tracks', 'From the bus stop to the penthouse', 'Street race at midnight, the whole block watching', 'One last run, then the yacht'];

/**
 * Before the storyboard: how it's drawn, who's in it, what happens, which part of the song and its words.
 * Everything already has an answer, so a quick post is one tap on the button.
 */
export function AnimeSetup({ project }: { project: Project }) {
  const apply = useApp((s) => s.apply);
  const a = project.anime!;
  const talk = animeTalk(a.style);
  const game = a.style === 'game';
  const action = actionOf(a);
  // What they came for is the first one they see. It stays put when they try the others.
  const [first] = useState(a.style);
  const looks = [...ANIME_STYLES].sort((x, y) => Number(y.id === first) - Number(x.id === first));
  const song = project.song!;
  const range = videoRange(project);
  const set = (patch: Parameters<typeof setAnimeSetup>[1]) => apply(project.id, (p) => setAnimeSetup(p, patch));
  const preview = useSongPreview(song, { stopAt: range.end });
  const inPart = preview.time >= range.start - 0.1 && preview.time < range.end - 0.2;
  const owner = useOwner();

  // The words of a part they moved it to, once they've stopped moving it.
  useEffect(() => {
    const later = setTimeout(() => hearPart(project.id), 700);
    return () => clearTimeout(later);
  }, [project.id, range.start, range.end]);

  const words = animeWords(project);
  const [draft, setDraft] = useState<string>();
  const keepWords = () => {
    if (draft !== undefined) apply(project.id, (p) => setAnimeWords(p, draft));
    setDraft(undefined);
  };
  // Up close beats what the whole song gave it, so words that are there already wait for that too. Never on what they typed.
  const listening = draft === undefined && !knownOver(song, range) && (project.partRead === 'reading' || (project.songReadState === 'reading' && !words));
  const needs = animeNeeds(a);

  const addPhoto = async () => {
    const picked = await pickImage();
    if (!picked) return;
    // One this browser can't open would only fail later, with less to say about it.
    if (!(await pictureData((await fetch(picked.uri).then((r) => r.blob())) as Blob, 64).catch(() => undefined))) {
      void removeMedia(picked.mediaId);
      showToast("That photo couldn't be opened. Try a JPG or a screenshot of it.");
      return;
    }
    if (a.hero.photoId) void removeMedia(a.hero.photoId);
    set({ photoId: picked.mediaId });
  };

  const write = () => {
    keepWords();
    preview.pause();
    void writeAnime(project.id);
  };

  // First for somebody who came to pick a look. Last for somebody who came for the game: they've picked it.
  const styleRow = (
    <View style={styles.block}>
      <SectionTitle>{first === 'game' ? 'Rather have it drawn?' : 'How it looks'}</SectionTitle>
      <View style={styles.styles} accessibilityRole="radiogroup" accessibilityLabel="Style">
        {looks.map((s) => {
          const on = a.style === s.id;
          return (
            <Press
              key={s.id}
              onPress={() => {
                haptic.select();
                set({ style: s.id });
              }}
              style={[styles.style, on && styles.styleOn]}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${s.name}. ${s.feel}`}>
              <Image source={ANIME_PICTURE[s.id]} style={StyleSheet.absoluteFill} contentFit="cover" />
              <LinearGradient colors={['rgba(7,7,10,0)', 'rgba(7,7,10,0.86)']} style={styles.shade} />
              <View style={styles.styleText}>
                <T v="label">{s.name}</T>
                <T v="caption" numberOfLines={2}>
                  {s.feel}
                </T>
              </View>
              {on ? (
                <View style={styles.tick}>
                  <Check size={14} color={color.stage} strokeWidth={3} />
                </View>
              ) : null}
            </Press>
          );
        })}
      </View>
    </View>
  );

  return (
    <Screen
      header={<Header kicker={talk.name} title={project.title} fallback="/" />}
      footer={
        <>
          <Button label={listening ? 'Listening for the words' : 'Write the storyboard'} busy={listening} disabled={!!needs} onPress={write} />
          {listening ? <Button label={words ? 'Write it with these words' : 'Write it without the words'} variant="quiet" disabled={!!needs} onPress={write} /> : null}
          <T v="caption" c="ash" style={styles.center}>
            {needs ?? `Free. You read every shot before anything gets ${talk.made}.`}
          </T>
        </>
      }>
      <DirectorSays line={a.error ?? (action ? "One wild scene, start to finish, and it never lets up. The biggest hits land on your biggest beats, and the combo counts every one. Change anything here, or just tell me to write it." : game ? "I turn your lyrics into a mission: the job, the chase, the payday. There's a map, the heat's on you, and your song is on the radio. Change anything here, or just tell me to write it." : "No camera on this one. I write a story from your lyrics, draw it shot by shot and cut it on the beat. Change anything here, or just tell me to write it.")} />

      {first === 'game' ? null : styleRow}

      {game ? (
        <View style={styles.block}>
          <SectionTitle>What it&apos;s about</SectionTitle>
          <Chips<'words' | 'action'>
            label="What it's about"
            value={action ? 'action' : 'words'}
            onChange={(to) => set({ action: to === 'action' ? 'chase' : null })}
            options={[
              { value: 'words', label: 'My lyrics', detail: 'Every shot is the line' },
              { value: 'action', label: 'Nonstop action', detail: 'One wild scene' },
            ]}
          />
          {action ? (
            <>
              <T v="caption" c="smoke">
                Pick the scene. It runs the whole way through.
              </T>
              <Chips<GameActionId> label="The scene" value={action} onChange={(to) => set({ action: to })} options={GAME_ACTIONS.map((x) => ({ value: x.id, label: x.name, detail: x.feel }))} />
            </>
          ) : null}
        </View>
      ) : null}

      {game ? (
        <View style={styles.block}>
          <SectionTitle>The city</SectionTitle>
          <Chips<GameCityId> label="City" value={a.city ?? 'song'} onChange={(city) => set({ city })} options={GAME_CITIES.map((c) => ({ value: c.id, label: c.name, detail: c.feel }))} />
        </View>
      ) : null}

      {game ? (
        <View style={styles.block}>
          <SectionTitle detail="It's the same one in every shot. Leave it blank and I pick one that fits the song.">Your ride</SectionTitle>
          <TextInput
            value={a.ride ?? ''}
            onChangeText={(ride) => set({ ride })}
            placeholder="What are you driving? Say the color too"
            placeholderTextColor={color.ash}
            style={styles.input}
            maxLength={160}
            accessibilityLabel="What you drive in the game"
          />
          <Ideas from={RIDES} onPick={(ride) => set({ ride })} />
        </View>
      ) : null}

      <View style={styles.block}>
        <SectionTitle>Who&apos;s the hero</SectionTitle>
        <Chips<'made' | 'me'>
          label="Hero"
          value={a.hero.who}
          onChange={(who) => set({ who })}
          options={[
            { value: 'made', label: 'Made for the song', detail: 'I come up with them' },
            { value: 'me', label: 'Me', detail: 'From one photo of you' },
          ]}
        />
        {a.hero.error ? (
          <T v="caption" c="accentText">
            {a.hero.error}
          </T>
        ) : null}
        {a.hero.who === 'me' ? (
          <View style={styles.photoRow}>
            <Press onPress={() => void addPhoto()} style={styles.photo} accessibilityLabel={a.hero.photoId ? 'Change the photo' : 'Add a photo of you'}>
              {a.hero.photoId ? <MediaImage mediaId={a.hero.photoId} style={StyleSheet.absoluteFill} label="Your photo" /> : <ImagePlus size={24} color={color.chalk} />}
            </Press>
            <View style={styles.flex}>
              <T v="callout">{a.hero.photoId ? 'Tap it to use another one' : 'Add a photo of you'}</T>
              <T v="caption" c="smoke">
                Your face, looking at the camera, light on you. {game ? "It's only used to make your character." : "It's only used to draw you."}
              </T>
              {a.hero.photoId ? (
                <Press
                  onPress={() => {
                    haptic.select();
                    set({ mine: !a.hero.mine });
                  }}
                  style={styles.promise}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: !!a.hero.mine }}
                  accessibilityLabel="This is me, and I'm 18 or older">
                  <View style={[styles.box, a.hero.mine && styles.boxOn]}>{a.hero.mine ? <Check size={14} color={color.stage} strokeWidth={3} /> : null}</View>
                  <T v="callout" style={styles.flex}>
                    This is me, and I&apos;m 18 or older
                  </T>
                </Press>
              ) : null}
            </View>
          </View>
        ) : null}
        <TextInput
          value={a.hero.asked ?? ''}
          onChangeText={(asked) => set({ asked })}
          placeholder={a.hero.who === 'me' ? 'What are you wearing in it?' : game ? 'Any wishes? A varsity jacket, gold chains' : 'Any wishes? A white coat, a wolf'}
          placeholderTextColor={color.ash}
          style={styles.input}
          maxLength={400}
          accessibilityLabel="What the hero should look like"
        />
      </View>

      <View style={styles.block}>
        <SectionTitle detail={action ? 'Leave it blank and I go as big as the song does.' : 'Leave it blank and I take it from your lyrics.'}>{action ? 'Anything it has to have' : 'What happens'}</SectionTitle>
        <TextInput
          value={a.idea ?? ''}
          onChangeText={(idea) => set({ idea })}
          placeholder={action ? 'The part people rewind for' : 'What do you see when you hear it?'}
          placeholderTextColor={color.ash}
          style={[styles.input, styles.tall]}
          multiline
          maxLength={600}
          accessibilityLabel="What happens in it"
        />
        <Ideas from={action ? WILD : game ? MISSIONS : IDEAS} onPick={(idea) => set({ idea })} />
      </View>

      <View style={styles.block}>
        <SectionTitle>The part of the song</SectionTitle>
        <Chips<number>
          label="Length"
          value={a.seconds}
          onChange={(seconds) => set({ seconds })}
          options={ANIME_SECONDS.map((n) => ({ value: n, label: `${n} seconds`, detail: owner ? undefined : usd(PRICE[drawnKind(n)]), disabled: song.durationSec < n - 2 }))}
        />
        <RangeBar song={song} range={range} mode="window" playhead={preview.playing ? preview.time : undefined} onChange={(r) => animePart(song, a.seconds, r.start).start !== range.start && set({ from: r.start })} />
        <View style={styles.playRow}>
          <Press
            onPress={() => {
              haptic.select();
              if (preview.playing) preview.pause();
              else preview.play(inPart ? undefined : range.start);
            }}
            disabled={!preview.ready}
            style={[styles.play, !preview.ready && styles.off]}
            accessibilityLabel={preview.playing ? 'Pause the song' : 'Play this part'}>
            {preview.playing ? <Pause size={18} color={color.stage} /> : <Play size={18} color={color.stage} />}
          </Press>
          <T v="callout" style={styles.tabular}>{`${formatTime(range.start)} to ${formatTime(range.end)}`}</T>
          <T v="caption" c="smoke">{`${a.shots.length} shots`}</T>
        </View>
      </View>

      <View style={styles.block}>
        <SectionTitle detail={listening ? (words ? "I'm listening closer. These might change." : undefined) : words ? `Fix any I heard wrong. They ${action ? '' : 'steer the story and '}go on screen.` : `I couldn't make these out. Type them, a line at a time, and ${action ? 'they go on screen' : 'I match the action to them'}.`}>The words in it</SectionTitle>
        {listening && !words ? (
          <View style={styles.listening}>
            <StageGlyph status="working" size={18} />
            <T v="callout" c="smoke">
              Listening to your song
            </T>
          </View>
        ) : (
          <TextInput
            value={draft ?? words}
            onChangeText={setDraft}
            onBlur={keepWords}
            placeholder="No words in this part"
            placeholderTextColor={color.ash}
            style={[styles.input, styles.words]}
            multiline
            maxLength={1200}
            accessibilityLabel="The words in this part of the song"
          />
        )}
      </View>

      {first === 'game' ? styleRow : null}
    </Screen>
  );
}

/** Something to start from under a box: a tap fills it in. */
function Ideas({ from, onPick }: { from: string[]; onPick: (idea: string) => void }) {
  return (
    <View style={styles.ideas}>
      {from.map((idea) => (
        <Press
          key={idea}
          onPress={() => {
            haptic.select();
            onPick(idea);
          }}
          style={styles.idea}
          accessibilityLabel={`Use this: ${idea}`}>
          <T v="caption">{idea}</T>
        </Press>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  center: { textAlign: 'center' },
  tabular: { fontVariant: ['tabular-nums'] },
  block: { gap: space.m },
  styles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  style: { width: '48.8%', aspectRatio: 0.86, borderRadius: radius.m, overflow: 'hidden', borderWidth: 2, borderColor: color.hairline, backgroundColor: color.flat, justifyContent: 'flex-end' },
  styleOn: { borderColor: color.chalk },
  shade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '62%' },
  styleText: { padding: space.m, gap: 2 },
  tick: { position: 'absolute', top: space.s, right: space.s, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: color.chalk },
  photoRow: { flexDirection: 'row', gap: space.m },
  photo: { width: 92, height: 92, borderRadius: radius.m, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairlineStrong },
  promise: { flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 44 },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: color.smoke, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: color.chalk, borderColor: color.chalk },
  input: { ...type.body, color: color.chalk, minHeight: 48, paddingHorizontal: space.l, paddingVertical: space.m, borderRadius: radius.m, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
  tall: { minHeight: 84, textAlignVertical: 'top' },
  words: { minHeight: 128, textAlignVertical: 'top' },
  ideas: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  idea: { minHeight: 36, justifyContent: 'center', paddingHorizontal: space.m, borderRadius: radius.pill, borderWidth: 1, borderColor: color.hairlineStrong },
  playRow: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  play: { width: 44, height: 44, borderRadius: 22, backgroundColor: color.chalk, alignItems: 'center', justifyContent: 'center' },
  off: { opacity: 0.4 },
  listening: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 48, paddingHorizontal: space.l, borderRadius: radius.m, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
});

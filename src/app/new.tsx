import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { SnippetDoors } from '@/components/anime/SnippetDoors';
import type { SongAsk } from '@/components/AskForSong';
import { Button } from '@/components/Button';
import { Chips } from '@/components/Chips';
import { useTalk } from '@/components/director/useTalk';
import { ChevronDown, ChevronRight, ChevronUp } from '@/components/icons';
import { InsideApp, useInsideApp } from '@/components/InsideApp';
import { Press } from '@/components/Press';
import { Header, Screen } from '@/components/Screen';
import { SongForm, songChoiceReady, type SongChoice } from '@/components/SongForm';
import { T } from '@/components/T';
import { showToast } from '@/components/Toast';
import { setFormat } from '@/engine/actions';
import { ANIME_SECONDS } from '@/engine/anime';
import { HOOK_SECONDS } from '@/engine/hook';
import { ago } from '@/engine/memory';
import { PRICE, priceLine, usd } from '@/engine/pricing';
import { quickSetup, type QuickWhere } from '@/engine/quickstart';
import { useApp } from '@/engine/store';
import type { AnimeStyleId, Format, Song } from '@/engine/types';
import { hasSaved } from '@/engine/versions';
import { newAnime } from '@/lib/animeRun';
import { ANIME_PICTURE } from '@/lib/animeStyles';
import { haptic } from '@/lib/haptics';
import { hearSong } from '@/lib/hear';
import { goShoot, newHook } from '@/lib/hookRun';
import { firstName } from '@/lib/names';
import { openPaywall } from '@/lib/paying';
import { lockQuickPlan } from '@/lib/quickLock';
import { owed, useAnimeOn, useBuying, useFreeHook, useNeedsAccount, useOwner, useSwitchOpens } from '@/live/account';
import { moveCallTo, readyCall } from '@/live/call';
import { useDirector } from '@/live/cast';
import { useMemory, useTheirName } from '@/live/memory';
import { goLive } from '@/live/session';
import { canCutOut } from '@/media/cutouts';
import { color, radius, space } from '@/theme/tokens';

/** What this one's going to be. A hook, unless they came for something else. */
type Make = 'nova' | 'hook' | 'white' | 'part' | 'video' | 'band' | 'quick' | 'self' | 'new' | 'game' | 'anime';
const MAKES: Make[] = ['nova', 'hook', 'white', 'part', 'video', 'band', 'quick', 'self', 'new', 'game', 'anime'];
const TITLES: Partial<Record<Make, string>> = { white: 'White room', video: 'The full video', band: 'Live band', part: 'Pick the part', game: 'Make it a video game', anime: 'Make it anime' };

/**
 * New video: one line and one button. The song goes in, the director hears it, and it goes straight on to the camera:
 * nobody's asked what they're making, because it's a hook. Everything else there is to make waits under More ways,
 * and that's only here for somebody who's finished one. Picked there, it's still the same page with the same button.
 */
export default function NewVideoScreen() {
  const createProject = useApp((s) => s.createProject);
  const apply = useApp((s) => s.apply);
  const projects = useApp((s) => s.projects);
  const order = useApp((s) => s.order);
  // Vertical first: most artists post to TikTok and Reels.
  const [choice, setChoice] = useState<SongChoice>({ formats: ['9:16'] });
  const [seconds, setSeconds] = useState<number>(HOOK_SECONDS[0]);
  const [more, setMore] = useState(false);
  const freeHook = useFreeHook();
  const owner = useOwner();
  const closed = useBuying() === 'closed';
  const needsAccount = useNeedsAccount();
  const opens = useSwitchOpens();
  const anime = useAnimeOn();
  const asked = useLocalSearchParams<{ make?: string }>().make;
  const director = useDirector();
  const { can, signIn, talk } = useTalk();
  const stuck = useInsideApp();
  const theirName = useTheirName();
  const { videos } = useMemory();
  const [now] = useState(() => Date.now());
  /** The other ways to make one, once they've made one. */
  const ways = useMemo(() => owner || hasSaved(order.map((id) => projects[id]).filter(Boolean)), [order, owner, projects]);
  // The first one's a hook, with nothing to say or pick. After that they tell the director what they want.
  const wanted = MAKES.find((m) => m === asked) ?? (ways ? 'nova' : 'hook');
  // The white room's made on this device, so it's only offered where it can be.
  const [canWhite] = useState(canCutOut);
  const make: Make = ((wanted === 'game' || wanted === 'anime') && !anime) || (wanted === 'new' && opens) || (wanted === 'white' && !canWhite) ? 'hook' : wanted;
  /** The one button under it: the other way in. */
  const flip: Make = make === 'nova' ? 'hook' : 'nova';
  const drawn = make === 'game' || make === 'anime';
  const name = director ? firstName(director.name) : 'Your director';

  const create = (song: Song, path: 'ai' | 'vision') => {
    const id = createProject({ song, formats: choice.formats, path, approveEachStep: false });
    goLive(id);
    hearSong(id);
    // They were already talking: the director keeps going, about this video now.
    moveCallTo(id);
    return id;
  };
  /** Planning it for real takes an account. Their song and picks are saved first, so nothing is asked twice. */
  const toSignIn = (back: string) => router.replace(`/signin?next=${encodeURIComponent(back)}`);

  /** Straight to the camera, whoever they are: signing in waits until there's something to keep. */
  const shootHook = (song: Song, from?: number) => {
    const id = newHook(song, { format: choice.formats[0], from, seconds: make === 'part' ? seconds : HOOK_SECONDS[0], preset: make === 'white' ? 'white' : undefined });
    if (!id) {
      showToast("That song didn't come out right. Try it again, or another file.");
      return false;
    }
    // The white room's set up on the camera itself: it shows them the room, then every bit.
    goShoot(id, can && !signIn && make !== 'white' ? talk : undefined);
  };

  /** The talk. Without a director to call, it's the plan page, where they ask the same things. */
  const planTogether = (song: Song) => {
    const id = create(song, 'ai');
    if (can) {
      talk(id);
      if (!needsAccount) router.replace(`/project/${id}`);
    } else if (needsAccount) toSignIn(`/project/${id}`);
    else router.replace(`/project/${id}`);
  };

  /** The director plans all of it and nobody's asked anything. */
  const planForMe = (song: Song, where: QuickWhere) => {
    const id = create(song, 'ai');
    apply(id, (p) => quickSetup(p, where));
    if (needsAccount) return toSignIn(`/project/${id}?go=1`);
    const latest = useApp.getState().projects[id];
    router.replace(`/project/${id}`);
    const due = owed(latest);
    if (due) {
      // The plan is filled in and waits: after paying, one tap locks it.
      showToast(`${priceLine(latest)}. Your plan's saved.`);
      openPaywall({ back: `/project/${id}`, doing: 'plan', due });
      return;
    }
    lockQuickPlan(id);
  };

  /** On the mic with a band behind them, or planned by them: the page after this one asks the rest. */
  const planOnPage = (song: Song, path: 'ai' | 'vision') => {
    const id = create(song, path);
    if (path === 'ai') apply(id, (p) => setFormat(p, { mode: 'band', preset: 'patio' }));
    if (needsAccount) return toSignIn(`/project/${id}`);
    router.replace(`/project/${id}`);
  };

  /** No shoot: they go straight to how it's drawn. Setting it up is free, so signing in waits until there's something to write. */
  const drawIt = (song: Song, style?: AnimeStyleId) => router.replace(newAnime(song, { style }) as never);

  /** The song's in. On to it. */
  const goOn = (song: Song): boolean | void => {
    if (make === 'hook' || make === 'white') return shootHook(song);
    if (make === 'video' || make === 'nova') return planTogether(song);
    if (make === 'band') return planOnPage(song, 'ai');
    if (make === 'self') return planOnPage(song, 'vision');
    if (make === 'quick') return planForMe(song, 'real');
    if (make === 'new') return planForMe(song, 'new');
    if (drawn) return drawIt(song, make === 'game' ? 'game' : undefined);
  };

  /** Only a hook is ever the free one. */
  const hook = make === 'hook' || make === 'part' || make === 'white';
  const price = (dollars: number) => (owner ? undefined : freeHook && dollars === PRICE.hook ? 'Free' : usd(dollars));
  const costs = hook ? PRICE.hook : make === 'new' ? PRICE.minute : PRICE.video;
  // Somebody who's never been here is about to hand over a song nobody's heard.
  const theirs = needsAccount && !drawn ? "\nIt stays yours. Nothing gets posted unless you post it." : '';
  const said = owner
    ? 'Nothing is charged here.'
    : (needsAccount || freeHook) && hook
      ? 'Your first one is free.'
      : drawn
        ? `${usd(PRICE.anime)} for 15 seconds, ${usd(PRICE.anime30)} for 30.`
        : make === 'new'
          ? `${usd(costs)}.`
          : closed
            ? `${usd(costs)}, and paying isn't open yet. Shoot it now, save it when it is.`
            : `${usd(costs)} when you save it.`;
  const under = `MP3, WAV or M4A. ${said}${theirs}`;

  const [last] = videos;
  const hello = theirName ? `${firstName(theirName)}, drop` : 'Drop';
  const ask: SongAsk = {
    hook: last
      ? // They've done this before: the director knows them, and what the last one was.
        { line: `${theirName ? `${firstName(theirName)}, you're` : "You're"} back.\nDrop the next one.`, detail: `Last one was ${last.title}, ${ago(last.at, now)}.` }
      : { line: "Drop the song.\nI'll take the hook." },
    nova: { line: `${hello} the song.\nTell me what you want to shoot.`, detail: 'A video, a snippet, a live band, a video game. You say it, I plan it, and we shoot it together.' },
    white: { line: `${hello} the song.\nI clear the room.`, detail: 'Nothing behind you but white, money coming down. Shot in your own room, in four quick shots.' },
    part: { line: `${hello} the song.\nYou pick the part.` },
    video: { line: `${hello} the song.\nI hear it, then we plan it.`, detail: 'You say what you see, I say what I see, and we shoot it scene by scene. Up to 6 reels come out of it.' },
    band: { line: `${hello} the song.\nI set up the band.`, detail: opens ? 'You on the mic, your band behind you, one take.' : "You on the mic, a band behind you playing what's in your song. One take." },
    quick: { line: `${hello} the song.\nI plan all of it.`, detail: 'A few scenes, right where you are. Nothing to answer.' },
    self: { line: `${hello} the song.\nThe rest is your vision.`, detail: 'You type it, I lay it out.' },
    new: { line: `${hello} the song.\nI put you somewhere new.`, detail: 'Shoot in any room. I switch you into rooftops, stages, anywhere.' },
    game: { line: `${hello} the song.\nI build the game.`, detail: 'A mission from your lyrics, or nonstop action, cut on the beat. No camera.', picture: ANIME_PICTURE.game },
    anime: { line: `${hello} the song.\nI draw the anime.`, detail: 'Original action drawn to your words, cut on the beat. No camera.', picture: ANIME_PICTURE.gloss },
  }[make];

  const pick = (to: Make) => {
    haptic.select();
    setMore(false);
    router.setParams({ make: to });
  };
  const picking = make === 'part' && !!choice.song;

  return (
    <Screen
      header={<Header title={TITLES[make] ?? 'New video'} close />}
      footer={picking ? <Button label="Shoot this part" onPress={() => songChoiceReady(choice) && shootHook(choice.song, choice.from)} /> : undefined}>
      {stuck ? <InsideApp app={stuck} card /> : null}
      <SongForm
        // Another way to make it is another page: nothing half done comes along.
        key={make}
        value={choice}
        onChange={setChoice}
        seconds={drawn ? ANIME_SECONDS[0] : seconds}
        lengths={make === 'part' ? HOOK_SECONDS : undefined}
        onSeconds={setSeconds}
        ask={{ ...ask, under, short: more }}
        onSong={make === 'part' ? undefined : goOn}
        // The director's on as soon as it's heard: this tap is what lets their voice play then.
        onTap={can && !signIn && (make === 'hook' || make === 'part' || make === 'video' || make === 'nova') ? readyCall : undefined}
      />
      {make === 'hook' || make === 'nova' || drawn ? null : (
        <Chips<Format>
          label="How you're shooting it"
          value={choice.formats[0]}
          onChange={(f) => setChoice((c) => ({ ...c, formats: [f] }))}
          options={[
            { value: '9:16', label: 'Vertical', detail: 'TikTok, Reels, Shorts' },
            { value: '16:9', label: 'Wide', detail: 'YouTube' },
          ]}
        />
      )}
      {ways && !picking ? (
        <>
          {can && !more ? <Button label={flip === 'hook' ? 'Just shoot my hook' : `Tell ${name} what you want`} variant="secondary" onPress={() => pick(flip)} /> : null}
          <Press
            onPress={() => {
              haptic.select();
              setMore((on) => !on);
            }}
            style={styles.more}
            accessibilityState={{ expanded: more }}
            accessibilityLabel="Start from a preset">
            <T v="callout" c="smoke">
              Start from a preset
            </T>
            {more ? <ChevronUp size={18} color={color.smoke} /> : <ChevronDown size={18} color={color.smoke} />}
          </Press>
          {more ? (
            <View style={styles.list}>
              {make === 'hook' || can ? null : <Door title="Shoot my hook" detail="One take of the part that hits, right where you are." price={price(PRICE.hook)} onPress={() => pick('hook')} />}
              {canWhite && make !== 'white' ? <Door title="White room" detail="Nothing behind you but white, money coming down. Four quick shots, in your own room." price={price(PRICE.hook)} onPress={() => pick('white')} /> : null}
              <Door title="Pick the part myself" detail="Any 15 or 30 seconds of it. Same one take." price={price(PRICE.hook)} onPress={() => pick('part')} />
              {can ? null : <Door title={`Plan the full video with ${name}`} detail="A talk, a storyboard, and you shoot it together. Reels come out of it." price={price(PRICE.video)} onPress={() => pick('video')} />}
              {anime ? <SnippetDoors price={owner ? undefined : `From ${usd(PRICE.anime)}`} onPick={pick} /> : null}
              <Door title="Live band" detail={opens ? 'You on the mic, your band behind you, one take.' : 'You on the mic, a band behind you, one take.'} price={price(PRICE.video)} onPress={() => pick('band')} />
              <Door title="Plan it for me" detail="A few scenes, right where you are. Nothing to answer." price={price(PRICE.video)} onPress={() => pick('quick')} />
              {opens ? null : <Door title="Put me somewhere new" detail="Shoot in any room. I switch you into rooftops, stages, anywhere." price={owner ? undefined : usd(PRICE.minute)} onPress={() => pick('new')} />}
              <Door title="I'll plan it myself" detail="Your vision, scene by scene." price={price(PRICE.video)} onPress={() => pick('self')} />
            </View>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

/** One way to make it. */
function Door({ title, detail, price, disabled, onPress }: { title: string; detail: string; price?: string; disabled?: boolean; onPress: () => void }) {
  return (
    <Press onPress={onPress} disabled={disabled} scaleTo={0.98} style={styles.door} accessibilityRole="button" accessibilityLabel={`${title}. ${detail}${price ? ` ${price}` : ''}`}>
      <View style={styles.flex}>
        <T v="label" c={disabled ? 'smoke' : 'chalk'}>
          {title}
        </T>
        <T v="caption" c={disabled ? 'ash' : 'smoke'}>
          {detail}
        </T>
      </View>
      {price ? (
        <T v="callout" c={disabled ? 'ash' : 'chalk'}>
          {price}
        </T>
      ) : null}
      {disabled ? null : <ChevronRight size={18} color={color.smoke} />}
    </Press>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0, gap: 2 },
  door: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 76, paddingHorizontal: space.l, paddingVertical: space.m, borderRadius: radius.m, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairlineStrong },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.s, minHeight: 44 },
  list: { gap: space.m },
});

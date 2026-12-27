import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AnimeCard } from '@/components/anime/AnimeCard';
import { DirectorSays } from '@/components/anime/DirectorSays';
import { Button } from '@/components/Button';
import { Chips } from '@/components/Chips';
import { DirectorCard } from '@/components/director/DirectorCard';
import { useTalk } from '@/components/director/useTalk';
import { ChevronDown, ChevronRight, ChevronUp } from '@/components/icons';
import { InsideApp, useInsideApp } from '@/components/InsideApp';
import { Press } from '@/components/Press';
import { Header, Screen } from '@/components/Screen';
import { SongForm, songChoiceReady, type SongChoice } from '@/components/SongForm';
import { T } from '@/components/T';
import { showToast } from '@/components/Toast';
import { ANIME_SECONDS } from '@/engine/anime';
import { HOOK_SECONDS } from '@/engine/hook';
import { PRICE, priceLine, usd } from '@/engine/pricing';
import { setFormat } from '@/engine/actions';
import { QUICK_SECONDS, quickSetup, type QuickWhere } from '@/engine/quickstart';
import { useApp } from '@/engine/store';
import type { AnimeStyleId, Format } from '@/engine/types';
import { newAnime } from '@/lib/animeRun';
import { haptic } from '@/lib/haptics';
import { hearSong } from '@/lib/hear';
import { goShoot, newHook } from '@/lib/hookRun';
import { firstName } from '@/lib/names';
import { openPaywall } from '@/lib/paying';
import { lockQuickPlan } from '@/lib/quickLock';
import { owed, useAnimeOn, useFreeVideo, useNeedsAccount, useOwner, useSwitchOpens } from '@/live/account';
import { moveCallTo } from '@/live/call';
import { useDirector } from '@/live/cast';
import { goLive } from '@/live/session';
import { color, radius, space } from '@/theme/tokens';

/**
 * New video: the song, then one of two doors, and the director's behind both. The hook is one take right now:
 * they look at you, fix one thing and call the roll. The full video is a talk first: they've heard the song,
 * you say what you see, they say what they see, and then you shoot it scene by scene. Every other way to make
 * one is a tap below.
 */
export default function NewVideoScreen() {
  const createProject = useApp((s) => s.createProject);
  const apply = useApp((s) => s.apply);
  // Vertical first: most artists post to TikTok and Reels.
  const [choice, setChoice] = useState<SongChoice>({ formats: ['9:16'] });
  const [seconds, setSeconds] = useState<number>(HOOK_SECONDS[0]);
  const [more, setMore] = useState(false);
  const freeVideo = useFreeVideo();
  const owner = useOwner();
  const needsAccount = useNeedsAccount();
  const opens = useSwitchOpens();
  // Came here for an anime snippet: the song is all it takes.
  const anime = useAnimeOn();
  const make = useLocalSearchParams<{ make?: string }>().make;
  const game = make === 'game';
  const drawn = (make === 'anime' || game) && anime;
  const director = useDirector();
  const { can, signIn, talk } = useTalk();
  const stuck = useInsideApp();
  const song = choice.song;
  const name = director ? firstName(director.name) : undefined;

  const create = (path: 'ai' | 'vision') => {
    if (!songChoiceReady(choice)) return undefined;
    const id = createProject({ song: choice.song, formats: choice.formats, path, approveEachStep: false });
    goLive(id);
    hearSong(id);
    // They were already talking: the director keeps going, about this video now.
    moveCallTo(id);
    return id;
  };
  /** Planning it for real takes an account. Their song and picks are saved first, so nothing is asked twice. */
  const toSignIn = (back: string) => router.replace(`/signin?next=${encodeURIComponent(back)}`);

  /** Straight to the camera, whoever they are: signing in waits until there's something to keep. */
  const shootHook = () => {
    if (!song) return;
    const id = newHook(song, { format: choice.formats[0], from: choice.from, seconds });
    if (!id) return showToast("That song isn't ready yet. Give it a second.");
    haptic.confirm();
    // Started inside the tap, so the browser lets the director's voice play.
    goShoot(id, can && !signIn ? talk : undefined);
  };

  /** The talk. Without a director to call, it's the plan page, where they ask the same things. */
  const planTogether = () => {
    const id = create('ai');
    if (!id) return;
    haptic.confirm();
    if (can) {
      talk(id);
      if (!needsAccount) router.replace(`/project/${id}`);
    } else if (needsAccount) toSignIn(`/project/${id}`);
    else router.replace(`/project/${id}`);
  };

  /** The director plans all of it and nobody's asked anything. */
  const planForMe = (where: QuickWhere) => {
    const id = create('ai');
    if (!id) return;
    haptic.confirm();
    apply(id, (p) => quickSetup(p, where, choice.from));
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

  /** On the mic with a band behind them: the room and the lineup are the first things on the plan. */
  const liveBand = () => {
    const id = create('ai');
    if (!id) return;
    haptic.confirm();
    apply(id, (p) => setFormat(p, { mode: 'band', preset: 'patio' }));
    if (needsAccount) return toSignIn(`/project/${id}`);
    router.replace(`/project/${id}`);
  };

  const planMyself = () => {
    const id = create('vision');
    if (!id) return;
    haptic.select();
    if (needsAccount) return toSignIn(`/project/${id}`);
    router.replace(`/project/${id}`);
  };

  /** No shoot: they go straight to how it's drawn. Setting it up is free, so signing in waits until there's something to write. */
  const drawIt = (style?: AnimeStyleId) => {
    if (!song) return;
    haptic.confirm();
    router.replace(newAnime(song, { from: choice.from, style }) as never);
  };

  const price = (dollars: number) => (owner ? undefined : freeVideo ? 'Free' : usd(dollars));

  return (
    <Screen header={<Header title={drawn ? (game ? 'New game snippet' : 'Anime or video game') : 'New video'} close />} footer={drawn && song ? <Button label="Next" onPress={() => drawIt(game ? 'game' : undefined)} /> : undefined}>
      {stuck ? <InsideApp app={stuck} card /> : null}
      {drawn ? (
        song ? null : <DirectorSays line={game ? 'Bring me the song. I turn your lyrics into missions in an open world, cut on the beat. No camera.' : 'Bring me the song. I turn your lyrics into anime or a video game, cut on the beat. No camera.'} />
      ) : (
        <DirectorCard line={song ? "That's the part that hits. Give me one take of it, or let's talk about the whole thing." : 'Bring me the song. I listen to it first, then we shoot.'} quiet={!!song} />
      )}
      <SongForm value={choice} onChange={setChoice} seconds={drawn ? ANIME_SECONDS[0] : seconds} lengths={drawn ? undefined : HOOK_SECONDS} onSeconds={setSeconds} />
      {song && !drawn ? (
        <>
          <Door
            main
            title="Shoot my hook"
            detail={`One take, right where you are. ${can && !signIn && name ? `${name} fixes your light and calls the roll` : 'Cut on the beat, graded, your words on it'}. Ready to post in a few minutes.`}
            price={price(PRICE.hook)}
            onPress={shootHook}
          />
          <Door
            title={can && name ? `Plan the full video with ${name}, your director` : 'Plan the full video'}
            detail={`${can && name ? `${name} listens to your song first. You say what you see, ${name} says what's next, and you shoot it together.` : 'Your director plans it with you, scene by scene.'} Comes with the full video and up to 6 reels chopped out of it.`}
            price={price(PRICE.video)}
            onPress={planTogether}
          />
          <Chips<Format>
            label="How you're shooting it"
            value={choice.formats[0]}
            onChange={(f) => setChoice((c) => ({ ...c, formats: [f] }))}
            options={[
              { value: '9:16', label: 'Vertical', detail: 'TikTok, Reels, Shorts' },
              { value: '16:9', label: 'Wide', detail: 'YouTube' },
            ]}
          />
          <Press
            onPress={() => {
              haptic.select();
              setMore((on) => !on);
            }}
            style={styles.more}
            accessibilityState={{ expanded: more }}
            accessibilityLabel="More ways to make it">
            <T v="callout" c="smoke">
              More ways: live band, anime, video game
            </T>
            {more ? <ChevronUp size={18} color={color.smoke} /> : <ChevronDown size={18} color={color.smoke} />}
          </Press>
          {more ? (
            <View style={styles.list}>
              <Door title="Live band" detail={opens ? `You on the mic, your band behind you, one take. No band? I put one behind you from ${opens}.` : "You on the mic, a band behind you playing what's in your song. One take."} price={price(PRICE.video)} onPress={liveBand} />
              <Door title="Plan it for me" detail={`${QUICK_SECONDS} seconds in a few scenes, right where you are. Nothing to answer.`} price={price(PRICE.video)} onPress={() => planForMe('real')} />
              <Door title="Put me somewhere new" detail={opens ? `Rooftops, stages, anywhere, from any room. Opens in ${opens}.` : 'Shoot in any room. I switch you into rooftops, stages, anywhere.'} price={opens ? 'Soon' : owner ? undefined : usd(PRICE.minute)} disabled={!!opens} onPress={() => planForMe('new')} />
              <Door title="I'll plan it myself" detail="Your vision, scene by scene. You type it, I lay it out." price={price(PRICE.video)} onPress={planMyself} />
              {anime ? <AnimeCard title="Make it anime" line="No camera. I draw original action to your lyrics, cut on the beat." price={owner ? undefined : usd(PRICE.anime)} onPress={() => drawIt()} /> : null}
              {anime ? <AnimeCard title="Make it a video game" line="No camera. You in an open world city: chases, low riders and missions from your lyrics." picture="game" price={owner ? undefined : usd(PRICE.anime)} onPress={() => drawIt('game')} /> : null}
            </View>
          ) : null}
          <T v="caption" c="ash">
            {owner ? 'Your studio: nothing is charged.' : needsAccount ? 'Your first one is free. You sign in when you keep it.' : freeVideo ? 'Your first one is free, whichever you pick.' : 'You pay when you save it, once. Touch-ups are free.'}
          </T>
        </>
      ) : null}
    </Screen>
  );
}

/** One way to make it. The main one is pink; the rest wait their turn. */
function Door({ title, detail, price, main, disabled, onPress }: { title: string; detail: string; price?: string; main?: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <Press onPress={onPress} disabled={disabled} scaleTo={0.98} style={[styles.door, main ? styles.doorMain : styles.doorOther]} accessibilityRole="button" accessibilityLabel={`${title}. ${detail}${price ? ` ${price}` : ''}`}>
      <View style={styles.flex}>
        <T v="label" c={main ? 'ink' : disabled ? 'smoke' : 'chalk'}>
          {title}
        </T>
        <T v="caption" c={main ? 'ink' : disabled ? 'ash' : 'smoke'}>
          {detail}
        </T>
      </View>
      {price ? (
        <T v="callout" c={main ? 'ink' : disabled ? 'ash' : 'chalk'}>
          {price}
        </T>
      ) : null}
      {disabled ? null : <ChevronRight size={18} color={main ? color.ink : color.smoke} />}
    </Press>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0, gap: 2 },
  door: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 84, paddingHorizontal: space.l, paddingVertical: space.m, borderRadius: radius.m },
  doorMain: { backgroundColor: color.accent },
  doorOther: { backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairlineStrong },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.s, minHeight: 44 },
  list: { gap: space.m },
});

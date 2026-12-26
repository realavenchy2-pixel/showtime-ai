import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AnimeCard } from '@/components/anime/AnimeCard';
import { DirectorSays } from '@/components/anime/DirectorSays';
import { Button } from '@/components/Button';
import { DirectorAvatar } from '@/components/director/DirectorAvatar';
import { DirectorCard } from '@/components/director/DirectorCard';
import { useTalk } from '@/components/director/useTalk';
import { FormatPick } from '@/components/FormatPick';
import { ChevronRight, Video } from '@/components/icons';
import { InsideApp, useInsideApp } from '@/components/InsideApp';
import { Press } from '@/components/Press';
import { Header, Screen } from '@/components/Screen';
import { SongForm, songChoiceReady, type SongChoice } from '@/components/SongForm';
import { T } from '@/components/T';
import { showToast } from '@/components/Toast';
import { pickPart } from '@/engine/actions';
import { ANIME_SECONDS } from '@/engine/anime';
import { priceLine } from '@/engine/pricing';
import { quickPart, quickPitch, quickSetup, type QuickWhere } from '@/engine/quickstart';
import { useApp } from '@/engine/store';
import { newAnime } from '@/lib/animeRun';
import { haptic } from '@/lib/haptics';
import { lockQuickPlan } from '@/lib/quickLock';
import { firstName } from '@/lib/names';
import { openPaywall } from '@/lib/paying';
import { shortOfCredits, useAnimeOn, useFreeVideo, useNeedsAccount, useOwner, useSwitchOpens } from '@/live/account';
import { moveCallTo } from '@/live/call';
import { useDirector } from '@/live/cast';
import { goLive } from '@/live/session';
import { color, radius, space } from '@/theme/tokens';

/**
 * New video: the song, then one tap. The director listens and proposes the video (the strongest
 * 30 seconds, in scenes); the artist picks the format and where it happens, and lands on the shoot
 * with every scene planned. Planning it by hand, or talking it through with the director first, is a
 * tap away.
 */
export default function NewVideoScreen() {
  const createProject = useApp((s) => s.createProject);
  const apply = useApp((s) => s.apply);
  // Vertical first: most artists post to TikTok and Reels.
  const [choice, setChoice] = useState<SongChoice>({ formats: ['9:16'] });
  const freeVideo = useFreeVideo();
  const owner = useOwner();
  const needsAccount = useNeedsAccount();
  const opens = useSwitchOpens();
  // Came here for an anime snippet: the song is all it takes.
  const anime = useAnimeOn();
  const drawn = useLocalSearchParams<{ make?: string }>().make === 'anime' && anime;
  const director = useDirector();
  const { can, onCall, talk } = useTalk();
  const stuck = useInsideApp();
  const song = choice.song;
  const pitch = song ? quickPitch(song, choice.from) : undefined;
  // The free first video is shot where you are; otherwise the switch is what people come for.
  const recommended: QuickWhere = freeVideo || opens ? 'real' : 'new';

  const create = (path: 'ai' | 'vision') => {
    if (!songChoiceReady(choice)) return undefined;
    const id = createProject({ song: choice.song, formats: choice.formats, path, approveEachStep: false });
    // The part they picked under the song is the part, whichever way they go from here.
    const { from } = choice;
    if (from !== undefined) apply(id, (p) => (p.song ? pickPart(p, 'snippet', quickPart(p.song, from)) : p));
    goLive(id);
    // They were already talking: the director keeps going, about this video now.
    moveCallTo(id);
    return id;
  };
  /** Making it for real takes an account. Their song and picks are saved first, so nothing is asked twice. */
  const signIn = (back: string) => router.replace(`/signin?next=${encodeURIComponent(back)}`);

  const go = (where: QuickWhere) => {
    const id = create('ai');
    if (!id) return;
    haptic.confirm();
    apply(id, (p) => quickSetup(p, where, choice.from));
    if (needsAccount) return signIn(`/project/${id}?go=1`);
    const latest = useApp.getState().projects[id];
    router.replace(`/project/${id}`);
    if (!latest) return;
    if (shortOfCredits(latest)) {
      // The plan is filled in and waits: after buying, one tap locks it.
      showToast(`${priceLine(latest)}. Get credits and your plan is ready.`);
      openPaywall({ back: `/project/${id}`, doing: 'plan' });
      return;
    }
    lockQuickPlan(id);
  };

  const planMyself = () => {
    const id = create('vision');
    if (!id) return;
    haptic.select();
    if (needsAccount) return signIn(`/project/${id}`);
    router.replace(`/project/${id}`);
  };

  /** No shoot: they go straight to how it's drawn. Setting it up is free, so signing in waits until there's something to write. */
  const drawIt = () => {
    if (!song) return;
    haptic.confirm();
    router.replace(newAnime(song, { from: choice.from }) as never);
  };

  const callFirst = () => {
    const id = create('ai');
    if (!id) return;
    // Started inside the tap, so the browser lets the director's voice play.
    talk(id);
    if (!needsAccount) router.replace(`/project/${id}`);
  };

  const option = (where: QuickWhere) => {
    const closed = where === 'new' ? opens : undefined;
    const on = where === recommended;
    const title = where === 'real' ? 'Shoot it where I am' : 'Put me somewhere new';
    const detail = where === 'real' ? 'Your room, your block, your car, cut on the beat.' : closed ? `Rooftops, stages, anywhere, from any room. Opens in ${closed}.` : 'Shoot in any room. I switch you into rooftops, stages, anywhere.';
    const price = owner ? '' : where === 'real' ? (freeVideo ? 'Free' : '½ credit') : closed ? 'Soon' : '1 credit';
    return (
      <Press
        key={where}
        onPress={() => go(where)}
        disabled={!!closed}
        scaleTo={0.98}
        style={[styles.option, on ? styles.optionOn : styles.optionOff]}
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${detail} ${price}`}>
        <View style={styles.flex}>
          <T v="label" c={on ? 'ink' : closed ? 'smoke' : 'chalk'}>
            {title}
          </T>
          <T v="caption" c={on ? 'ink' : closed ? 'ash' : 'smoke'}>
            {detail}
          </T>
        </View>
        {price ? (
          <T v="callout" c={on ? 'ink' : closed ? 'ash' : 'chalk'}>
            {price}
          </T>
        ) : null}
        {closed ? null : <ChevronRight size={18} color={on ? color.ink : color.smoke} />}
      </Press>
    );
  };

  return (
    <Screen header={<Header title={drawn ? 'New anime snippet' : 'New video'} close />} footer={drawn && song ? <Button label="Next" onPress={drawIt} /> : undefined}>
      {stuck ? <InsideApp app={stuck} card /> : null}
      {pitch ? null : drawn ? (
        <DirectorSays line="Bring me the song. I write a story from your lyrics and draw it on the beat. No camera." />
      ) : (
        <DirectorCard line="Bring me the song. I listen to it first, then we plan the whole video together." />
      )}
      <SongForm value={choice} onChange={setChoice} seconds={drawn ? ANIME_SECONDS[0] : undefined} />
      {pitch && !drawn ? (
        <View style={styles.plan}>
          <View style={styles.pitch}>
            <DirectorAvatar size={44} />
            <View style={styles.flex}>
              <T v="micro" c="accentText">
                {director ? `${director.name}'s plan` : "Your director's plan"}
              </T>
              <T v="body">{pitch.line}</T>
            </View>
          </View>
          <FormatPick value={choice.formats[0]} onChange={(f) => setChoice((c) => ({ ...c, formats: [f] }))} />
          <T v="heading">Where does it happen?</T>
          {option(recommended)}
          {option(recommended === 'real' ? 'new' : 'real')}
          {anime ? <AnimeCard title="Make it anime" line="No camera. I draw original action to your lyrics, cut on the beat." price={owner ? undefined : '½ credit'} onPress={drawIt} /> : null}
          <T v="caption" c="ash">
            {needsAccount ? 'Next you sign in, so your free video is yours. You can change any of this before you shoot.' : 'You can change any of it before you shoot, and make it the full song after.'}
          </T>
          {can && !onCall ? <Button label={`Talk it through with ${director ? firstName(director.name) : 'your director'}`} variant="secondary" icon={Video} onPress={callFirst} /> : null}
          <Button label="I'll plan it myself" variant="quiet" onPress={planMyself} />
        </View>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  plan: {
    gap: space.l,
    padding: space.l,
    borderRadius: radius.l,
    backgroundColor: color.curtain,
    borderWidth: 1,
    borderColor: color.hairline,
  },
  pitch: { flexDirection: 'row', gap: space.m, alignItems: 'flex-start' },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: 72,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
    borderRadius: radius.m,
  },
  optionOn: {
    backgroundColor: color.accent,
  },
  optionOff: {
    backgroundColor: color.flat,
    borderWidth: 1,
    borderColor: color.hairlineStrong,
  },
});

import { priceLine } from '@/engine/pricing';
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { ChevronRight, Video } from '@/components/icons';
import { Press } from '@/components/Press';
import { Header, Screen } from '@/components/Screen';
import { SongForm, songChoiceReady, type SongChoice } from '@/components/SongForm';
import { T } from '@/components/T';
import { showToast } from '@/components/Toast';
import { quickBrief, quickPitch, quickSetup, type QuickWhere } from '@/engine/quickstart';
import { useApp } from '@/engine/store';
import { haptic } from '@/lib/haptics';
import { shortOfCredits, useFreeVideo } from '@/live/account';
import { callSupported, startCall } from '@/live/call';
import { savedDirector } from '@/live/callState';
import { goLive, lockPlan, useDirectorFace } from '@/live/session';
import { color, radius, space } from '@/theme/tokens';

/**
 * New video: the song, then one tap. The director listens and proposes the video (the strongest
 * 30 seconds, in scenes); the artist picks where it happens, and lands on the shoot with every
 * scene planned. Planning it by hand, or talking it through with the director first, is a tap away.
 */
export default function NewVideoScreen() {
  const createProject = useApp((s) => s.createProject);
  const apply = useApp((s) => s.apply);
  // Vertical first: most artists post to TikTok and Reels. The other frame still exports.
  const [choice, setChoice] = useState<SongChoice>({ formats: ['9:16', '16:9'] });
  const vertical = choice.formats[0] === '9:16';
  const frame = (v: boolean) => {
    haptic.select();
    setChoice((c) => ({ ...c, formats: v ? ['9:16', '16:9'] : ['16:9', '9:16'] }));
  };
  const freeVideo = useFreeVideo();
  const hasFace = useDirectorFace() && callSupported();
  const song = choice.song;
  const pitch = song ? quickPitch(song) : undefined;
  // The free first video is shot where you are; otherwise the switch is what people come for.
  const recommended: QuickWhere = freeVideo ? 'real' : 'new';

  const create = (path: 'ai' | 'vision') => {
    if (!songChoiceReady(choice)) return undefined;
    const id = createProject({ song: choice.song, formats: choice.formats, path, approveEachStep: false });
    goLive(id);
    return id;
  };

  const go = (where: QuickWhere) => {
    const id = create('ai');
    if (!id) return;
    haptic.confirm();
    apply(id, (p) => quickSetup(p, where));
    const latest = useApp.getState().projects[id];
    router.replace(`/project/${id}`);
    if (!latest) return;
    if (shortOfCredits(latest)) {
      // The plan is filled in and waits: after buying, one tap locks it.
      showToast(`${priceLine(latest)}. Get credits and your plan is ready.`);
      router.push('/paywall');
      return;
    }
    lockPlan(id, { brief: quickBrief(latest), length: 'snippet', places: '' });
  };

  const planMyself = () => {
    const id = create('vision');
    if (!id) return;
    haptic.select();
    router.replace(`/project/${id}`);
  };

  const callFirst = () => {
    const id = create('ai');
    if (!id) return;
    haptic.select();
    const pick = savedDirector();
    // Started inside the tap so the browser lets the director's voice play.
    if (pick) void startCall(id, pick.castId);
    router.replace(pick ? `/project/${id}` : `/project/${id}?pick=1`);
  };

  const option = (where: QuickWhere) => {
    const on = where === recommended;
    const title = where === 'real' ? 'Shoot it where I am' : 'Put me somewhere new';
    const detail = where === 'real' ? 'Your room, your block, your car, cut on the beat. No switch.' : 'Shoot in any room. I switch you into rooftops, stages, anywhere.';
    const price = where === 'real' ? (freeVideo ? 'Free' : '½ credit') : '1 credit';
    return (
      <Press
        key={where}
        onPress={() => go(where)}
        scaleTo={0.98}
        style={[styles.option, on ? styles.optionOn : styles.optionOff]}
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${detail} ${price}.`}>
        <View style={styles.flex}>
          <T v="label" c={on ? 'ink' : 'chalk'}>
            {title}
          </T>
          <T v="caption" c={on ? 'ink' : 'smoke'}>
            {detail}
          </T>
        </View>
        <T v="callout" c={on ? 'ink' : 'chalk'}>
          {price}
        </T>
        <ChevronRight size={18} color={on ? color.ink : color.smoke} />
      </Press>
    );
  };

  return (
    <Screen header={<Header title="New video" close />}>
      <SongForm value={choice} onChange={setChoice} />
      {pitch ? (
        <View style={styles.plan}>
          <T v="micro" c="accentText">
            {"Your director's plan"}
          </T>
          <T v="body">{pitch.line}</T>
          <T v="heading">How will people watch it?</T>
          <View style={styles.frames} accessibilityRole="radiogroup">
            {[true, false].map((v) => (
              <Press key={String(v)} onPress={() => frame(v)} style={[styles.frame, vertical === v && styles.frameOn]} accessibilityRole="radio" accessibilityState={{ selected: vertical === v }} accessibilityLabel={v ? 'Vertical, for TikTok and Reels' : 'Wide, for YouTube'}>
                <T v="callout">{v ? 'Vertical' : 'Wide'}</T>
                <T v="caption" c="smoke">
                  {v ? 'TikTok · Reels' : 'YouTube'}
                </T>
              </Press>
            ))}
          </View>
          <T v="heading">Where does it happen?</T>
          {option(recommended)}
          {option(recommended === 'real' ? 'new' : 'real')}
          <T v="caption" c="ash">
            You can change any of it before you shoot, and make it the full song after.
          </T>
          {hasFace ? <Button label="Talk it through with your director" variant="secondary" icon={Video} onPress={callFirst} /> : null}
          <Button label="I'll plan it myself" variant="quiet" onPress={planMyself} />
        </View>
      ) : (
        <T v="caption" c="ash">
          The director listens to your song first, then plans the whole video with you.
        </T>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  frames: { flexDirection: 'row', gap: space.s },
  frame: { flex: 1, minHeight: 56, padding: space.m, borderRadius: radius.m, borderWidth: 1, borderColor: color.hairline, gap: 2 },
  frameOn: { borderColor: color.chalk, backgroundColor: color.flat },
  plan: {
    gap: space.m,
    padding: space.l,
    borderRadius: radius.l,
    backgroundColor: color.curtain,
    borderWidth: 1,
    borderColor: color.hairline,
  },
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

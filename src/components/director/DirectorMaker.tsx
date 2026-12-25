import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';

import { Button } from '@/components/Button';
import { Chips } from '@/components/Chips';
import { Check, Pause, Play, Shuffle, Video } from '@/components/icons';
import { Press } from '@/components/Press';
import { goBack, Header, Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { showToast } from '@/components/Toast';
import { Toggle } from '@/components/Toggle';
import { useApp } from '@/engine/store';
import { haptic } from '@/lib/haptics';
import { firstName } from '@/lib/names';
import { director, saveOwnDirector, useCast } from '@/live/cast';
import type { DirectorOptions, OwnDirector } from '@/live/client';
import { asMember, finished, NAME_MAX, NOTE_MAX, OWN_ID, startingPoint, surprise, withFace } from '@/live/ownDirector';
import { directorTone, setUnfiltered } from '@/live/session';
import { color, gutter, radius, space, type } from '@/theme/tokens';

import { DirectorHero } from './DirectorHero';
import { HearVoice } from './HearVoice';
import { canHear, stopSample, toggleSample, useSample } from './sample';
import { playTag } from './tag';
import { useTalk } from './useTalk';

/** The three ways to be pushed. The middle one is just their attitude. */
const PUSH = [
  { value: 'easy', label: 'Go easy' },
  { value: 'even', label: 'Keep it real' },
  { value: 'hard', label: 'No mercy' },
] as const;

/**
 * Make your own director. They stay at the top, moving, while the artist picks who they are: a face, a
 * voice by ear, an attitude, a name, and anything else in the artist's own words.
 */
export function DirectorMaker({ options, projectId }: { options: DirectorOptions; projectId?: string }) {
  const own = useCast((s) => s.own);
  const [draft, setDraft] = useState<OwnDirector>(() => startingPoint(options, own, director()));
  // A voice they picked by ear stays when the face changes.
  const [heard, setHeard] = useState(!!own);
  const [unfiltered, setRaw] = useState(() => directorTone() === 'unfiltered');
  const { can, signIn, talk } = useTalk();
  const { height } = useWindowDimensions();
  const set = (part: Partial<OwnDirector>) => setDraft((d) => ({ ...d, ...part }));
  useEffect(() => stopSample, []);

  const made = finished(draft, options);
  const first = firstName(made.name);
  const save = () => {
    stopSample();
    setUnfiltered(unfiltered);
    saveOwnDirector(made);
  };

  return (
    <Screen
      header={
        <>
          <Header title={own ? 'Your director' : 'Make your director'} close fallback="/" />
          <View style={styles.pinned}>
            <DirectorHero
              member={asMember(made, options)}
              style={[styles.hero, { height: Math.round(Math.min(300, Math.max(190, height * 0.29))) }]}
              top={
                <View style={styles.tools}>
                  <Press
                    onPress={() => {
                      haptic.select();
                      stopSample();
                      setHeard(false);
                      setDraft((d) => surprise(d, options));
                    }}
                    style={styles.shuffle}
                    accessibilityLabel="Surprise me with somebody new">
                    <Shuffle size={16} color={color.chalk} />
                  </Press>
                  <HearVoice member={asMember(made, options)} />
                </View>
              }
            />
          </View>
        </>
      }
      footer={
        can ? (
          <>
            <Button
              label={`Talk to ${first}`}
              icon={Video}
              onPress={() => {
                save();
                const beenHere = useApp.getState().seenWelcome;
                // Inside the tap, so the browser lets their voice play. Signing in comes first when it has to.
                talk(projectId, OWN_ID, { fresh: true });
                if (signIn) return;
                // Straight from the first screen: after the call it's home, not that screen again.
                if (beenHere) goBack();
                else router.replace('/');
              }}
            />
            <Button
              label="Save for later"
              variant="quiet"
              onPress={() => {
                save();
                showToast(`${first} is your director now`);
                goBack();
              }}
            />
          </>
        ) : (
          <Button
            label={`Save ${first}`}
            onPress={() => {
              save();
              haptic.success();
              showToast(`${first} is your director now`);
              goBack();
            }}
          />
        )
      }>
      <View style={[styles.group, styles.firstGroup]}>
        <T v="heading">Face</T>
        <View style={styles.faces} accessibilityRole="radiogroup" accessibilityLabel="Face">
          {options.faces.map((f, i) => {
            const on = f.id === draft.face;
            return (
              <Press
                key={f.id}
                onPress={() => {
                  haptic.select();
                  setDraft((d) => withFace(d, options, f.id, heard));
                  playTag(f.name);
                }}
                style={[styles.face, on && styles.faceOn]}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`Face ${i + 1} of ${options.faces.length}`}>
                {f.image ? <Image source={{ uri: f.image }} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="top center" /> : null}
              </Press>
            );
          })}
        </View>
      </View>

      <View style={styles.group}>
        <T v="heading">Voice</T>
        {canHear ? (
          <T v="caption" c="smoke">
            Tap one to hear it.
          </T>
        ) : null}
        {[true, false].map((low) => (
          <View key={String(low)} style={styles.voices}>
            <T v="micro" c="ash">
              {low ? 'Lower' : 'Higher'}
            </T>
            <View style={styles.wrap} accessibilityRole="radiogroup" accessibilityLabel={low ? 'Lower voices' : 'Higher voices'}>
              {options.voices
                .filter((v) => v.low === low)
                .map((v) => (
                  <VoiceChip
                    key={v.id}
                    voice={v}
                    on={v.id === draft.voice}
                    onPick={() => {
                      setHeard(true);
                      set({ voice: v.id });
                    }}
                  />
                ))}
            </View>
          </View>
        ))}
      </View>

      <View style={styles.group}>
        <T v="heading">Attitude</T>
        <View style={styles.list} accessibilityRole="radiogroup" accessibilityLabel="Attitude">
          {options.styles.map((x) => {
            const on = x.id === draft.style;
            return (
              <Press
                key={x.id}
                scaleTo={0.99}
                onPress={() => {
                  haptic.select();
                  set({ style: x.id });
                }}
                style={[styles.row, on && styles.rowOn]}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${x.label}. ${x.line}`}>
                <View style={styles.flex}>
                  <T v="callout">{x.label}</T>
                  <T v="caption" c="smoke">
                    {x.line}
                  </T>
                </View>
                {on ? <Check size={20} color={color.chalk} strokeWidth={2.4} /> : null}
              </Press>
            );
          })}
        </View>
        <Chips label="How hard they push you" options={PUSH.map((x) => ({ ...x }))} value={draft.push ?? 'even'} onChange={(v) => set({ push: v === 'even' ? undefined : v })} />
      </View>

      <View style={styles.group}>
        <T v="heading">Their name</T>
        <TextInput
          value={draft.name}
          onChangeText={(name) => set({ name })}
          placeholder={finished({ ...draft, name: '' }, options).name}
          placeholderTextColor={color.ash}
          maxLength={NAME_MAX}
          autoCorrect={false}
          style={styles.input}
          accessibilityLabel="Your director's name"
        />
      </View>

      <View style={styles.group}>
        <T v="heading">What they call you</T>
        <TextInput
          value={draft.callMe ?? ''}
          onChangeText={(callMe) => set({ callMe })}
          placeholder="Your artist name, or whatever your people call you"
          placeholderTextColor={color.ash}
          maxLength={NAME_MAX}
          autoCorrect={false}
          style={styles.input}
          accessibilityLabel="What your director calls you"
        />
      </View>

      <View style={styles.group}>
        <T v="heading">Anything else about them?</T>
        <TextInput
          value={draft.note ?? ''}
          onChangeText={(note) => set({ note })}
          placeholder="Talk to me like my big cousin. Keep it short. Remind me to look at the camera."
          placeholderTextColor={color.ash}
          maxLength={NOTE_MAX}
          multiline
          style={[styles.input, styles.note]}
          accessibilityLabel="Anything else about your director"
        />
        <View style={styles.setting}>
          <View style={styles.flex}>
            <T v="callout">Unfiltered</T>
            <T v="caption" c="smoke">
              Real set talk, explicit language and all.
            </T>
          </View>
          <Toggle value={unfiltered} onChange={setRaw} label="Unfiltered: explicit language" />
        </View>
      </View>
    </Screen>
  );
}

/** One voice. Picking it plays it; tapping it again stops it or plays it from the top. */
function VoiceChip({ voice, on, onPick }: { voice: DirectorOptions['voices'][number]; on: boolean; onPick: () => void }) {
  const playing = useSample() === voice.sample && !!voice.sample;
  const Icon = playing ? Pause : Play;
  const ink = on ? color.stage : color.chalk;
  return (
    <Press
      onPress={() => {
        haptic.select();
        if (!on) onPick();
        if (voice.sample) toggleSample(voice.sample);
      }}
      style={[styles.voice, on && styles.voiceOn]}
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
      accessibilityLabel={voice.label}
      accessibilityHint={canHear && voice.sample ? (playing ? 'Stops it' : 'Plays it') : undefined}>
      {canHear && voice.sample ? <Icon size={14} color={ink} strokeWidth={2.4} /> : null}
      <T v="callout" style={{ color: ink }}>
        {voice.label}
      </T>
    </Press>
  );
}

const styles = StyleSheet.create({
  pinned: { paddingHorizontal: gutter, paddingBottom: space.m },
  hero: { aspectRatio: undefined, maxHeight: undefined },
  tools: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  shuffle: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: color.scrim, borderWidth: 1, borderColor: color.hairlineStrong },
  group: { gap: space.m },
  firstGroup: { paddingTop: space.s },
  faces: { flexDirection: 'row', flexWrap: 'wrap', gap: space.m },
  face: { width: 58, height: 58, borderRadius: 29, overflow: 'hidden', borderWidth: 2, borderColor: color.hairline, backgroundColor: color.flat },
  // Picked is white; pink stays on the one thing to do now.
  faceOn: { borderColor: color.chalk },
  voices: { gap: space.s },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  voice: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: space.m, borderRadius: radius.pill, borderWidth: 1, borderColor: color.hairlineStrong },
  voiceOn: { backgroundColor: color.chalk, borderColor: color.chalk },
  list: { gap: space.s },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 60, paddingHorizontal: space.l, paddingVertical: space.m, borderRadius: radius.m, borderWidth: 1, borderColor: color.hairline, backgroundColor: color.curtain },
  rowOn: { borderColor: color.chalk },
  flex: { flex: 1, minWidth: 0, gap: 2 },
  input: { ...type.body, minHeight: 48, color: color.chalk, backgroundColor: color.flat, borderRadius: radius.m, borderWidth: 1, borderColor: color.hairlineStrong, paddingHorizontal: space.l, paddingVertical: space.m },
  note: { minHeight: 92, textAlignVertical: 'top' },
  setting: { flexDirection: 'row', alignItems: 'center', gap: space.l, paddingTop: space.s },
});

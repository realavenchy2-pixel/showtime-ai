import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { animeNeeds, setAnimeSetup } from '@/engine/anime';
import { useApp } from '@/engine/store';
import type { Project } from '@/engine/types';
import { color, radius, space, type } from '@/theme/tokens';

import { Button } from '../Button';
import { Chips } from '../Chips';
import { CallButton } from '../director/CallButton';
import { Header, Screen, SectionTitle } from '../Screen';
import { T } from '../T';
import { DirectorSays } from './DirectorSays';
import { dropPhoto, HeroPhoto } from './HeroPhoto';

type Who = 'me' | 'surprise' | 'say';

const FITS = [
  { name: "What's in my photo", wear: 'Exactly what they have on in the photo' },
  { name: 'All black', wear: 'All black everything: black hoodie, black jeans, black boots' },
  { name: 'Designer', wear: 'High fashion: leather jacket, fitted pants, clean sneakers, a chain' },
  { name: 'Street', wear: 'Puffer vest over a hoodie, baggy jeans, fitted cap' },
  { name: 'Tracksuit', wear: 'A matching tracksuit with white sneakers and a chain' },
  { name: 'Suit', wear: 'A sharp dark suit, open collar, no tie, a watch' },
];

/** First thing in a game or an anime: who you are in it. The story's written around them, so they come before it. */
export function AnimeHero({ project }: { project: Project }) {
  const apply = useApp((s) => s.apply);
  const { hero, style } = project.anime!;
  const game = style === 'game';
  const me = hero.who === 'me';
  const set = (patch: Parameters<typeof setAnimeSetup>[1]) => apply(project.id, (p) => setAnimeSetup(p, patch));
  const needs = animeNeeds(project.anime!);
  const [describing, setDescribing] = useState(!me && !!hero.asked);
  const who: Who = me ? 'me' : describing ? 'say' : 'surprise';
  return (
    <Screen
      header={<Header kicker={game ? 'Video game' : 'Anime'} title={project.title} fallback="/" right={<CallButton project={project} />} />}
      footer={
        <>
          <Button label={me ? "That's me. Next" : 'Next'} disabled={!!needs} onPress={() => set({ picked: true })} />
          {needs ? (
            <T v="caption" c="ash" style={styles.center}>
              {me && !hero.photoId ? 'Take a selfie, or pick a photo.' : needs}
            </T>
          ) : null}
        </>
      }>
      <DirectorSays line={hero.error ?? (game ? "Who are we playing as? Take a selfie and it's you in the game, in every shot." : "Who's in it? Take a selfie and it's you, in every shot.")} />
      <View style={styles.block}>
        <Chips<Who>
          label="Character"
          value={who}
          onChange={(to) => {
            setDescribing(to === 'say');
            set({ who: to === 'me' ? 'me' : 'made', ...(to === 'me' ? {} : { asked: '' }) });
          }}
          options={[
            { value: 'me', label: 'Me', detail: 'One selfie' },
            { value: 'surprise', label: 'Surprise me', detail: 'Cast from the song' },
            { value: 'say', label: 'Describe them', detail: 'You say who' },
          ]}
        />
        {me ? (
          <HeroPhoto
            big
            photoId={hero.photoId}
            mine={hero.mine}
            game={game}
            onMine={(mine) => set({ mine })}
            onPhoto={(photoId) => {
              dropPhoto(hero.photoId);
              set({ photoId });
            }}
          />
        ) : null}
        {who === 'surprise' ? (
          <T v="body" c="smoke">
            I listen to the song and cast somebody who belongs in it. You see them before anything gets built.
          </T>
        ) : (
          <>
            {me ? (
              <>
                <SectionTitle>What you got on</SectionTitle>
                <Chips<string> label="Outfit" value={hero.asked ?? ''} onChange={(asked) => set({ asked })} options={FITS.map((f) => ({ value: f.wear, label: f.name }))} />
              </>
            ) : null}
            <TextInput
              value={hero.asked ?? ''}
              onChangeText={(asked) => set({ asked })}
              placeholder={me ? 'Or say it: camo hat, gold chain, iced out watch' : 'Who are they? A tall dude with braids, a girl in a red coat'}
              placeholderTextColor={color.ash}
              style={styles.input}
              multiline
              maxLength={400}
              accessibilityLabel={me ? 'What you wear in it' : 'What the character looks like'}
            />
          </>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  block: { gap: space.m },
  input: { ...type.body, color: color.chalk, minHeight: 64, textAlignVertical: 'top', paddingHorizontal: space.l, paddingVertical: space.m, borderRadius: radius.m, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
});

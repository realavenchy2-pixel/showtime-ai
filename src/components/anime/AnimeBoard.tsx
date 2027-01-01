import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { videoRange } from '@/engine/actions';
import { actionOf, animeTalk, rethinkAnime } from '@/engine/anime';
import { formatTime } from '@/engine/director';
import { playsOf } from '@/engine/game';
import { usd } from '@/engine/pricing';
import { useApp } from '@/engine/store';
import type { AnimeShot, GamePlay, Project } from '@/engine/types';
import { makeAnime, rewriteAnimeShot, toSignIn } from '@/lib/animeRun';
import { haptic } from '@/lib/haptics';
import { useExportPrice, useNeedsAccount } from '@/live/account';
import { color, radius, space, type } from '@/theme/tokens';

import { Button } from '../Button';
import { ArrowUp, Pencil } from '../icons';
import { Press } from '../Press';
import { CallButton } from '../director/CallButton';
import { Header, Screen, SectionTitle } from '../Screen';
import { StageGlyph } from '../StageGlyph';
import { T } from '../T';
import { DirectorSays } from './DirectorSays';
import { PlayLine } from './PlayLine';
import { ShotWords } from './ShotWords';

/** The storyboard, before anything's drawn or paid for: every shot in a line, and any of them can be another idea. */
export function AnimeBoard({ project }: { project: Project }) {
  const apply = useApp((s) => s.apply);
  const a = project.anime!;
  const from = videoRange(project).start;
  const needsAccount = useNeedsAccount();
  const price = useExportPrice(project);
  const due = price.price?.video;
  const changing = a.shots.some((s) => s.making === 'words');
  const talk = animeTalk(a.style);
  const game = a.style === 'game';
  const plays = game ? playsOf(project) : [];
  const wild = !!actionOf(a);
  const label = needsAccount ? `Sign in to ${talk.make.toLowerCase()}` : due ? `${talk.make}, ${usd(due)}` : talk.make;

  return (
    <Screen
      header={<Header kicker={talk.name} title={project.title} fallback="/" right={<CallButton project={project} />} />}
      footer={
        <>
          <Button
            label={price.state === 'checking' && !needsAccount ? 'Checking the price' : price.state === 'failed' ? 'Check the price again' : label}
            busy={price.state === 'checking' && !needsAccount}
            disabled={changing}
            onPress={() => (needsAccount ? toSignIn(project.id) : price.state === 'failed' ? price.again() : void makeAnime(project.id, false))}
          />
          {needsAccount || price.state !== 'ready' ? null : <Button label="Just the pictures first" variant="quiet" disabled={changing} onPress={() => void makeAnime(project.id, true)} />}
          <T v="caption" c="ash" style={styles.center}>
            {due ? `Real moving video, shot by shot. That covers all of it, and a couple of redos.` : `Real moving video, shot by shot. It takes a few minutes, and I ding you when it's done.`}
          </T>
        </>
      }>
      <View style={styles.head}>
        <T v="title">{a.title || 'Your storyboard'}</T>
        {a.note ? <DirectorSays line={a.note} /> : null}
      </View>
      {a.error || a.hero.error ? (
        <View style={styles.notice}>
          <T v="callout">{a.error ?? a.hero.error}</T>
          {a.hero.error && !a.error ? (
            <T v="caption" c="smoke">
              I made up a hero for now. Change the setup to try another photo.
            </T>
          ) : null}
        </View>
      ) : null}

      <View style={styles.block}>
        <SectionTitle detail={`${wild ? 'One wild scene, cut on the beat.' : 'Every shot is made for the line over it, and cut on the beat.'}${game ? ' The pink one is what the game tells you to do.' : ''} Don't like one? Say what happens instead.`}>{game ? 'The mission' : `${a.shots.length} shots`}</SectionTitle>
        {a.shots.map((s, i) => (
          <BoardRow key={s.id} shot={s} play={plays[i]} wild={wild} n={i + 1} at={s.start - from} disabled={changing} onChange={(said) => void rewriteAnimeShot(project.id, s.id, said)} />
        ))}
      </View>

      <View style={styles.block}>
        <SectionTitle>The hero and the world</SectionTitle>
        <T v="body" c="smoke">
          {a.hero.look}
        </T>
        <T v="body" c="smoke">
          {a.world}
        </T>
      </View>

      <Button
        label="Change the setup"
        variant="quiet"
        disabled={changing}
        onPress={() => {
          haptic.select();
          apply(project.id, rethinkAnime);
        }}
      />
    </Screen>
  );
}

/** `wild`: it's what happens that counts, not the line over it. */
function BoardRow({ shot, play, wild, n, at, disabled, onChange }: { shot: AnimeShot; play?: GamePlay; wild: boolean; n: number; at: number; disabled: boolean; onChange: (said: string | undefined) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const writing = shot.making === 'words';
  const send = () => {
    setOpen(false);
    setText('');
    haptic.select();
    onChange(text.trim() || undefined);
  };
  return (
    <View style={styles.row}>
      <View style={styles.rowTop}>
        <View style={styles.n}>
          <T v="label">{n}</T>
          <T v="micro" c="ash" style={styles.tabular}>
            {formatTime(at)}
          </T>
        </View>
        <View style={styles.flex}>
          {play ? <PlayLine play={play} /> : null}
          <ShotWords line={shot.line} beat={shot.beat} wild={wild} dim={writing} />
          {play?.task ? (
            <T v="callout" c="accentText">
              {play.task}
            </T>
          ) : null}
          {shot.error ? (
            <T v="caption" c="accentText">
              {shot.error}
            </T>
          ) : null}
        </View>
        {writing ? (
          <StageGlyph status="working" size={20} />
        ) : (
          <Press onPress={() => setOpen((o) => !o)} disabled={disabled} hitSlop={8} style={styles.edit} accessibilityLabel={`Change shot ${n}`} accessibilityState={{ expanded: open }}>
            <Pencil size={18} color={color.smoke} />
          </Press>
        )}
      </View>
      {open ? (
        <View style={styles.sayRow}>
          <TextInput
            value={text}
            onChangeText={setText}
            onSubmitEditing={send}
            autoFocus
            placeholder="What happens instead"
            placeholderTextColor={color.ash}
            style={styles.input}
            maxLength={400}
            returnKeyType="send"
            accessibilityLabel={`What happens in shot ${n} instead`}
          />
          <Press onPress={send} style={styles.send} accessibilityLabel="Write it again">
            <ArrowUp size={20} color={color.stage} />
          </Press>
        </View>
      ) : null}
      {open ? (
        <T v="caption" c="ash">
          Or send it blank and I come up with another one.
        </T>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0, gap: 2 },
  center: { textAlign: 'center' },
  tabular: { fontVariant: ['tabular-nums'] },
  head: { gap: space.m, paddingTop: space.s },
  block: { gap: space.m },
  notice: { gap: space.xs, padding: space.l, borderRadius: radius.m, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairlineStrong },
  row: { gap: space.m, padding: space.l, borderRadius: radius.m, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
  rowTop: { flexDirection: 'row', gap: space.m },
  n: { width: 36, gap: 2 },
  edit: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', marginTop: -6, marginRight: -6 },
  sayRow: { flexDirection: 'row', gap: space.s, alignItems: 'center' },
  input: { ...type.body, flex: 1, minWidth: 0, color: color.chalk, minHeight: 46, paddingHorizontal: space.l, borderRadius: radius.pill, backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairlineStrong },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: color.chalk },
});

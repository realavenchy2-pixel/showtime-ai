import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { animeTalk } from '@/engine/anime';
import type { Project } from '@/engine/types';
import { color, radius, space } from '@/theme/tokens';

import { DirectorAvatar } from '../director/DirectorAvatar';
import { DingMe } from '../DingMe';
import { CallButton } from '../director/CallButton';
import { Header, Screen } from '../Screen';
import { StageGlyph } from '../StageGlyph';
import { T } from '../T';

/** What it's doing, in the order it does it. It takes about a minute. */
const DOING = ['Reading your words', 'Finding where the song hits', 'Working out who the hero is', 'Lining every shot up with the beat', 'Making the last shot worth a screenshot'];
const EACH_MS = 9000;

/** The storyboard's being written. */
export function AnimeWriting({ project }: { project: Project }) {
  const [at, setAt] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setAt((n) => Math.min(DOING.length - 1, n + 1)), EACH_MS);
    return () => clearInterval(timer);
  }, []);
  return (
    <Screen header={<Header kicker={animeTalk(project.anime?.style).name} title={project.title} fallback="/" right={<CallButton project={project} />} />} scroll={false} footer={<DingMe />}>
      <View style={styles.middle} accessibilityLiveRegion="polite">
        <DirectorAvatar size={112} />
        <T v="title" style={styles.center}>
          Writing your storyboard
        </T>
        <View style={styles.row}>
          <StageGlyph status="working" size={18} />
          <T v="callout" c="smoke">
            {DOING[at]}
          </T>
        </View>
        <T v="caption" c="ash" style={styles.center}>
          About a minute. You can leave this page, it keeps going.
        </T>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.l },
  center: { textAlign: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 40, paddingHorizontal: space.l, borderRadius: radius.pill, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
});

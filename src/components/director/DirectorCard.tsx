import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { Video } from '@/components/icons';
import { Press } from '@/components/Press';
import { T } from '@/components/T';
import { firstName } from '@/lib/names';
import { useDirector } from '@/live/cast';
import { color, radius, space } from '@/theme/tokens';

import { DirectorAvatar } from './DirectorAvatar';
import { DirectorPicker } from './DirectorPicker';
import { useTalk } from './useTalk';

/**
 * The director's face and one line from them, with the call a tap away. Goes wherever the director has
 * something to say. Tapping the face is how you change who you work with.
 */
export function DirectorCard({ line, projectId, label, kicker, quiet }: { line: string; projectId?: string; label?: string; kicker?: string; /** Just what they say: the way to talk to them is somewhere else on the screen. */ quiet?: boolean }) {
  const director = useDirector();
  const { can, onCall, talk } = useTalk();
  const [picking, setPicking] = useState(false);
  return (
    <View style={styles.card}>
      <Press onPress={() => setPicking(true)} disabled={!director} hitSlop={6} accessibilityLabel={director ? `${director.name}. Change your director` : 'Your director'}>
        <DirectorAvatar size={44} />
      </Press>
      <View style={styles.body}>
        <T v="micro" c="ash">
          {kicker ?? (director ? `${firstName(director.name)}, your director` : 'Your director')}
        </T>
        <T v="body">{line}</T>
        {can && !onCall && !quiet ? <Button label={label ?? `Talk to ${director ? firstName(director.name) : 'your director'}`} variant="secondary" icon={Video} onPress={() => talk(projectId)} style={styles.talk} /> : null}
      </View>
      <DirectorPicker visible={picking} onClose={() => setPicking(false)} projectId={projectId} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', gap: space.m, padding: space.l, borderRadius: radius.l, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
  body: { flex: 1, minWidth: 0, gap: space.xs },
  talk: { alignSelf: 'flex-start', marginTop: space.s },
});

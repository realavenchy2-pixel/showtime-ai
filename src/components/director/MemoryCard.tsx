import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { ChevronDown, ChevronUp, X } from '@/components/icons';
import { Press } from '@/components/Press';
import { T } from '@/components/T';
import { showToast } from '@/components/Toast';
import { ago } from '@/engine/memory';
import { haptic } from '@/lib/haptics';
import { firstName } from '@/lib/names';
import { forgetEverything, forgetOne, useMemory, useTheirName } from '@/live/memory';
import { color, radius, space } from '@/theme/tokens';

/** What the director knows about them, out in the open: every line of it can go, or all of it. */
export function MemoryCard({ director }: { director: string }) {
  const { videos, notes } = useMemory();
  const name = useTheirName();
  const [open, setOpen] = useState(false);
  const [now] = useState(() => Date.now());
  if (!videos.length && !notes.length) return null;
  const who = firstName(director);
  return (
    <View style={styles.card}>
      <Press
        onPress={() => {
          haptic.select();
          setOpen((on) => !on);
        }}
        scaleTo={0.99}
        style={styles.row}
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`What ${who} remembers about you`}>
        <View style={styles.text}>
          <T v="label">{`What ${who} remembers`}</T>
          <T v="caption" c="smoke">
            {name ? `${firstName(name)}, your videos and what you've said, so you never start over.` : "Your videos and what you've said, so you never start over."}
          </T>
        </View>
        {open ? <ChevronUp size={18} color={color.smoke} /> : <ChevronDown size={18} color={color.smoke} />}
      </Press>
      {open ? (
        <>
          {notes.map((n) => (
            <Line key={n.id} id={n.id} text={n.text} detail={sentence(ago(n.at, now))} />
          ))}
          {videos.map((v) => (
            <Line key={v.id} id={v.id} text={`${v.title}, ${v.kind}`} detail={`${sentence(ago(v.at, now))}${v.fix ? ` Next time: ${v.fix[0].toLowerCase()}${v.fix.slice(1).replace(/\.$/, '')}.` : ''}`} />
          ))}
          <Button
            label="Forget all of it"
            variant="quiet"
            onPress={() => {
              haptic.confirm();
              forgetEverything();
              setOpen(false);
              showToast(`${who} starts fresh. Your videos are still yours.`);
            }}
          />
        </>
      ) : null}
    </View>
  );
}

const sentence = (text: string) => `${text[0].toUpperCase()}${text.slice(1)}.`;

function Line({ id, text, detail }: { id: string; text: string; detail: string }) {
  return (
    <View style={styles.line}>
      <View style={styles.text}>
        <T v="callout">{text}</T>
        <T v="caption" c="smoke">
          {detail}
        </T>
      </View>
      <Press
        onPress={() => {
          haptic.select();
          forgetOne(id);
        }}
        hitSlop={8}
        style={styles.x}
        accessibilityLabel={`Forget ${text}`}>
        <X size={18} color={color.smoke} />
      </Press>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: color.curtain, borderRadius: radius.m, borderWidth: 1, borderColor: color.hairline, paddingHorizontal: space.l, paddingVertical: space.m, gap: space.m },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 44 },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.m, borderTopWidth: 1, borderTopColor: color.hairline, paddingTop: space.m },
  text: { flex: 1, minWidth: 0, gap: 2 },
  x: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
});

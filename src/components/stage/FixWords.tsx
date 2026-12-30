import { useRef, useState } from 'react';
import { ScrollView, type ScrollViewInstance, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { swapsFor } from '@/engine/words';
import { haptic } from '@/lib/haptics';
import { color, maxWidth, radius, space, type } from '@/theme/tokens';

import { Button } from '../Button';
import { X } from '../icons';
import { Press } from '../Press';
import { T } from '../T';

interface Props {
  title: string;
  /** What each line says, and what else it could be. */
  lines: { text: string; or?: string[] }[];
  /** The line they tapped on the video. Without one it opens as a page to read. */
  at?: number;
  onDone: (change: { lines?: string[]; title?: string }) => void;
  onClose: () => void;
}

/**
 * The words on the video, the way they'd be on a lyric sheet, and the title that ends it. They wrote it, so a line that's
 * wrong jumps out by itself: nothing on the page points at any of them. A tap opens a line to type in, with the other ways
 * it was heard under it, a tap each. It sits at the top of the screen, so the keyboard is never over what they're typing.
 * Nothing heard yet: one box, a line each.
 */
export function FixWords({ title, lines, at, onDone, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [name, setName] = useState(title);
  const [draft, setDraft] = useState(() => lines.map((l) => l.text));
  const [typed, setTyped] = useState('');
  const [open, setOpen] = useState<number | 'title' | undefined>(at);
  const list = useRef<ScrollViewInstance>(null);
  const change = (i: number, text: string) => setDraft((all) => all.map((x, k) => (k === i ? text : x)));
  const done = () => {
    const words = lines.length ? draft : typed.split('\n').filter((l) => l.trim());
    onDone({ ...(words.length ? { lines: words } : {}), title: name });
  };
  const tap = (what: number | 'title') => {
    haptic.select();
    setOpen(what);
  };
  return (
    <View style={styles.over} accessibilityViewIsModal>
      <Animated.View entering={FadeInUp.duration(180)} style={[styles.card, { marginTop: insets.top + space.s, maxHeight: Math.max(240, height - insets.top - space.l) }]}>
        <View style={styles.head}>
          <View style={styles.flex}>
            <T v="heading" accessibilityRole="header">
              {lines.length ? 'Your words' : 'Add your words'}
            </T>
            {lines.length ? (
              <T v="caption" c="smoke">
                Tap a line to change it.
              </T>
            ) : null}
          </View>
          <Press onPress={onClose} hitSlop={10} style={styles.close} accessibilityLabel="Close without changing anything">
            <X size={20} color={color.chalk} />
          </Press>
        </View>
        <ScrollView ref={list} style={styles.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {lines.length ? (
            draft.map((line, i) => {
              if (i !== open)
                return (
                  <Press key={i} onPress={() => tap(i)} scaleTo={1} style={styles.row} accessibilityLabel={`Line ${i + 1}: ${line || 'nothing'}. Tap to change it`}>
                    <T v="body" c={line ? 'chalk' : 'ash'} style={styles.said}>
                      {line || 'Nothing on this line'}
                    </T>
                  </Press>
                );
              const swaps = swapsFor(lines[i], line);
              return (
                <View key={i} style={styles.line} onLayout={i === at ? (e) => list.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - space.s), animated: false }) : undefined}>
                  <TextInput
                    value={line}
                    onChangeText={(text) => change(i, text)}
                    onSubmitEditing={done}
                    // The keyboard would be over what there is to tap: with something to tap, it only comes for typing.
                    autoFocus={!swaps.length}
                    autoCorrect={false}
                    spellCheck={false}
                    maxLength={140}
                    returnKeyType="done"
                    placeholder="Nothing on this line"
                    placeholderTextColor={color.ash}
                    style={styles.input}
                    accessibilityLabel={`Line ${i + 1} of ${lines.length}`}
                  />
                  {swaps.length ? (
                    <View style={styles.swaps}>
                      <T v="caption" c="smoke">
                        or
                      </T>
                      {swaps.map(({ to, swap }) => (
                        <Press
                          key={to}
                          onPress={() => {
                            haptic.select();
                            change(i, to);
                            setOpen(undefined);
                          }}
                          hitSlop={4}
                          style={styles.swap}
                          accessibilityLabel={`Make line ${i + 1}: ${to}`}>
                          <T v="callout">{swap}</T>
                        </Press>
                      ))}
                    </View>
                  ) : null}
                </View>
              );
            })
          ) : (
            <TextInput
              value={typed}
              onChangeText={setTyped}
              multiline
              autoFocus
              autoCorrect={false}
              spellCheck={false}
              maxLength={1200}
              placeholder={'What you say in this part,\na line at a time'}
              placeholderTextColor={color.ash}
              style={[styles.input, styles.big]}
              accessibilityLabel="Your words, a line at a time"
            />
          )}
          <View style={styles.title}>
            <T v="caption" c="smoke">
              The title at the end
            </T>
            {open === 'title' ? (
              <TextInput value={name} onChangeText={setName} onSubmitEditing={done} autoFocus autoCorrect={false} maxLength={60} returnKeyType="done" style={styles.input} accessibilityLabel="The title at the end of the video" />
            ) : (
              <Press onPress={() => tap('title')} scaleTo={1} style={styles.row} accessibilityLabel={`The title at the end: ${name || 'none'}. Tap to change it`}>
                <T v="body" c={name ? 'chalk' : 'ash'} style={styles.said}>
                  {name || 'No title'}
                </T>
              </Press>
            )}
          </View>
        </ScrollView>
        <Button label="Done" onPress={done} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  over: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(7,7,10,0.55)', alignItems: 'center', paddingHorizontal: space.m },
  card: { width: '100%', maxWidth, gap: space.m, padding: space.l, borderRadius: radius.l, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairlineStrong },
  head: { flexDirection: 'row', alignItems: 'center' },
  flex: { flex: 1 },
  close: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: color.flat },
  scroll: { flexShrink: 1 },
  row: { minHeight: 44, justifyContent: 'center' },
  said: { fontSize: 18, lineHeight: 24 },
  line: { gap: 6, paddingVertical: 4 },
  swaps: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.s, paddingLeft: space.m, paddingBottom: space.xs },
  swap: { minHeight: 36, justifyContent: 'center', paddingHorizontal: space.m, borderRadius: radius.pill, borderWidth: 1, borderColor: color.hairlineStrong },
  // 16 and up: under that an iPhone zooms the page in on whatever's being typed.
  input: { ...type.body, fontSize: 18, minHeight: 46, paddingHorizontal: space.m, borderRadius: radius.m, color: color.chalk, backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairlineStrong, outlineStyle: 'none' as never },
  big: { minHeight: 132, paddingVertical: space.m, textAlignVertical: 'top' },
  title: { gap: 6, marginTop: space.m, paddingTop: space.m, borderTopWidth: 1, borderColor: color.hairlineStrong },
});

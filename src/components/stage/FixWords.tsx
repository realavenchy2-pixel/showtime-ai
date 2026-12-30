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
  /** The line they tapped. */
  at: number;
  onDone: (change: { lines?: string[]; title?: string }) => void;
  onClose: () => void;
}

/**
 * The words on the video, a line in each box, and the title that ends it. A line that could be something else says what,
 * and that's a tap. It opens on the line they tapped and sits at the top of the screen, so the keyboard is never over
 * what they're typing. Nothing heard yet: one box, a line each.
 */
export function FixWords({ title, lines, at, onDone, onClose }: Props) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [name, setName] = useState(title);
  const [draft, setDraft] = useState(() => lines.map((l) => l.text));
  const [typed, setTyped] = useState('');
  const list = useRef<ScrollViewInstance>(null);
  const doubt = lines.some((l) => l.or);
  const change = (i: number, text: string) => setDraft((all) => all.map((x, k) => (k === i ? text : x)));
  const done = () => {
    const words = lines.length ? draft : typed.split('\n').filter((l) => l.trim());
    onDone({ ...(words.length ? { lines: words } : {}), title: name });
  };
  return (
    <View style={styles.over} accessibilityViewIsModal>
      <Animated.View entering={FadeInUp.duration(180)} style={[styles.card, { marginTop: insets.top + space.s, maxHeight: Math.max(240, height - insets.top - space.l) }]}>
        <View style={styles.head}>
          <View style={styles.flex}>
            <T v="heading" accessibilityRole="header">
              {!lines.length ? 'Add your words' : doubt ? 'Check the words' : 'Fix the words'}
            </T>
            {doubt ? (
              <T v="caption" c="smoke">
                Heard wrong? Tap the right one, or type it.
              </T>
            ) : null}
          </View>
          <Press onPress={onClose} hitSlop={10} style={styles.close} accessibilityLabel="Close without changing anything">
            <X size={20} color={color.chalk} />
          </Press>
        </View>
        <ScrollView ref={list} style={styles.scroll} contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {lines.length ? (
            draft.map((line, i) => {
              const swaps = swapsFor(lines[i], line);
              return (
                <View
                  key={i}
                  style={styles.line}
                  // The keyboard would be over what there is to tap: with something to tap, it only comes for typing.
                  onLayout={i === at && lines[i].or ? (e) => list.current?.scrollTo({ y: Math.max(0, e.nativeEvent.layout.y - space.s), animated: false }) : undefined}>
                  <TextInput
                    value={line}
                    onChangeText={(text) => change(i, text)}
                    onSubmitEditing={done}
                    autoFocus={i === at && !lines[i].or}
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
          <T v="caption" c="smoke">
            The title at the end
          </T>
          <TextInput value={name} onChangeText={setName} onSubmitEditing={done} autoCorrect={false} maxLength={60} returnKeyType="done" style={styles.input} accessibilityLabel="The title at the end of the video" />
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
  list: { gap: space.s },
  line: { gap: 6 },
  swaps: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.s, paddingLeft: space.m, paddingBottom: space.xs },
  swap: { minHeight: 36, justifyContent: 'center', paddingHorizontal: space.m, borderRadius: radius.pill, borderWidth: 1, borderColor: color.hairlineStrong },
  // 16 and up: under that an iPhone zooms the page in on whatever's being typed.
  input: { ...type.body, fontSize: 16, minHeight: 46, paddingHorizontal: space.m, borderRadius: radius.m, color: color.chalk, backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairlineStrong },
  big: { minHeight: 132, paddingVertical: space.m, textAlignVertical: 'top' },
});

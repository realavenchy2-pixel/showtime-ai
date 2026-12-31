import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { Check } from '@/components/icons';
import { Press } from '@/components/Press';
import { T } from '@/components/T';
import { filming, friendFilms, setCrew, setFilming, type Filming } from '@/engine/crew';
import { useApp } from '@/engine/store';
import type { Project } from '@/engine/types';
import { haptic } from '@/lib/haptics';
import { color, radius, space, type } from '@/theme/tokens';

const WAYS: { how: Filming; title: string; detail: string }[] = [
  { how: 'stand', title: 'Just me', detail: 'Phone on a stand that stays put' },
  { how: 'follows', title: 'Just me, and it follows me', detail: 'A stand or gimbal that turns with your face' },
  { how: 'friend', title: 'A friend', detail: 'Your director runs you both' },
];

/** Who's holding the phone. With a friend on it, the director talks to both of them by name. */
export function WhoFilms({ project }: { project: Project }) {
  const apply = useApp((s) => s.apply);
  const friend = friendFilms(project);
  const [name, setName] = useState(project.crew?.name ?? '');
  const pick = (how: Filming) => {
    haptic.select();
    apply(project.id, (p) => setFilming(p, how));
  };
  return (
    <View style={styles.group}>
      <T v="heading">{"Who's filming?"}</T>
      <View style={styles.list} accessibilityRole="radiogroup" accessibilityLabel="Who's filming">
        {WAYS.map((x) => {
          const picked = !!project.crew && filming(project) === x.how;
          return (
            <Press key={x.how} onPress={() => pick(x.how)} style={[styles.option, picked && styles.optionOn]} accessibilityRole="radio" accessibilityState={{ selected: picked }} accessibilityLabel={`${x.title}. ${x.detail}`}>
              <View style={styles.flex}>
                <T v="label">{x.title}</T>
                <T v="caption" c="smoke">
                  {x.detail}
                </T>
              </View>
              {picked ? <Check size={18} color={color.chalk} strokeWidth={3} /> : null}
            </Press>
          );
        })}
      </View>
      {friend ? (
        <TextInput
          value={name}
          onChangeText={setName}
          onBlur={() => apply(project.id, (p) => setCrew(p, true, name))}
          onSubmitEditing={() => apply(project.id, (p) => setCrew(p, true, name))}
          placeholder="Their name, so your director can call them by it"
          placeholderTextColor={color.ash}
          maxLength={40}
          autoCapitalize="words"
          style={styles.input}
          accessibilityLabel="Your friend's name"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  group: { gap: space.m },
  list: { gap: space.s },
  option: { flexDirection: 'row', alignItems: 'center', gap: space.m, padding: space.m, borderRadius: radius.m, borderWidth: 1, borderColor: color.hairlineStrong, backgroundColor: color.flat },
  optionOn: { borderColor: color.chalk, backgroundColor: color.rig },
  input: { ...type.callout, color: color.chalk, height: 48, paddingHorizontal: space.m, borderRadius: radius.s, borderWidth: 1, borderColor: color.hairlineStrong, backgroundColor: color.flat },
});

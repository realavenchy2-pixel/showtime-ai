import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { Check } from '@/components/icons';
import { Press } from '@/components/Press';
import { T } from '@/components/T';
import { friendFilms, setCrew } from '@/engine/crew';
import { useApp } from '@/engine/store';
import type { Project } from '@/engine/types';
import { haptic } from '@/lib/haptics';
import { color, radius, space, type } from '@/theme/tokens';

/** Who's holding the phone. With a friend on it, the director talks to both of them by name. */
export function WhoFilms({ project }: { project: Project }) {
  const apply = useApp((s) => s.apply);
  const friend = friendFilms(project);
  const [name, setName] = useState(project.crew?.name ?? '');
  const pick = (on: boolean) => {
    haptic.select();
    apply(project.id, (p) => setCrew(p, on));
  };
  return (
    <View style={styles.group}>
      <T v="heading">{"Who's filming?"}</T>
      <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel="Who's filming">
        {[
          { on: false, title: 'Just me', detail: 'Phone on a stand' },
          { on: true, title: 'A friend', detail: 'Your director runs you both' },
        ].map((x) => {
          const picked = !!project.crew && friend === x.on;
          return (
            <Press key={x.title} onPress={() => pick(x.on)} style={[styles.option, picked && styles.optionOn]} accessibilityRole="radio" accessibilityState={{ selected: picked }} accessibilityLabel={`${x.title}. ${x.detail}`}>
              <View style={styles.top}>
                <T v="label" style={styles.flex}>
                  {x.title}
                </T>
                {picked ? <Check size={18} color={color.chalk} strokeWidth={3} /> : null}
              </View>
              <T v="caption" c="smoke">
                {x.detail}
              </T>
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
  row: { flexDirection: 'row', gap: space.s },
  option: { flex: 1, gap: 2, padding: space.m, borderRadius: radius.m, borderWidth: 1, borderColor: color.hairlineStrong, backgroundColor: color.flat },
  optionOn: { borderColor: color.chalk, backgroundColor: color.rig },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 24 },
  input: { ...type.callout, color: color.chalk, height: 48, paddingHorizontal: space.m, borderRadius: radius.s, borderWidth: 1, borderColor: color.hairlineStrong, backgroundColor: color.flat },
});

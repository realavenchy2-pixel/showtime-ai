import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { formatTime } from '@/engine/director';
import { color, radius, space } from '@/theme/tokens';

import { T } from './T';

/** A moment of the song, to type: 1:05, or 65. */
export function TimeRow({ label, value, onChange, trailing }: { label: string; value: number; onChange: (t: number) => void; trailing?: string }) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    if (text === null) return;
    const m = /^(\d+):(\d{1,2})$/.exec(text.trim());
    const t = m ? Number(m[1]) * 60 + Number(m[2]) : Number(text.trim());
    if (text.trim() && Number.isFinite(t) && t >= 0) onChange(t);
    setText(null);
  };
  return (
    <View style={styles.row}>
      <T v="callout" style={styles.label}>
        {label}
      </T>
      <TextInput
        value={text ?? formatTime(value)}
        onChangeText={setText}
        onBlur={commit}
        onSubmitEditing={commit}
        keyboardType="numbers-and-punctuation"
        style={styles.time}
        accessibilityLabel={`${label}, type a time like 1:05`}
      />
      {trailing ? (
        <T v="caption" c="smoke" style={styles.flex}>
          {trailing}
        </T>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  label: { width: 72 },
  flex: { flex: 1 },
  time: { width: 76, minHeight: 40, paddingHorizontal: space.m, borderRadius: radius.s, backgroundColor: color.flat, color: color.chalk, fontSize: 16, textAlign: 'center' },
});

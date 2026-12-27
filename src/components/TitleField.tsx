import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { Pencil } from '@/components/icons';
import { color, radius, space, type } from '@/theme/tokens';

/** A name they can change right where it stands: tap it, type, done. Emptied, it goes back to what it was. */
export function TitleField({ value, onChange, label, placeholder }: { value: string; onChange: (title: string) => void; label: string; placeholder?: string }) {
  const [draft, setDraft] = useState<string>();
  const done = () => {
    if (draft !== undefined && draft.trim() !== value) onChange(draft);
    setDraft(undefined);
  };
  const typing = draft !== undefined;
  return (
    <View style={[styles.row, typing && styles.typing]}>
      <TextInput
        value={draft ?? value}
        onFocus={() => setDraft(value)}
        onChangeText={setDraft}
        onBlur={done}
        onSubmitEditing={done}
        selectTextOnFocus
        maxLength={60}
        returnKeyType="done"
        style={styles.input}
        placeholder={placeholder}
        placeholderTextColor={color.ash}
        accessibilityLabel={label}
      />
      <Pencil size={16} color={typing ? color.chalk : color.smoke} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 48, paddingHorizontal: space.l, borderRadius: radius.m, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
  typing: { borderColor: color.chalk, backgroundColor: color.flat },
  input: { ...type.body, flex: 1, minWidth: 0, color: color.chalk, minHeight: 46 },
});

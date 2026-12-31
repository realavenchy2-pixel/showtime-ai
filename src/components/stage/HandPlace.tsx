import { StyleSheet, TextInput } from 'react-native';

import { placeWords, roomOf, roomsFor, setHandRoom, setHandWords } from '@/engine/byHand';
import type { Project } from '@/engine/types';
import { color, radius, space, type } from '@/theme/tokens';

import { Chips } from '../Chips';

/** Where a take goes: any of the rooms, or their own words for one. `onChange` runs a change to the project. */
export function HandPlace({ project, onChange }: { project: Project; onChange: (fn: (p: Project) => Project) => void }) {
  const room = roomOf(project);
  return (
    <>
      <Chips<string> label="The room" value={room?.id} onChange={(id) => onChange((p) => setHandRoom(p, id))} options={roomsFor(project).map((r) => ({ value: r.id, label: r.title }))} />
      <TextInput
        key={`${room?.id ?? 'own'}:${project.byHand?.words ? 'theirs' : 'ours'}`}
        defaultValue={placeWords(project)}
        onEndEditing={(e) => onChange((p) => setHandWords(p, e.nativeEvent.text))}
        onBlur={(e) => {
          const text = (e.nativeEvent as { text?: string }).text ?? (e.target as unknown as { value?: string })?.value;
          if (text !== undefined) onChange((p) => setHandWords(p, text));
        }}
        multiline
        maxLength={1200}
        placeholder="A church basement at night, wood panels, one bulb, the band in a circle."
        placeholderTextColor={color.ash}
        style={styles.words}
        accessibilityLabel="The place, in your words"
      />
    </>
  );
}

const styles = StyleSheet.create({
  // 16, or a phone zooms in on it.
  words: { ...type.body, fontSize: 16, color: color.chalk, minHeight: 132, padding: space.m, borderRadius: radius.m, backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairline, textAlignVertical: 'top' },
});

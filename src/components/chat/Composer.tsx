import { ArrowUp, Video } from '@/components/icons';
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { firstName } from '@/lib/names';
import { useDirector } from '@/live/cast';
import { color, gutter, radius, space, type } from '@/theme/tokens';

import { Press } from '../Press';

interface Props {
  onSend: (text: string) => void;
  bottomInset: number;
  /** Talk to the director face to face. Only when the studio has a face for them. */
  onTalk?: () => void;
}

/** Talk to the director. Ideas get filed to the stage where they're used. */
export function Composer({ onSend, bottomInset, onTalk }: Props) {
  const [text, setText] = useState('');
  const director = useDirector();
  const name = director ? `${firstName(director.name)}, your director` : 'your director';
  const ready = text.trim().length > 0;
  const send = () => {
    if (!ready) return;
    onSend(text);
    setText('');
  };

  return (
    <View style={[styles.bar, { paddingBottom: Math.max(bottomInset, space.m) }]}>
      {onTalk ? (
        <Press onPress={onTalk} accessibilityLabel={`Talk to ${name}, face to face`} style={[styles.send, styles.sendIdle]} hitSlop={6}>
          <Video size={20} color={color.chalk} strokeWidth={2.2} />
        </Press>
      ) : null}
      <TextInput
        nativeID="director-input"
        value={text}
        onChangeText={setText}
        onSubmitEditing={send}
        placeholder={`Talk to ${name}`}
        placeholderTextColor={color.ash}
        style={styles.input}
        returnKeyType="send"
        submitBehavior="submit"
        accessibilityLabel="Message to the director"
        autoCapitalize="sentences"
        autoComplete="off"
        textContentType="none"
        keyboardAppearance="dark"
        maxLength={400}
      />
      <Press
        onPress={send}
        disabled={!ready}
        accessibilityLabel="Send"
        style={[styles.send, ready ? styles.sendReady : styles.sendIdle]}
        hitSlop={6}>
        <ArrowUp size={20} color={ready ? color.stage : color.ash} strokeWidth={2.6} />
      </Press>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
    paddingHorizontal: gutter,
    paddingTop: space.m,
    backgroundColor: color.curtain,
    borderTopWidth: 1,
    borderTopColor: color.hairline,
  },
  input: {
    ...type.body,
    flex: 1,
    // Shrinks to make room for the buttons beside it.
    minWidth: 0,
    minHeight: 46,
    paddingHorizontal: space.l,
    paddingVertical: space.m,
    borderRadius: radius.l,
    backgroundColor: color.flat,
    color: color.chalk,
  },
  send: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendReady: {
    backgroundColor: color.chalk,
  },
  sendIdle: {
    backgroundColor: color.flat,
  },
});

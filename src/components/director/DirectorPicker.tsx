import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { Check } from '@/components/icons';
import { Press } from '@/components/Press';
import { T } from '@/components/T';
import { haptic } from '@/lib/haptics';
import type { CastMember } from '@/live/client';
import { savedDirector } from '@/live/callState';
import { loadCast } from '@/live/session';
import { color, radius, space } from '@/theme/tokens';

/**
 * Pick your director: a lineup of lifelike faces, each with its own voice. The pick stays on this
 * device. Names and faces only: the artist never sees who makes them.
 */
export function DirectorPicker({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (member: CastMember) => void }) {
  const [cast, setCast] = useState<CastMember[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<string | undefined>(() => savedDirector()?.castId);

  useEffect(() => {
    if (!visible) return;
    let live = true;
    loadCast().then(
      (list) => {
        if (!live) return;
        setFailed(false);
        setCast(list);
        setChosen((c) => (c && list.some((m) => m.id === c) ? c : list[0]?.id));
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [visible]);

  const pick = cast?.find((m) => m.id === chosen);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.scrim}>
        <View style={styles.card} accessibilityViewIsModal>
          <T v="title">Pick your director</T>
          <T v="body" c="smoke">
            They see your spots, plan the scenes with you, and watch every take. Change them any time.
          </T>
          {failed ? (
            <T v="body" c="smoke">
              The directors couldn&apos;t load. Check your connection and try again.
            </T>
          ) : !cast ? (
            <ActivityIndicator color={color.chalk} style={styles.loading} />
          ) : cast.length === 0 ? (
            <T v="body" c="smoke">
              No directors are set up on this studio yet.
            </T>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
              {cast.map((m) => {
                const on = m.id === chosen;
                return (
                  <Press
                    key={m.id}
                    onPress={() => {
                      haptic.select();
                      setChosen(m.id);
                    }}
                    style={[styles.member, on && styles.memberOn]}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={m.name}>
                    <View style={styles.face}>
                      {m.image ? <Image source={{ uri: m.image }} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
                      {on ? (
                        <View style={styles.check}>
                          <Check size={12} color={color.ink} strokeWidth={3} />
                        </View>
                      ) : null}
                    </View>
                    <T v="callout" numberOfLines={1} style={styles.name}>
                      {m.name}
                    </T>
                  </Press>
                );
              })}
            </ScrollView>
          )}
          <View style={styles.actions}>
            <Button label={pick ? `Talk to ${pick.name}` : 'Talk to your director'} disabled={!pick} onPress={() => pick && onPick(pick)} />
            <Button label="Not now" variant="quiet" onPress={onClose} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: color.scrim, alignItems: 'center', justifyContent: 'center', padding: space.l },
  card: { width: '100%', maxWidth: 520, backgroundColor: color.curtain, borderRadius: radius.l, borderWidth: 1, borderColor: color.hairlineStrong, padding: space.xl, gap: space.m },
  loading: { paddingVertical: space.xxl },
  row: { gap: space.m, paddingVertical: space.s },
  member: { width: 116, gap: space.s, padding: space.xs, borderRadius: radius.m, borderWidth: 2, borderColor: 'transparent' },
  memberOn: { borderColor: color.accent },
  face: { width: '100%', aspectRatio: 3 / 4, borderRadius: radius.s, overflow: 'hidden', backgroundColor: color.flat },
  check: { position: 'absolute', top: 6, right: 6, width: 20, height: 20, borderRadius: 10, backgroundColor: color.accent, alignItems: 'center', justifyContent: 'center' },
  name: { textAlign: 'center' },
  actions: { marginTop: space.s, gap: space.xs },
});

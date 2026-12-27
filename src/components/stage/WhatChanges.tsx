import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ChevronDown, ChevronRight } from '@/components/icons';
import { BY_HAND_SUMMARY, CHANGES_SUMMARY, NOTHING_CHANGES, whatChanges, type Change } from '@/engine/byHand';
import type { Project } from '@/engine/types';
import { haptic } from '@/lib/haptics';
import { color, radius, space } from '@/theme/tokens';

import { Press } from '../Press';
import { T } from '../T';

const TAG = { stays: 'Stays', changes: 'Changes', added: 'Added', fill: 'Fixable' } as const;

function Rows({ rows }: { rows: Change[] }) {
  return rows.map((x) => (
    <View key={x.id} style={styles.row}>
      <View style={styles.tag}>
        <T v="micro" c={x.id === 'stays' ? 'chalk' : 'smoke'}>
          {TAG[x.id]}
        </T>
      </View>
      <View style={styles.words}>
        <T v="callout">{x.title}</T>
        <T v="caption" c="smoke">
          {x.detail}
        </T>
      </View>
    </View>
  ));
}

/**
 * What the switch keeps, changes and adds, said in one line with all of it a tap away, so nobody's surprised by
 * what happened to the mic or to the people behind them. `opens`: when new places do. `byHand`: for the owner,
 * who picks what stays himself.
 */
export function WhatChanges({ project, opens, byHand }: { project: Project; opens?: string; byHand?: boolean }) {
  const [open, setOpen] = useState(false);
  const Chevron = open ? ChevronDown : ChevronRight;
  const summary = byHand ? BY_HAND_SUMMARY : CHANGES_SUMMARY;
  return (
    <View style={styles.list}>
      <Press
        onPress={() => {
          haptic.select();
          setOpen((v) => !v);
        }}
        scaleTo={0.99}
        style={styles.head}
        accessibilityLabel={`What stays and what changes. ${summary}`}
        accessibilityState={{ expanded: open }}
      >
        <View style={styles.words}>
          <T v="callout">What stays, what changes</T>
          <T v="caption" c="smoke">
            {summary}
          </T>
        </View>
        <Chevron size={18} color={color.smoke} />
      </Press>
      {!open ? null : byHand ? (
        <Rows rows={whatChanges(project, true)} />
      ) : (
        <>
          <T v="label">Where you are</T>
          <Rows rows={[NOTHING_CHANGES]} />
          <T v="label">{opens ? `Somewhere new, from ${opens}` : 'Somewhere new'}</T>
          <Rows rows={whatChanges(project)} />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { padding: space.l, gap: space.l, borderRadius: radius.m, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  row: { flexDirection: 'row', gap: space.m },
  tag: { width: 68, paddingTop: 3 },
  words: { flex: 1, gap: 2 },
});

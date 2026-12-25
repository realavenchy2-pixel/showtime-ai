import { Linking, StyleSheet, View } from 'react-native';

import { Header, Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { space } from '@/theme/tokens';

/** Who answers questions about someone's data or money. Shown on the terms and privacy pages. */
export const CONTACT_EMAIL = 'realavenchy2@gmail.com';

export interface LegalSection {
  title: string;
  body: string[];
}

/** The terms and the privacy policy: plain words, one idea per paragraph. */
export function LegalPage({ title, updated, intro, sections }: { title: string; updated: string; intro: string; sections: LegalSection[] }) {
  return (
    <Screen header={<Header title={title} fallback="/" />}>
      <View style={styles.block}>
        <T v="title" accessibilityRole="header">
          {title}
        </T>
        <T v="caption" c="ash">{`Last updated ${updated}`}</T>
        <T v="body" c="smoke">
          {intro}
        </T>
      </View>
      {sections.map((s) => (
        <View key={s.title} style={styles.block}>
          <T v="heading" accessibilityRole="header">
            {s.title}
          </T>
          {s.body.map((p) => (
            <T key={p} v="body" c="smoke">
              {p}
            </T>
          ))}
        </View>
      ))}
      <View style={styles.block}>
        <T v="heading" accessibilityRole="header">
          Questions
        </T>
        <T v="body" c="chalk" onPress={() => void Linking.openURL(`mailto:${CONTACT_EMAIL}`)} accessibilityRole="link">
          {CONTACT_EMAIL}
        </T>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  block: { gap: space.s },
});

import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { runCheckup, type ServiceCheck } from '@/live/client';
import { useServer } from '@/live/session';
import { color, radius, space } from '@/theme/tokens';

import { Button } from './Button';
import { Press } from './Press';
import { T } from './T';

const STATE: Record<ServiceCheck['state'], { word: string; good?: boolean; bad?: boolean }> = {
  ok: { word: 'Working', good: true },
  test: { word: 'Test mode' },
  small: { word: 'Small plan' },
  soon: { word: 'January' },
  off: { word: 'Not set up' },
  billing: { word: 'Needs money', bad: true },
  key: { word: 'Wrong key', bad: true },
  missing: { word: 'No key', bad: true },
  error: { word: 'Not working', bad: true },
};

/**
 * The owner only: does every service behind the app really work, and is it paid for? It makes the
 * smallest real call to each one, so a card that's missing shows up here and not in the middle of an
 * artist's video. Artists never see this, or these names.
 */
export function CheckupCard() {
  const config = useServer((s) => s.config);
  const [busy, setBusy] = useState(false);
  const [services, setServices] = useState<ServiceCheck[]>();
  const [failed, setFailed] = useState<string>();

  const run = async () => {
    if (!config) return;
    setBusy(true);
    setFailed(undefined);
    try {
      setServices((await runCheckup(config)).services);
    } catch (err) {
      setFailed(err instanceof Error ? err.message : 'The checkup did not finish. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const order = { bad: 0, plain: 1, good: 2 };
  const rank = (s: ServiceCheck) => (STATE[s.state].bad ? order.bad : STATE[s.state].good ? order.good : order.plain);
  const list = services ? [...services].sort((a, b) => rank(a) - rank(b)) : [];
  const broken = list.filter((s) => STATE[s.state].bad).length;
  // Works for the owner alone, and not yet for anybody who isn't.
  const left = list.filter((s) => s.state === 'test' || s.state === 'small').length;

  return (
    <View style={styles.card}>
      <T v="label">Studio checkup</T>
      <T v="caption" c="smoke">
        {services
          ? broken
            ? `${broken} ${broken === 1 ? 'thing needs' : 'things need'} you. Tap one to fix it.`
            : left
              ? `It all works. ${left === 1 ? 'One thing is' : `${left} things are`} left before strangers can pay and get a director.`
              : 'Everything that should be on is on.'
          : 'Tries every service behind the app for real and tells you which ones need a card. It costs you about 20 cents.'}
      </T>
      {list.map((s) => {
        const state = STATE[s.state];
        return (
          <Press key={s.id} onPress={() => void Linking.openURL(s.fix)} scaleTo={0.99} style={styles.row} accessibilityLabel={`${s.name}, ${state.word}. ${s.detail}`}>
            <View style={styles.flex}>
              <T v="callout">{s.name}</T>
              <T v="caption" c="ash">
                {s.does}
              </T>
              <T v="caption" c="smoke" numberOfLines={4}>
                {s.detail}
              </T>
            </View>
            <T v="callout" c={state.bad ? 'accentText' : state.good ? 'success' : 'smoke'}>
              {state.word}
            </T>
          </Press>
        );
      })}
      {failed ? (
        <T v="caption" c="accentText" accessibilityRole="alert">
          {failed}
        </T>
      ) : null}
      <Button label={services ? 'Run it again' : 'Run the checkup'} variant="secondary" busy={busy} onPress={() => void run()} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: color.curtain, borderRadius: radius.m, borderWidth: 1, borderColor: color.hairline, padding: space.l, gap: space.m },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.m, paddingVertical: space.s, borderTopWidth: 1, borderTopColor: color.hairline },
  flex: { flex: 1, minWidth: 0, gap: 2 },
});

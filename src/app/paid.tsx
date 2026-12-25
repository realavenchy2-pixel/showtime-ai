import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { Check } from '@/components/icons';
import { Header, Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { formatCredits } from '@/engine/actions';
import { balanceBeforePaying, refreshAccount, useAccount } from '@/live/account';
import { color, space } from '@/theme/tokens';

// Stripe sends the artist here after paying. The credits arrive a moment later, when Stripe tells
// the server the payment went through, so this waits for them instead of trusting the redirect.

const PLAN_ITEMS: Record<string, string> = { standard: 'Standard', premium: 'Premium' };

export default function PaidScreen() {
  const { item } = useLocalSearchParams<{ item?: string }>();
  const user = useAccount((a) => a.user);
  const [arrived, setArrived] = useState(false);
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    let live = true;
    let tries = 0;
    const start = balanceBeforePaying() ?? useAccount.getState().user?.credits ?? 0;
    const wanted = item ? PLAN_ITEMS[item] : undefined;
    const check = async () => {
      const u = await refreshAccount();
      if (!live) return;
      if (u && (u.credits > start || (wanted && u.plan === wanted))) return setArrived(true);
      tries += 1;
      if (tries >= 10) setSlow(true);
      if (tries < 30) setTimeout(() => void check(), 2000);
    };
    void check();
    return () => {
      live = false;
    };
  }, [item]);

  return (
    <Screen header={<Header title="Payment" close fallback="/" />}>
      <View style={styles.center}>
        {arrived ? <Check size={40} color={color.success} /> : <ActivityIndicator color={color.chalk} />}
        <T v="title" style={styles.text}>
          {arrived ? 'You’re all set' : 'Adding your credits…'}
        </T>
        <T v="body" c="smoke" style={styles.text}>
          {arrived && user
            ? `You have ${formatCredits(user.credits)}${user.plan ? ` on the ${user.plan} plan` : ''}.`
            : slow
              ? 'Payment went through. Your credits can take a minute to show up. You can keep going; they’ll appear on their own.'
              : 'Payment went through. This takes a few seconds.'}
        </T>
      </View>
      <Button label="Make a video" onPress={() => router.replace('/')} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', gap: space.m, paddingVertical: space.xl },
  text: { textAlign: 'center' },
});

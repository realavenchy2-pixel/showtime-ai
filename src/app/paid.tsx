import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { Check, Clock } from '@/components/icons';
import { Header, Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { formatCredits } from '@/engine/pricing';
import { keepWayBack, keptWayBack, wayBackLabel } from '@/lib/paying';
import { checkPayment, useAccount } from '@/live/account';
import { StudioError } from '@/live/client';
import { color, space } from '@/theme/tokens';

// Stripe sends the artist here after paying. Being sent here isn't proof of anything, so the studio asks
// Stripe about this exact payment, and until it has an answer this page says it's still finding out.

/**
 * `checking`: asking. `ready`: paid, credits in. `slow`: paid, credits still on their way. `unpaid`: Stripe
 * hasn't got the money yet. `lost`: couldn't ask. `nothing`: no payment here to show. `out`: signed out.
 */
type Where = 'checking' | 'ready' | 'slow' | 'unpaid' | 'lost' | 'nothing' | 'out';

const EVERY_MS = 2000;
/** About twenty seconds of asking before it says it's taking a while. */
const TRIES = 10;

export default function PaidScreen() {
  const { session_id: id, item } = useLocalSearchParams<{ session_id?: string; item?: string }>();
  const user = useAccount((a) => a.user);
  const [where, setWhere] = useState<Where>(id ? 'checking' : 'nothing');
  const [way] = useState(keptWayBack);
  const run = useRef(0);

  const check = useCallback(async () => {
    if (!id) return;
    const mine = (run.current += 1);
    let last: Where = 'lost';
    for (let n = 0; n < TRIES; n++) {
      if (n) await new Promise((r) => setTimeout(r, EVERY_MS));
      if (mine !== run.current) return;
      try {
        const { paid, ready } = await checkPayment(id);
        if (mine !== run.current) return;
        if (ready) return setWhere('ready');
        last = paid ? 'slow' : 'unpaid';
      } catch (err) {
        if (mine !== run.current) return;
        const code = err instanceof StudioError ? err.code : undefined;
        if (code === 'SIGN_IN') return setWhere('out');
        if (code === 'NOT_YOURS' || code === 'BAD_SESSION') return setWhere('nothing');
        last = 'lost';
      }
    }
    setWhere(last);
  }, [id]);

  useEffect(() => {
    void check();
    return () => {
      run.current += 1;
    };
  }, [check]);

  const on = () => {
    keepWayBack({});
    router.replace((way.back ?? '/') as never);
  };
  const words: Record<Where, { title: string; body: string }> = {
    checking: { title: 'Confirming your payment', body: 'This takes a few seconds.' },
    ready: { title: "You're all set", body: user ? `You have ${formatCredits(user.credits)}${user.plan ? ` on the ${user.plan} plan` : ''}.` : '' },
    slow: { title: 'Your payment went through', body: "Your credits are taking longer than usual to land. They're yours either way, and checking again doesn't charge you again." },
    unpaid: { title: "Your payment hasn't gone through yet", body: "Some banks take a few minutes. Your credits land once it does. If you didn't finish paying, nothing was charged." },
    lost: { title: "Couldn't check your payment", body: "The studio didn't answer. If you paid, your credits are safe. Checking again doesn't charge you again." },
    nothing: { title: 'No payment to show here', body: 'If you just paid, make sure you are signed in with the same account.' },
    out: { title: 'Sign in to see your credits', body: 'You were signed out while you were paying. Your payment is on your account.' },
  };
  const { title, body } = words[where];
  const stuck = where === 'slow' || where === 'unpaid' || where === 'lost';
  const self = `/paid?${[item ? `item=${encodeURIComponent(item)}` : '', id ? `session_id=${encodeURIComponent(id)}` : ''].filter(Boolean).join('&')}`;

  return (
    <Screen header={<Header title="Payment" close onBack={on} />}>
      <View style={styles.center} accessibilityLiveRegion="polite">
        {where === 'checking' ? <ActivityIndicator color={color.chalk} /> : where === 'ready' ? <Check size={40} color={color.success} /> : <Clock size={36} color={color.smoke} />}
        <T v="title" style={styles.text}>
          {title}
        </T>
        <T v="body" c="smoke" style={styles.text}>
          {body}
        </T>
      </View>
      {where === 'ready' ? (
        <Button label={wayBackLabel(way)} onPress={on} />
      ) : where === 'out' ? (
        <Button label="Sign in" onPress={() => router.replace(`/signin?next=${encodeURIComponent(self)}` as never)} />
      ) : stuck ? (
        <Button
          label="Check again"
          onPress={() => {
            setWhere('checking');
            void check();
          }}
        />
      ) : null}
      {where === 'ready' ? null : <Button label={way.back ? 'Back to your video' : 'Back to Showtime'} variant="quiet" onPress={on} />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', gap: space.m, paddingVertical: space.xl },
  text: { textAlign: 'center' },
});

import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useEffectEvent, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { Check, Clock } from '@/components/icons';
import { Header, Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { usd } from '@/engine/pricing';
import { keepWayBack, keptWayBack, wayBackLabel } from '@/lib/paying';
import { checkPayment, useAccount } from '@/live/account';
import { StudioError } from '@/live/client';
import { color, space } from '@/theme/tokens';

// Stripe sends the artist here after paying. Being sent here isn't proof of anything, so the studio asks
// Stripe about this exact payment, and until it has an answer this page says it's still finding out.

/**
 * `checking`: asking. `ready`: paid, and it's on their balance. `slow`: paid, and still on its way. `unpaid`: Stripe
 * hasn't got the money yet. `lost`: couldn't ask. `nothing`: no payment here to show. `out`: signed out.
 */
type Where = 'checking' | 'ready' | 'slow' | 'unpaid' | 'lost' | 'nothing' | 'out';

const EVERY_MS = 2000;
/** About twenty seconds of asking before it says it's taking a while. */
const TRIES = 10;

export default function PaidScreen() {
  const { session_id: id } = useLocalSearchParams<{ session_id?: string }>();
  const user = useAccount((a) => a.user);
  const [where, setWhere] = useState<Where>(id ? 'checking' : 'nothing');
  const [way] = useState(keptWayBack);
  /** Each time they ask again. */
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!id) return;
    let on = true;
    const ask = async (): Promise<Where> => {
      let last: Where = 'lost';
      for (let n = 0; on && n < TRIES; n++) {
        if (n) await new Promise((r) => setTimeout(r, EVERY_MS));
        try {
          const { paid, ready } = await checkPayment(id);
          if (ready) return 'ready';
          last = paid ? 'slow' : 'unpaid';
        } catch (err) {
          const code = err instanceof StudioError ? err.code : undefined;
          if (code === 'SIGN_IN') return 'out';
          if (code === 'NOT_YOURS' || code === 'BAD_SESSION') return 'nothing';
          last = 'lost';
        }
      }
      return last;
    };
    void ask().then((found) => on && setWhere(found));
    return () => {
      on = false;
    };
  }, [id, round]);

  const on = () => {
    keepWayBack({});
    router.replace((way.back ?? '/') as never);
  };
  // They were saving a video and it's paid for: straight back to it, which starts by itself.
  const goOn = useEffectEvent(on);
  const saving = where === 'ready' && way.doing === 'export' && !!way.back;
  useEffect(() => {
    if (!saving) return;
    const timer = setTimeout(goOn, 900);
    return () => clearTimeout(timer);
  }, [saving]);
  const words: Record<Where, { title: string; body: string }> = {
    checking: { title: 'Confirming your payment', body: 'This takes a few seconds.' },
    ready: { title: "You're all set", body: user ? `You have ${usd(user.balance)} to spend.` : '' },
    slow: { title: 'Your payment went through', body: "It's taking longer than usual to land on your balance. It's yours either way, and checking again doesn't charge you again." },
    unpaid: { title: "Your payment hasn't gone through yet", body: "Some banks take a few minutes, and your balance goes up once it does. If you didn't finish paying, nothing was charged." },
    lost: { title: "Couldn't check your payment", body: "The studio didn't answer. If you paid, it's safe. Checking again doesn't charge you again." },
    nothing: { title: 'No payment to show here', body: 'If you just paid, make sure you are signed in with the same account.' },
    out: { title: 'Sign in to see your balance', body: 'You were signed out while you were paying. Your payment is on your account.' },
  };
  const { title, body } = words[where];
  const stuck = where === 'slow' || where === 'unpaid' || where === 'lost';
  const self = `/paid${id ? `?session_id=${encodeURIComponent(id)}` : ''}`;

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
            setRound((n) => n + 1);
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

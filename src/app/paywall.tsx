import { router } from 'expo-router';
import { useState } from 'react';

import { Check } from '@/components/icons';
import { LoopVideo } from '@/components/LoopVideo';
import { HERO_WIPE_WIDE } from '@/lib/examples';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { Press } from '@/components/Press';
import { goBack, Header, Screen, SectionTitle } from '@/components/Screen';
import { T } from '@/components/T';
import { showToast } from '@/components/Toast';
import { useApp, type PlanId } from '@/engine/store';
import { buy, manageBilling, useAccount } from '@/live/account';
import type { BuyItem } from '@/live/client';
import { haptic } from '@/lib/haptics';
import { color, radius, space } from '@/theme/tokens';

// The same items and prices the server sells (server/src/stripe.mjs). A credit covers a started minute
// of switched video, or two videos shot where you are (src/engine/pricing.ts).

const PLANS: { id: Exclude<PlanId, 'Free trial'>; item: BuyItem; price: string; credits: number; perks: string[] }[] = [
  {
    id: 'Standard',
    item: 'standard',
    price: '$149 a month',
    credits: 2,
    perks: ['2 credits a month: 2 minutes of switched video, or 4 videos shot where you are', 'Free touch-ups on every video', 'Switched at 720p. Exports at 1080p from a computer, 720p from a phone', 'All VFX packs'],
  },
  {
    id: 'Premium',
    item: 'premium',
    price: '$299 a month',
    credits: 2,
    perks: ['2 credits a month, switched at full 1080p', 'Free touch-ups on every video', '1440p and 4K exports included', 'All VFX packs'],
  },
];

const PACKS: { credits: number; item: BuyItem; price: string; note: string }[] = [
  { credits: 1, item: 'pack1', price: '$79', note: 'Up to a minute of switched video, or two videos shot where you are' },
  { credits: 3, item: 'pack3', price: '$199', note: 'A full song switched (up to 3 minutes), or six shot where you are. Save $38' },
];

export default function PaywallScreen() {
  const plan = useApp((s) => s.plan);
  const addCredits = useApp((s) => s.addCredits);
  const setPlan = useApp((s) => s.setPlan);

  // Real payments when the server takes them: sign in, then Stripe Checkout. The demo's purchases are simulated.
  const preview = useApp((s) => s.preview);
  const live = useAccount((a) => !preview && a.status !== 'none' && a.status !== 'unknown' && !!a.options?.payments);
  const signedIn = useAccount((a) => a.status === 'in');
  const [busy, setBusy] = useState<BuyItem | 'manage' | null>(null);

  const checkout = async (item: BuyItem) => {
    if (!signedIn) {
      router.push({ pathname: '/signin', params: { next: '/paywall' } });
      return;
    }
    setBusy(item);
    try {
      await buy(item);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Checkout didn’t open. Try again.');
      setBusy(null);
    }
  };

  const manage = async () => {
    setBusy('manage');
    try {
      await manageBilling();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'That didn’t open. Try again.');
      setBusy(null);
    }
  };

  const buyPack = (pack: (typeof PACKS)[number]) => {
    if (live) {
      void checkout(pack.item);
      return;
    }
    addCredits(pack.credits);
    haptic.success();
    showToast(`${pack.credits} ${pack.credits === 1 ? 'credit' : 'credits'} added`);
    goBack();
  };

  return (
    <Screen header={<Header title="Credits and plans" close />}>
      <Press onPress={() => router.push('/examples')} style={styles.preview} accessibilityLabel="Watch a real before and after, then see more examples">
        <LoopVideo source={HERO_WIPE_WIDE} style={StyleSheet.absoluteFill} />
        <View style={styles.previewCaption}>
          <T v="micro">Real before → after · see more examples</T>
        </View>
      </Press>
      <T v="body" c="smoke">
        Every video shows its full price before anything renders. 1 credit covers each started minute of switched video, so a 30-second snippet is 1 credit and a 3-minute song is 3.
      </T>
      <T v="caption" c="ash">
        {live
          ? signedIn
            ? 'Checkout is secure with Stripe. Plans renew monthly; cancel any time from your account.'
            : 'Sign in first, so your credits follow you to any device.'
          : 'Demo prices. Purchases here are simulated, nothing is charged.'}
      </T>
      {live && signedIn && plan !== 'Free trial' ? (
        <Button label={busy === 'manage' ? 'Opening…' : 'Manage subscription'} variant="secondary" onPress={() => void manage()} disabled={!!busy} />
      ) : null}

      <View style={styles.block}>
        <SectionTitle detail="Credits refill every month. Cancel any time, at least a day before renewal.">Plans</SectionTitle>
        {PLANS.map((p) => {
          const active = plan === p.id;
          return (
            <Press
              key={p.id}
              onPress={() => {
                if (live) {
                  // One plan at a time: a change goes through the subscription page.
                  void (plan !== 'Free trial' && signedIn ? manage() : checkout(p.item));
                  return;
                }
                setPlan(p.id);
                addCredits(p.credits);
                haptic.success();
                showToast(`${p.id} plan started, ${p.credits} credits added`);
                goBack();
              }}
              disabled={active || !!busy}
              scaleTo={0.99}
              style={[styles.card, active && styles.cardActive]}
              accessibilityLabel={`${p.id} plan, ${p.price}${active ? ', current plan' : ''}`}>
              <View style={styles.cardHead}>
                <T v="label">{p.id}</T>
                <T v="callout" c="smoke">
                  {active ? 'Your plan' : busy === p.item ? 'Opening checkout…' : p.price}
                </T>
              </View>
              {p.perks.map((perk) => (
                <View key={perk} style={styles.perk}>
                  <Check size={16} color={color.chalk} />
                  <T v="caption" c="smoke">
                    {perk}
                  </T>
                </View>
              ))}
            </Press>
          );
        })}
      </View>

      <View style={styles.block}>
        <SectionTitle detail="Credits never expire. A video shot where you are is half a credit. Touch-ups are free; only switched minutes a video didn't have before use credits.">One-off credits</SectionTitle>
        {PACKS.map((pack) => (
          <View key={pack.credits} style={styles.pack}>
            <View style={styles.packText}>
              <T v="callout">{`${pack.credits} ${pack.credits === 1 ? 'credit' : 'credits'}`}</T>
              <T v="caption" c="smoke">
                {pack.note}
              </T>
            </View>
            <Button label={busy === pack.item ? 'Opening…' : `Buy for ${pack.price}`} variant="secondary" onPress={() => buyPack(pack)} disabled={!!busy} />
          </View>
        ))}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  preview: { width: '100%', aspectRatio: 16 / 9, borderRadius: radius.l, overflow: 'hidden', backgroundColor: color.flat },
  previewCaption: { position: 'absolute', left: space.m, bottom: space.m, paddingHorizontal: space.s, paddingVertical: 4, borderRadius: radius.s, backgroundColor: color.scrim },
  block: {
    gap: space.m,
  },
  card: {
    backgroundColor: color.curtain,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: color.hairline,
    padding: space.l,
    gap: space.s,
  },
  cardActive: {
    borderColor: color.chalk,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginBottom: space.xs,
  },
  perk: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s,
  },
  pack: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.m,
    minHeight: 64,
    borderBottomWidth: 1,
    borderBottomColor: color.hairline,
  },
  packText: {
    flex: 1,
    gap: 2,
  },
});

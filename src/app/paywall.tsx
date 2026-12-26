import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';

import { Check } from '@/components/icons';
import { LoopVideo } from '@/components/LoopVideo';
import { ANIME_PICTURE } from '@/lib/animeStyles';
import { HERO_WIPE_WIDE } from '@/lib/examples';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { Dialog } from '@/components/Dialog';
import { SaveBanner, saveOriginals } from '@/components/SaveBanner';
import { Press } from '@/components/Press';
import { goBack, Header, Screen, SectionTitle } from '@/components/Screen';
import { T } from '@/components/T';
import { showToast } from '@/components/Toast';
import { useApp, type PlanId } from '@/engine/store';
import { buy, manageBilling, refreshAccount, useAccount, useAnimeOn, useBuying, useFreeVideo, useOwner, useSwitchOpens } from '@/live/account';
import type { BuyItem } from '@/live/client';
import { haptic } from '@/lib/haptics';
import { keptWayBack, paywallPath, readWayBack } from '@/lib/paying';
import { unsavedLine, useUnsaved } from '@/media/unsaved';
import { color, radius, space } from '@/theme/tokens';

// The same items and prices the server sells (server/src/stripe.mjs). A credit covers a started minute
// of switched video, or two videos shot where you are (src/engine/pricing.ts).

type Plan = { id: Exclude<PlanId, 'Free trial'>; item: BuyItem; price: string; credits: number; perks: string[] };

/** What each plan gets you today. Until the switch opens, that's videos shot where you are, and anime. */
function plansFor(opens: string | undefined, anime: boolean): Plan[] {
  const four = anime ? '4 videos, shot where you are or anime' : '4 videos shot where you are';
  const now = opens ? `2 credits a month: ${four}` : `2 credits a month: 2 minutes in new places, or ${four}`;
  const later = opens ? `From ${opens}, new places: ` : 'New places ';
  return [
    {
      id: 'Standard',
      item: 'standard',
      price: '$149 a month',
      credits: 2,
      perks: [now, opens ? `${later}2 minutes a month at 720p` : 'New places at 720p', 'Free touch-ups on every video', 'Exports at 1080p from a computer, 720p from a phone', 'Every effects pack'],
    },
    {
      id: 'Premium',
      item: 'premium',
      price: '$299 a month',
      credits: 2,
      perks: [now, opens ? `${later}2 minutes a month at full 1080p` : 'New places at full 1080p', 'Free touch-ups on every video', '10 finished minutes of 1440p or 4K a month', 'Every effects pack'],
    },
  ];
}

function packsFor(opens: string | undefined, anime: boolean): { credits: number; item: BuyItem; price: string; note: string }[] {
  const videos = (n: string) => (anime ? `${n} videos, shot where you are or anime` : `${n} videos shot where you are`);
  return [
    { credits: 1, item: 'pack1', price: '$79', note: opens ? `${videos('Two')}. Or a minute in new places from ${opens}` : `Up to a minute in new places, or ${videos('two')}` },
    { credits: 3, item: 'pack3', price: '$199', note: opens ? `${videos('Six')}. Or 3 minutes in new places from ${opens}. Save $38` : `A full song in new places (up to 3 minutes), or ${videos('six')}. Save $38` },
  ];
}

export default function PaywallScreen() {
  // What they were in the middle of: it's where they land after, whether they paid or backed out of it.
  const asked = readWayBack(useLocalSearchParams<{ back?: string; doing?: string }>());
  const [way] = useState(() => (asked.back ? asked : keptWayBack()));
  const plan = useApp((s) => s.plan);
  const opens = useSwitchOpens();
  const freeVideo = useFreeVideo();
  const owner = useOwner();
  // Premium is for new places at full size: until they open there's nothing in it for anyone who isn't on it.
  const anime = useAnimeOn();
  // Their storyboard's waiting on half a credit: say that, not that something else is free.
  const drawing = way.doing === 'anime' && !owner;
  const plans = plansFor(opens, anime).filter((p) => p.id !== 'Premium' || !opens || plan === 'Premium');
  const packs = packsFor(opens, anime);
  const addCredits = useApp((s) => s.addCredits);
  const setPlan = useApp((s) => s.setPlan);

  // Real payments when the studio takes them: sign in, then Stripe Checkout. Only the demo pretends.
  const buying = useBuying();
  const live = buying === 'live';
  const shut = buying === 'closed' || buying === 'asking';
  const signedIn = useAccount((a) => a.status === 'in');
  const [busy, setBusy] = useState<BuyItem | 'manage' | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (buying === 'asking') void refreshAccount().finally(() => setTries((n) => n + 1));
  }, [buying]);
  // Checkout leaves this page, and a take that's only in this tab wouldn't be here when they get back.
  const loose = useUnsaved((s) => s.items);
  const [leaving, setLeaving] = useState<BuyItem>();

  const checkout = async (item: BuyItem, sure = false) => {
    if (!signedIn) {
      router.push(`/signin?next=${encodeURIComponent(paywallPath(way))}` as never);
      return;
    }
    if (loose.length && !sure) return setLeaving(item);
    setLeaving(undefined);
    setBusy(item);
    try {
      await buy(item, way);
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

  const buyPack = (pack: (typeof packs)[number]) => {
    if (live) {
      void checkout(pack.item);
      return;
    }
    addCredits(pack.credits);
    haptic.success();
    showToast(`${pack.credits} ${pack.credits === 1 ? 'credit' : 'credits'} added`);
    goBack(way.back);
  };

  return (
    <Screen header={<Header title="Credits and plans" close fallback={way.back} />}>
      <SaveBanner inset />
      {drawing ? (
        <View style={styles.waiting}>
          <Image source={ANIME_PICTURE.gloss} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition={{ top: '12%', left: '50%' }} />
          <LinearGradient colors={['rgba(7,7,10,0)', 'rgba(7,7,10,0.92)']} locations={[0.1, 0.72]} style={StyleSheet.absoluteFill} />
          <View style={styles.waitingText}>
            <T v="title">Your storyboard is saved</T>
            <T v="body">Half a credit draws it, brings it to life and covers redos. One credit makes two of them.</T>
            <Button label={busy === 'pack1' ? 'Opening…' : `Get 1 credit, ${packs[0].price}`} onPress={() => buyPack(packs[0])} disabled={!!busy || shut} />
          </View>
        </View>
      ) : (
        <Press onPress={() => router.push('/examples')} style={styles.preview} accessibilityLabel="Watch a real before and after, then see more examples">
          <LoopVideo source={HERO_WIPE_WIDE} style={StyleSheet.absoluteFill} />
          <View style={styles.previewCaption}>
            <T v="micro">{opens ? `New places open in ${opens}` : 'Real before → after · see more examples'}</T>
          </View>
        </Press>
      )}
      {owner ? (
        <View style={styles.free}>
          <T v="label">You own this studio</T>
          <T v="caption" c="smoke">
            Nothing you make is charged. This is what your artists see.
          </T>
        </View>
      ) : null}
      {/* Nobody should pay before they've had the free one. */}
      {freeVideo && !owner && !drawing ? (
        <View style={styles.free}>
          <T v="label">Your first video is free</T>
          <T v="caption" c="smoke">
            Shoot it where you are and you don&apos;t need any of this yet.
          </T>
          <Button label="Start your free video" onPress={() => router.replace('/new')} />
        </View>
      ) : null}
      <T v="body" c="smoke">
        {opens
          ? `A video shot where you are is half a credit${anime ? ', and so is an anime snippet' : ''}. Putting you in new places opens in ${opens}, at 1 credit for each started minute. Credits don't expire, so what you get now is there when it does.`
          : `A video shot where you are is half a credit${anime ? ', and so is an anime snippet' : ''}. In new places it's 1 credit for each started minute, so a 30-second snippet is 1 credit and a 3-minute song is 3. You always see the full price first.`}
      </T>
      <T v="caption" c="ash">
        {live
          ? signedIn
            ? 'Checkout is secure with Stripe. Plans renew monthly; cancel any time from your account.'
            : 'Sign in first, so your credits follow you to any device.'
          : buying === 'demo'
            ? 'Demo prices. Purchases here are simulated, nothing is charged.'
            : buying === 'closed'
              ? "Buying credits isn't open yet."
              : tries
                ? "The studio didn't answer, so nothing can be bought right now. Check your connection."
                : 'Getting the prices ready.'}
      </T>
      {buying === 'asking' && tries ? <Button label="Try again" variant="secondary" onPress={() => void refreshAccount()} /> : null}
      {live && signedIn && plan !== 'Free trial' ? (
        <Button label={busy === 'manage' ? 'Opening…' : 'Manage subscription'} variant="secondary" onPress={() => void manage()} disabled={!!busy} />
      ) : null}

      <View style={styles.block}>
        <SectionTitle detail={opens ? 'Pay once, no plan. Touch-ups are free.' : "Pay once, no plan. Touch-ups are free; only new minutes in new places use credits."}>One-off credits</SectionTitle>
        {packs.map((pack) => (
          <View key={pack.credits} style={styles.pack}>
            <View style={styles.packText}>
              <T v="callout">{`${pack.credits} ${pack.credits === 1 ? 'credit' : 'credits'}`}</T>
              <T v="caption" c="smoke">
                {pack.note}
              </T>
            </View>
            <Button label={busy === pack.item ? 'Opening…' : `Buy for ${pack.price}`} variant="secondary" onPress={() => buyPack(pack)} disabled={!!busy || shut} />
          </View>
        ))}
      </View>

      <View style={styles.block}>
        <SectionTitle detail="New credits every month, and unused ones stay yours. Cancel any time before it renews.">Plans</SectionTitle>
        {plans.map((p) => {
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
                goBack(way.back);
              }}
              disabled={active || !!busy || shut}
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
      <Dialog
        visible={!!leaving}
        title="Save it before you go"
        body={`${unsavedLine(loose)}, and paying opens another page. Save the original first, or it could be gone when you're back.`}
        confirmLabel={loose.length === 1 ? 'Save original' : 'Save originals'}
        onConfirm={() => void saveOriginals().then((safe) => safe && setLeaving(undefined))}
        otherLabel="Pay without saving"
        onOther={() => leaving && void checkout(leaving, true)}
        onCancel={() => setLeaving(undefined)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  waiting: { minHeight: 380, borderRadius: radius.l, overflow: 'hidden', justifyContent: 'flex-end', backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairlineStrong },
  waitingText: { padding: space.l, gap: space.m },
  preview: { width: '100%', aspectRatio: 16 / 9, borderRadius: radius.l, overflow: 'hidden', backgroundColor: color.flat },
  previewCaption: { position: 'absolute', left: space.m, bottom: space.m, paddingHorizontal: space.s, paddingVertical: 4, borderRadius: radius.s, backgroundColor: color.scrim },
  free: {
    gap: space.s,
    padding: space.l,
    borderRadius: radius.m,
    backgroundColor: color.curtain,
    borderWidth: 1,
    borderColor: color.hairlineStrong,
  },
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
    paddingVertical: space.m,
    borderBottomWidth: 1,
    borderBottomColor: color.hairline,
  },
  packText: {
    flex: 1,
    gap: 2,
  },
});

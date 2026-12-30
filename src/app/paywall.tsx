import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { Dialog } from '@/components/Dialog';
import { useTalk } from '@/components/director/useTalk';
import { CONTACT_EMAIL } from '@/components/LegalPage';
import { goBack, Header, Screen, SectionTitle } from '@/components/Screen';
import { SaveBanner, saveOriginals } from '@/components/SaveBanner';
import { T } from '@/components/T';
import { showToast } from '@/components/Toast';
import { buys, LOADS, PRICE, usd } from '@/engine/pricing';
import { useApp } from '@/engine/store';
import { ANIME_PICTURE, GAME_SCENE } from '@/lib/animeStyles';
import { haptic } from '@/lib/haptics';
import { amountToPay, keptWayBack, paywallPath, readWayBack } from '@/lib/paying';
import { pay, refreshAccount, useAccount, useAnimeOn, useBiggerOn, useBuying, useFreeVideo, useHooksFree, useOwner, useSwitchOpens } from '@/live/account';
import type { Payment } from '@/live/client';
import { lostByLeaving, unsavedLine, useUnsaved } from '@/media/unsaved';
import { color, radius, space } from '@/theme/tokens';

// Paying: no plan, nothing that renews. When they're in the middle of something it's that thing's exact price,
// one tap, and loading more at once gets extra on top. The studio sells the same (server/src/stripe.mjs).

interface Offer {
  payment: Payment;
  title: string;
  note: string;
  button: string;
}

const LOAD_OFFERS: Offer[] = LOADS.map((l) => ({
  payment: { item: l.item },
  title: `${usd(l.gives)} to spend`,
  note: `${buys(l.gives)}. ${usd(l.gives - l.pay)} extra on us`,
  button: `Pay ${usd(l.pay)}`,
}));

/** With nothing on the go: one of something, or more at once. */
const SINGLES: Offer[] = [
  { payment: { item: 'add', amount: PRICE.hook }, title: 'One hook', note: 'One take of the part that hits, up to 30 seconds', button: `Pay ${usd(PRICE.hook)}` },
  { payment: { item: 'add', amount: PRICE.video }, title: 'One full video', note: 'Shot where you are, any length', button: `Pay ${usd(PRICE.video)}` },
];

const same = (a: Payment, b: Payment) => a.item === b.item && (a.item !== 'add' || (b.item === 'add' && a.amount === b.amount));

export default function PaywallScreen() {
  // What they were in the middle of: it's where they land after, whether they paid or backed out of it.
  const asked = readWayBack(useLocalSearchParams<{ back?: string; doing?: string; due?: string }>());
  const [way] = useState(() => (asked.back ? asked : keptWayBack()));
  const balance = useApp((s) => s.balance);
  const addToBalance = useApp((s) => s.addToBalance);
  const opens = useSwitchOpens();
  const freeVideo = useFreeVideo();
  const hooksFree = useHooksFree();
  const owner = useOwner();
  const anime = useAnimeOn();
  const { possible } = useTalk();
  const bigger = useBiggerOn();

  // Real payments when the studio takes them: sign in, then Stripe Checkout. Only the demo pretends.
  const buying = useBuying();
  const live = buying === 'live';
  // Nobody can pay on this studio yet: it says so first, and there's nothing here to press that wouldn't work.
  const closed = buying === 'closed';
  const shut = closed || buying === 'asking';
  const signedIn = useAccount((a) => a.status === 'in');
  const [busy, setBusy] = useState<Payment | null>(null);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (buying === 'asking') void refreshAccount().finally(() => setTries((n) => n + 1));
  }, [buying]);
  // Checkout leaves this page, and a take the browser couldn't store wouldn't be here when they get back.
  const loose = lostByLeaving(useUnsaved((s) => s.items));
  const [leaving, setLeaving] = useState<Payment>();

  const due = owner ? 0 : (way.due ?? 0);
  const short = due > balance;
  const exact: Payment = { item: 'add', amount: amountToPay(due, balance) };

  const checkout = async (payment: Payment, sure = false) => {
    if (!live) {
      addToBalance(payment.item === 'add' ? payment.amount : LOADS.find((l) => l.item === payment.item)!.gives);
      haptic.success();
      showToast('Added to your balance');
      goBack(way.back);
      return;
    }
    if (!signedIn) {
      router.push(`/signin?next=${encodeURIComponent(paywallPath(way))}` as never);
      return;
    }
    if (loose.length && !sure) return setLeaving(payment);
    setLeaving(undefined);
    setBusy(payment);
    try {
      await pay(payment, way);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Checkout didn’t open. Try again.');
      setBusy(null);
    }
  };
  const working = (payment: Payment) => !!busy && same(busy, payment);

  const drawing = way.doing === 'anime' && !owner;
  const snippet = useApp((s) => s.projects[/^\/project\/([^/?]+)/.exec(way.back ?? '')?.[1] ?? '']?.anime?.style);
  const offers = short ? LOAD_OFFERS : [...SINGLES, ...LOAD_OFFERS];
  const spare = short ? exact.amount - (due - balance) : 0;
  const under = [
    balance > 0 ? `You have ${usd(balance)} already.` : '',
    spare >= 0.5 ? `${usd(spare)} of it stays on your balance.` : '',
    way.doing === 'export' ? 'Touch-ups are free after.' : way.doing === 'anime' ? 'Redos are included.' : '',
  ];

  return (
    <Screen
      header={<Header title="Pay as you go" close fallback={way.back} />}
      footer={
        short && closed ? (
          <Button label={drawing ? 'Back to my storyboard' : 'Back to my video'} variant="secondary" onPress={() => goBack(way.back)} />
        ) : short ? (
          <>
            <Button label={working(exact) ? 'Opening…' : `Pay ${usd(exact.amount)}`} onPress={() => void checkout(exact)} disabled={!!busy || shut} />
            <T v="caption" c="ash" style={styles.center}>
              {under.filter(Boolean).join(' ')}
            </T>
          </>
        ) : undefined
      }>
      <SaveBanner inset />
      {drawing ? (
        <View style={styles.waiting}>
          <Image source={snippet === 'game' ? GAME_SCENE : ANIME_PICTURE.gloss} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition={{ top: '12%', left: '50%' }} />
          <LinearGradient colors={['rgba(7,7,10,0)', 'rgba(7,7,10,0.92)']} locations={[0.1, 0.72]} style={StyleSheet.absoluteFill} />
          <View style={styles.waitingText}>
            <T v="title">Your storyboard is saved</T>
            <T v="body">{closed ? `Paying isn't open yet. When it is, ${usd(PRICE.anime)} makes all of it, every shot moving.` : `${usd(PRICE.anime)} makes all of it, every shot moving, redos included.`}</T>
          </View>
        </View>
      ) : short ? (
        <View style={styles.head}>
          <T v="display">{`This one's ${usd(due)}`}</T>
          <T v="body" c="smoke">
            {closed
              ? "Paying isn't open yet. What you made stays right here until it is."
              : way.doing === 'export'
                ? "It's cut and ready. Pay for it and save it in every shape you picked."
                : way.doing === 'cutaways'
                  ? "That's the whole video, cutaways included. Saving it after costs nothing more."
                  : "That's the whole video. You only pay for it once."}
          </T>
        </View>
      ) : (
        <View style={styles.head}>
          <T v="display">{owner ? 'What it costs' : balance > 0 ? `You have ${usd(balance)}` : 'No subscription'}</T>
          <T v="body" c="smoke">
            {owner ? `Your studio: nothing you make is charged. ${closed ? "Nobody else can pay yet: the live key isn't in." : 'This is what your artists see.'}` : `${balance > 0 ? 'No subscription. ' : ''}${hooksFree ? "Hooks are free while we're in beta. This is what things cost after, and you only pay when you save one." : closed && freeVideo ? 'Your first video is free today. This is what the next ones cost, and you only pay when you save one.' : 'Pay for what you make, when you save it.'}`}
          </T>
        </View>
      )}
      {/* Nobody should pay before they've had the free one. */}
      {(freeVideo || hooksFree) && !owner && !due ? (
        <View style={styles.free}>
          <T v="label">{hooksFree ? 'Hooks are free right now' : 'Your first video is free'}</T>
          <T v="caption" c="smoke">
            {hooksFree ? `As many as you want.${freeVideo ? ' Your first full video is free too.' : ''}` : "Shoot it where you are and you don't need any of this yet."}
          </T>
          <Button label={hooksFree ? 'Shoot my hook' : 'Shoot my free video'} onPress={() => router.replace('/new')} />
        </View>
      ) : null}

      {closed ? null : (
        <View style={styles.block}>
          <SectionTitle detail={short ? 'Load up and the next ones are already covered.' : 'What you load is yours until you use it.'}>{short ? 'Making more than one?' : 'Add to your balance'}</SectionTitle>
          {offers.map((offer) => (
            <View key={offer.title} style={styles.row}>
              <View style={styles.rowText}>
                <T v="callout">{offer.title}</T>
                <T v="caption" c="smoke">
                  {offer.note}
                </T>
              </View>
              <Button label={working(offer.payment) ? 'Opening…' : offer.button} variant="secondary" onPress={() => void checkout(offer.payment)} disabled={!!busy || shut} />
            </View>
          ))}
          <T v="caption" c="ash">
            {live
              ? signedIn
                ? 'Checkout is secure with Stripe. Nothing renews.'
                : 'Sign in first, so what you add follows you to any device.'
              : buying === 'demo'
                ? 'Demo: paying here is pretend, nothing is charged.'
                : tries
                  ? "The studio didn't answer, so nothing can be paid right now. Check your connection."
                  : 'Getting this ready.'}
          </T>
          {buying === 'asking' && tries ? <Button label="Try again" variant="secondary" onPress={() => void refreshAccount()} /> : null}
        </View>
      )}

      <View style={styles.block}>
        <SectionTitle>What things cost</SectionTitle>
        <Price what="Hook" note={`One take of the part that hits, up to 30 seconds${hooksFree ? `. ${usd(PRICE.hook)} after the beta` : ''}`} price={hooksFree ? 'Free' : usd(PRICE.hook)} />
        <Price what="Full video" note="Shot where you are, any length. Comes with up to 6 reels chopped out of it" price={usd(PRICE.video)} />
        {anime ? <Price what="Anime or game snippet" note="Up to 30 seconds, redos included" price={usd(PRICE.anime)} /> : null}
        {opens ? null : <Price what="New places" note="Puts you anywhere, the video included" price={`${usd(PRICE.minute)} a minute`} />}
        {bigger ? <Price what="1440p or 4K" note={`For each half minute. Max detail is ${usd(PRICE.detail)} more`} price={usd(PRICE.size)} /> : null}
        {possible ? <Price what="Your director" note="On camera with you: 20 minutes to start, then more than a minute for every dollar you add" price="Included" /> : null}
        <Price what="Touch-ups" note="New edits, new cuts, shooting a scene again" price="Free" last />
        {closed && !owner && !(hooksFree && freeVideo) ? (
          <T v="caption" c="ash">
            {hooksFree ? 'A second full video can be saved once paying opens. Nobody gets charged before that.' : 'Paying opens soon. Until it does, nobody can be charged for anything here.'}
          </T>
        ) : null}
        <T v="caption" c="smoke" style={styles.ask} onPress={() => void Linking.openURL(`mailto:${CONTACT_EMAIL}`)} accessibilityRole="link">
          Questions? Email us
        </T>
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

function Price({ what, note, price, last }: { what: string; note: string; price: string; last?: boolean }) {
  return (
    <View style={[styles.row, last && styles.rowLast]} accessible accessibilityLabel={`${what}, ${price}. ${note}`}>
      <View style={styles.rowText}>
        <T v="callout">{what}</T>
        <T v="caption" c="smoke">
          {note}
        </T>
      </View>
      <T v="callout">{price}</T>
    </View>
  );
}

const styles = StyleSheet.create({
  ask: { alignSelf: 'flex-start', paddingVertical: space.m },
  center: { textAlign: 'center' },
  head: { gap: space.s },
  waiting: { minHeight: 300, borderRadius: radius.l, overflow: 'hidden', justifyContent: 'flex-end', backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairlineStrong },
  waitingText: { padding: space.l, gap: space.s },
  free: { gap: space.s, padding: space.l, borderRadius: radius.m, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairlineStrong },
  block: { gap: space.m },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m, minHeight: 60, paddingVertical: space.m, borderBottomWidth: 1, borderBottomColor: color.hairline },
  rowLast: { borderBottomWidth: 0 },
  rowText: { flex: 1, gap: 2 },
});

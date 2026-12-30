import { router } from 'expo-router';
import { useState } from 'react';
import { ChevronRight, Flame, FileText, LifeBuoy, Mail, SlidersHorizontal, type LucideIcon } from '@/components/icons';
import { Linking, StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { CheckupCard } from '@/components/CheckupCard';
import { DirectorCard } from '@/components/director/DirectorCard';
import { MemoryCard } from '@/components/director/MemoryCard';
import { TalkingSwitch } from '@/components/director/TalkingSwitch';
import { useTalk } from '@/components/director/useTalk';
import { CONTACT_EMAIL } from '@/components/LegalPage';
import { Press } from '@/components/Press';
import { Screen } from '@/components/Screen';
import { ServerCard } from '@/components/ServerCard';
import { T } from '@/components/T';
import { showToast } from '@/components/Toast';
import { MADE_BY } from '@/lib/founder';
import { PRICE, usd } from '@/engine/pricing';
import { useApp } from '@/engine/store';
import { signOut, useAccount, useFreeVideo, useHooksFree, useOwner } from '@/live/account';
import { useCast, useDirector } from '@/live/cast';
import { OWN_ID } from '@/live/ownDirector';
import { directorTone, setUnfiltered, useServer } from '@/live/session';
import { color, radius, space } from '@/theme/tokens';

export default function AccountScreen() {
  const balance = useApp((s) => s.balance);
  const account = useAccount((a) => a.status);
  const email = useAccount((a) => a.user?.email);
  const hasCode = useServer((s) => !!s.config?.key);
  const [showCode, setShowCode] = useState(false);
  const owner = useOwner();
  const freeVideo = useFreeVideo();
  const hooksFree = useHooksFree();
  const director = useDirector();
  const made = useCast((s) => !!s.own);
  const { possible } = useTalk();

  const [unfiltered, setUnfilteredState] = useState(() => directorTone() === 'unfiltered');
  return (
    <Screen>
      <View style={styles.head}>
        <T v="title" accessibilityRole="header">
          Account
        </T>
      </View>

      {owner ? (
        <View style={styles.balance}>
          <T v="title">This is your studio</T>
          <T v="caption" c="smoke">
            {email ? `${email} is the owner. ` : ''}Every video, export and call is open to you and nothing is ever charged.
          </T>
        </View>
      ) : account === 'out' ? (
        // Nobody's here yet, so there's no balance to show: what they get, and the way in.
        <View style={styles.balance}>
          <T v="title">{hooksFree ? 'Hooks are free right now' : 'Your first video is free'}</T>
          <T v="caption" c="smoke">
            {hooksFree
              ? 'Sign in to save yours. After the beta you pay for what you make, no subscription.'
              : `${possible ? 'Sign in to save it and to talk to your director.' : 'Sign in to save it.'} After that you pay for what you make, no subscription.`}
          </T>
          <Button label="Sign in" onPress={() => router.push('/signin')} />
        </View>
      ) : (
        <View style={styles.balance}>
          <View style={styles.balanceRow}>
            <T v="display">{freeVideo && !balance ? '1' : usd(balance)}</T>
            <T v="callout" c="smoke">
              {freeVideo && !balance ? 'free video, ready when you are' : 'to spend'}
            </T>
          </View>
          <T v="caption" c="smoke">
            {`${hooksFree ? "Hooks are free while we're in beta. After that a" : freeVideo ? 'Your first video is free. After that a' : 'A'} hook is ${usd(PRICE.hook)} and a full video ${usd(PRICE.video)}, paid when you save it. Touch-ups are free, and nothing renews.`}
          </T>
          <Button label={freeVideo && !balance ? 'What things cost' : 'Add to your balance'} variant="secondary" onPress={() => router.push('/paywall')} />
        </View>
      )}

      {owner ? <CheckupCard /> : null}

      {director ? <DirectorCard line={director.line ?? 'Your director on every video.'} /> : null}
      {director && possible ? <TalkingSwitch /> : null}
      {director ? <MemoryCard director={director.name} /> : null}

      {account === 'in' ? (
        <View style={styles.balance}>
          <T v="label">Signed in</T>
          <T v="caption" c="smoke">
            {`${email ?? 'Your account'}. Your videos stay on this device; your balance follows you.`}
          </T>
          <Button label="Sign out" variant="quiet" onPress={() => void signOut().then(() => showToast('Signed out'))} />
        </View>
      ) : null}

      {/* The access code is for the owner and testers: artists sign in instead. */}
      {account === 'none' || account === 'unknown' || hasCode || showCode ? <ServerCard /> : owner ? null : <Button label="Have an access code?" variant="quiet" onPress={() => setShowCode(true)} />}

      <View>
        {owner ? null : <Row icon={FileText} label="What things cost" detail="Pay as you go, no subscription" onPress={() => router.push('/paywall')} />}
        {/* Who they are is mostly how they talk: with nobody to call, there's nothing to change. */}
        {director && (possible || made || owner) ? <Row icon={SlidersHorizontal} label={made ? `Change ${director.id === OWN_ID ? director.name : 'the director you made'}` : 'Make your own director'} detail="Face, voice, attitude, name and what they call you" onPress={() => router.push('/director')} /> : null}
        {possible || owner ? <Row icon={Flame} label="Unfiltered director" detail={unfiltered ? 'On: real set talk, explicit language' : 'Off: clean language'} onPress={() => { setUnfiltered(!unfiltered); setUnfilteredState(!unfiltered); }} /> : null}
        <Row icon={LifeBuoy} label="Help" detail="How every step works" onPress={() => router.push('/tutorials')} />
        <Row icon={Mail} label="Email us" detail="A question, a problem or a payment" onPress={() => void Linking.openURL(`mailto:${CONTACT_EMAIL}`)} />
      </View>

      <T v="caption" c="ash">
        {account === 'in' || account === 'out'
          ? 'Payments are secure with Stripe, and nothing renews.'
          : 'Recording, the cut, effects and export are real. The switch and b-roll are simulated until a studio server is connected. Payments are simulated.'}
      </T>
      <T v="caption" c="ash">
        {`${MADE_BY}.`}
      </T>
      <View style={styles.legal}>
        <T v="caption" c="smoke" onPress={() => router.push('/terms')} accessibilityRole="link">
          Terms
        </T>
        <T v="caption" c="smoke" onPress={() => router.push('/privacy')} accessibilityRole="link">
          Privacy
        </T>
      </View>
    </Screen>
  );
}

function Row({ icon: Icon, label, detail, onPress }: { icon: LucideIcon; label: string; detail: string; onPress: () => void }) {
  return (
    <Press onPress={onPress} scaleTo={0.99} style={styles.row} accessibilityLabel={`${label}, ${detail}`}>
      <Icon size={20} color={color.smoke} strokeWidth={2} />
      <View style={styles.rowText}>
        <T v="callout">{label}</T>
        <T v="caption" c="smoke">
          {detail}
        </T>
      </View>
      <ChevronRight size={20} color={color.ash} />
    </Press>
  );
}

const styles = StyleSheet.create({
  head: {
    paddingTop: space.l,
  },
  legal: {
    flexDirection: 'row',
    gap: space.xl,
  },
  balance: {
    backgroundColor: color.curtain,
    borderRadius: radius.m,
    borderWidth: 1,
    borderColor: color.hairline,
    padding: space.l,
    gap: space.m,
  },
  balanceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: space.s,
  },
  row: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.l,
    borderBottomWidth: 1,
    borderBottomColor: color.hairline,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
});

import { router } from 'expo-router';
import { useState } from 'react';
import { ChevronRight, Flame, FileText, LifeBuoy, SlidersHorizontal, type LucideIcon } from '@/components/icons';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/Button';
import { CheckupCard } from '@/components/CheckupCard';
import { DirectorCard } from '@/components/director/DirectorCard';
import { TalkingSwitch } from '@/components/director/TalkingSwitch';
import { useTalk } from '@/components/director/useTalk';
import { Press } from '@/components/Press';
import { Screen } from '@/components/Screen';
import { ServerCard } from '@/components/ServerCard';
import { T } from '@/components/T';
import { showToast } from '@/components/Toast';
import { formatCredits } from '@/engine/actions';
import { useApp } from '@/engine/store';
import { manageBilling, signOut, useAccount, useFreeVideo, useOwner, useSwitchOpens } from '@/live/account';
import { useCast, useDirector } from '@/live/cast';
import { OWN_ID } from '@/live/ownDirector';
import { directorTone, setUnfiltered, useServer } from '@/live/session';
import { color, radius, space } from '@/theme/tokens';

export default function AccountScreen() {
  const credits = useApp((s) => s.credits);
  const plan = useApp((s) => s.plan);
  const account = useAccount((a) => a.status);
  const email = useAccount((a) => a.user?.email);
  const hasCode = useServer((s) => !!s.config?.key);
  const [showCode, setShowCode] = useState(false);
  const owner = useOwner();
  const freeVideo = useFreeVideo();
  const opens = useSwitchOpens();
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
          <T v="title">Your first video is free</T>
          <T v="caption" c="smoke">
            Sign in to make it and to talk to your director. Your credits follow you to any device.
          </T>
          <Button label="Sign in" onPress={() => router.push('/signin')} />
        </View>
      ) : (
        <View style={styles.balance}>
          <View style={styles.balanceRow}>
            <T v="display">{freeVideo && credits === 0 ? '1' : formatCredits(credits).split(' ')[0]}</T>
            <T v="callout" c="smoke">
              {freeVideo && credits === 0 ? 'free video, ready when you are' : credits > 0 && credits <= 1 ? 'video credit left' : 'video credits left'}
            </T>
          </View>
          <T v="caption" c="smoke">
            {`${freeVideo ? 'Your first video shot where you are is free. After that a' : 'A'} video shot where you are is half a credit. Switched into new places it's 1 credit for each started minute. Touch-ups are free.`}
          </T>
          <Button label="Get credits" variant="secondary" onPress={() => router.push('/paywall')} />
        </View>
      )}

      {owner ? <CheckupCard /> : null}

      {director ? <DirectorCard kicker={`${director.name}${director.style ? `, ${director.style.toLowerCase()}` : ''}`} line={director.line ?? 'Your director on every video.'} /> : null}
      {director && possible ? <TalkingSwitch /> : null}

      {account === 'in' ? (
        <View style={styles.balance}>
          <T v="label">Signed in</T>
          <T v="caption" c="smoke">
            {`${email ?? 'Your account'}${plan !== 'Free trial' ? ` · ${plan} plan` : ''}. Your videos stay on this device; your credits follow you.`}
          </T>
          {plan !== 'Free trial' ? (
            <Button
              label="Manage subscription"
              variant="secondary"
              onPress={() => void manageBilling().catch((err) => showToast(err instanceof Error ? err.message : 'That didn’t open. Try again.'))}
            />
          ) : null}
          <Button label="Sign out" variant="quiet" onPress={() => void signOut().then(() => showToast('Signed out'))} />
        </View>
      ) : null}

      {/* The access code is for the owner and testers: artists sign in instead. */}
      {account === 'none' || account === 'unknown' || hasCode || showCode ? <ServerCard /> : owner ? null : <Button label="Have an access code?" variant="quiet" onPress={() => setShowCode(true)} />}

      <View>
        {owner ? null : <Row icon={FileText} label="Plan" detail={plan} onPress={() => router.push('/paywall')} />}
        {director ? <Row icon={SlidersHorizontal} label={made ? `Change ${director.id === OWN_ID ? director.name : 'the director you made'}` : 'Make your own director'} detail="Face, voice, attitude, name and what they call you" onPress={() => router.push('/director')} /> : null}
        <Row icon={Flame} label="Unfiltered director" detail={unfiltered ? 'On: real set talk, explicit language' : 'Off: clean language'} onPress={() => { setUnfiltered(!unfiltered); setUnfilteredState(!unfiltered); }} />
        <Row icon={LifeBuoy} label="Help" detail="How every step works" onPress={() => router.push('/tutorials')} />
      </View>

      <T v="caption" c="ash">
        {account === 'in' || account === 'out'
          ? `Payments are secure with Stripe. Cancel a plan any time from Manage subscription.${opens ? ` Putting you somewhere new opens in ${opens}.` : ''}`
          : 'Recording, the cut, effects and export are real. The switch and b-roll are simulated until a studio server is connected. Payments are simulated.'}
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

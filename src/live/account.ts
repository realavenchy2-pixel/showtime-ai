import { useEffect, useState } from 'react';
import { Linking, Platform } from 'react-native';
import { create } from 'zustand';

import { useApp } from '@/engine/store';
import { isAsShot, switchedSeconds, videoCredits } from '@/engine/pricing';
import type { Project } from '@/engine/types';

import {
  accountOptions,
  checkoutUrl,
  emailSignIn,
  getMe,
  googleSignIn,
  quoteVideo,
  portalUrl,
  sameOriginServer,
  savedSession,
  saveSession,
  signOutServer,
  StudioError,
  verifySignIn,
  type AccountOptions,
  type AccountUser,
  type BuyItem,
  type Quote,
} from './client';
import { connectServer, forProject, paidOnServer, useServer } from './session';

// The signed-in artist: their email, plan and credits, which live on the studio server. Signing in
// is what turns the live studio on for an artist; signed out, the app runs as the demo.

interface AccountState {
  /** `unknown` until the server has answered once. */
  status: 'unknown' | 'none' | 'out' | 'in';
  options?: AccountOptions;
  user?: AccountUser;
}

export const useAccount = create<AccountState>(() => ({ status: 'unknown' }));

function server(): string | undefined {
  return sameOriginServer();
}

/** The artist's balance and plan, mirrored into the app so every screen shows the real numbers. */
function mirror(user: AccountUser): void {
  useApp.setState({ credits: user.credits, plan: user.plan ?? 'Free trial' });
}

/** Asks the server how sign-in works here and who's signed in. Call on start and after a payment. */
export async function refreshAccount(): Promise<AccountUser | undefined> {
  const url = server();
  if (!url) {
    useAccount.setState({ status: 'none' });
    return undefined;
  }
  try {
    const options = useAccount.getState().options ?? (await accountOptions(url));
    // Kept before anything else can fail: a session that ran out has to land on signed out, not on the demo.
    useAccount.setState({ options });
    if (!options.accounts) {
      useAccount.setState({ status: 'none', options });
      return undefined;
    }
    const session = savedSession();
    if (!session) {
      useAccount.setState({ status: 'out', options, user: undefined });
      return undefined;
    }
    const { user } = await getMe({ url, session });
    useAccount.setState({ status: 'in', options, user });
    mirror(user);
    return user;
  } catch (err) {
    // A session the server no longer knows: signed out. Anything else (offline): leave things as they are.
    if (err instanceof StudioError && err.code === 'SIGN_IN') {
      saveSession(undefined);
      useAccount.setState((s) => ({ status: s.options?.accounts ? 'out' : 'none', user: undefined }));
    } else if (useAccount.getState().status === 'unknown') useAccount.setState({ status: 'none' });
    return undefined;
  }
}

async function signedIn(result: { session: string; user: AccountUser }): Promise<AccountUser> {
  saveSession(result.session);
  useAccount.setState({ status: 'in', user: result.user });
  useApp.setState({ seenWelcome: true, preview: false });
  mirror(result.user);
  // The live studio, with this artist's credits.
  await connectServer();
  return result.user;
}

function need(): string {
  const url = server();
  if (!url) throw new StudioError('Sign-in needs the web app at showtimeai.app.', 0, 'NO_SERVER');
  return url;
}

export function sendSignInLink(email: string): Promise<{ ok: true }> {
  return emailSignIn(need(), email.trim());
}

export async function finishEmailSignIn(token: string): Promise<AccountUser> {
  return signedIn(await verifySignIn(need(), token));
}

export async function finishGoogleSignIn(credential: string): Promise<AccountUser> {
  return signedIn(await googleSignIn(need(), credential));
}

export async function signOut(): Promise<void> {
  const session = savedSession();
  const url = server();
  if (session && url) await signOutServer({ url, session }).catch(() => undefined);
  saveSession(undefined);
  useAccount.setState((s) => ({ status: s.options?.accounts ? 'out' : 'none', user: undefined }));
  useApp.setState({ credits: 0, plan: 'Free trial' });
  await connectServer();
}

function open(url: string): void {
  // The web app goes to Stripe Checkout in the same tab and Stripe brings the artist back.
  if (Platform.OS === 'web' && typeof window !== 'undefined') window.location.assign(url);
  else void Linking.openURL(url);
}

const BEFORE = 'showtime:before-pay';

/** Opens Stripe Checkout for a plan or a credit pack. */
export async function buy(item: BuyItem): Promise<void> {
  const session = savedSession();
  if (!session) throw new StudioError('Sign in first.', 401, 'SIGN_IN');
  const { url } = await checkoutUrl({ url: need(), session }, item);
  try {
    // Checkout leaves the app: the page they come back to needs to know what "more" is.
    sessionStorage.setItem(BEFORE, String(useAccount.getState().user?.credits ?? 0));
  } catch {
    // Without it the page they come back to goes by the first balance it reads.
  }
  open(url);
}

/** The balance when they went to pay, on this tab. */
export function balanceBeforePaying(): number | undefined {
  try {
    const raw = sessionStorage.getItem(BEFORE);
    return raw === null ? undefined : Number(raw);
  } catch {
    return undefined;
  }
}

/** Opens the artist's Stripe billing page for their plan: cancel, change the card, see receipts. */
export async function manageBilling(): Promise<void> {
  const session = savedSession();
  if (!session) throw new StudioError('Sign in first.', 401, 'SIGN_IN');
  const { url } = await portalUrl({ url: need(), session });
  open(url);
}

/** Payments are real here: the server takes them, so the paywall opens Stripe Checkout instead of the demo purchase. */
export function paymentsLive(): boolean {
  const s = useAccount.getState();
  // The preview link keeps the demo's simulated purchases.
  return !useApp.getState().preview && s.status !== 'none' && s.status !== 'unknown' && !!s.options?.payments;
}

/**
 * Before a live video's plan is locked: does the artist have the credits it will take? The owner's
 * access code and the demo never ask.
 */
export function shortOfCredits(p: Project | undefined): boolean {
  const s = useServer.getState();
  const a = useAccount.getState();
  if (!p || p.pipeline !== 'live' || s.config?.key || a.status !== 'in' || !a.user || a.user.owner) return false;
  // The same price the server charges (pricing.ts): half shot where you are, or a credit a started
  // minute of switched footage. The first video shot where you are is free.
  const real = isAsShot(p);
  if (real && a.user.freeVideo) return false;
  return a.user.credits < videoCredits(p);
}

/**
 * The studio's price for a signed-in artist's live video as it stands: what it has cost so far and
 * what's still due. Undefined for the demo and the owner's code, and until the server answers.
 */
export function useVideoQuote(p: Project | undefined): Quote | undefined {
  const [quote, setQuote] = useState<Quote>();
  const status = useServer((s) => s.status);
  const credits = useApp((s) => s.credits);
  const live = status === 'on' && paidOnServer(p);
  const real = p ? isAsShot(p) : false;
  const seconds = p ? Math.round(switchedSeconds(p)) : 0;
  const id = p?.id;
  useEffect(() => {
    const cfg = live && p ? forProject(useServer.getState().config, p) : undefined;
    if (!cfg) return;
    let on = true;
    quoteVideo(cfg, { real, seconds })
      .then((q) => on && setQuote(q))
      .catch(() => on && setQuote(undefined));
    return () => {
      on = false;
    };
    // The quote follows the video's shape and the balance, not every change to the project.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, id, real, seconds, credits]);
  return live ? quote : undefined;
}

/**
 * The artist's first video (shot where they are, no switch) is free and still there to make. Someone
 * who hasn't signed in yet gets it with their account, so they see it too.
 */
export function useFreeVideo(): boolean {
  const preview = useApp((s) => s.preview);
  return useAccount((s) => (s.status === 'in' && !!s.user?.freeVideo) || (s.status === 'out' && !preview));
}

/** Making a real video here takes an account, and this visitor doesn't have one yet. The preview link and the demo never ask. */
export function useNeedsAccount(): boolean {
  const preview = useApp((s) => s.preview);
  const open = useServer((s) => s.status === 'on');
  return useAccount((s) => s.status === 'out') && !preview && !open;
}

/** This is the owner: signed in with their own email or the access code. Everything's open, nothing's charged. */
export function useOwner(): boolean {
  const code = useServer((s) => s.status === 'on' && !!s.caps?.admin);
  return useAccount((s) => s.status === 'in' && !!s.user?.owner) || code;
}

/** When scenes can be switched into new places, if they can't yet. Undefined when they can, and in the demo. */
export function useSwitchOpens(): string | undefined {
  const preview = useApp((s) => s.preview);
  const caps = useServer((s) => (s.status === 'on' ? s.caps : undefined));
  const asked = useAccount((s) => s.options?.switch);
  if (preview) return undefined;
  if (caps) return caps.switch && !caps.switch.error ? undefined : (caps.switchSoon ?? 'a few weeks');
  return asked && !asked.on ? (asked.when ?? 'a few weeks') : undefined;
}

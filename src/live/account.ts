import { useEffect, useState } from 'react';
import { Linking, Platform } from 'react-native';
import { create } from 'zustand';

import { exportCost } from '@/engine/actions';
import { animeStarted } from '@/engine/anime';
import { useApp } from '@/engine/store';
import { finishedSeconds, HOOKS_FREE_TILL_PAYING, kindOf, sizePrice, switchedSeconds, videoPrice, type ExportPrice, type SizePrice } from '@/engine/pricing';
import type { Project, UpscaleLook } from '@/engine/types';

import { keepWayBack, type WayBack } from '@/lib/paying';

import {
  accountOptions,
  checkoutUrl,
  emailSignIn,
  getMe,
  googleSignIn,
  paymentStatus,
  quoteVideo,
  sameOriginServer,
  savedSession,
  saveSession,
  signOutServer,
  StudioError,
  verifySignIn,
  type AccountOptions,
  type AccountUser,
  type Payment,
  type Quote,
} from './client';
import { connectServer, forProject, paidOnServer, useServer } from './session';

// The signed-in artist: their email and their balance, which live on the studio server. Signing in
// is what turns the live studio on for an artist; signed out, the app runs as the demo.

interface AccountState {
  /** `unknown` until the server has answered once. */
  status: 'unknown' | 'none' | 'out' | 'in';
  /** There's no studio behind this copy of the app, so buying is pretend. Not the same as a studio that didn't answer. */
  demo?: boolean;
  options?: AccountOptions;
  user?: AccountUser;
}

export const useAccount = create<AccountState>(() => ({ status: 'unknown' }));

function server(): string | undefined {
  return sameOriginServer();
}

/** The artist's balance, mirrored into the app so every screen shows the real number. */
function mirror(user: AccountUser): void {
  useApp.setState({ balance: user.balance });
}

/** Asks the server how sign-in works here and who's signed in. Call on start and after a payment. */
export async function refreshAccount(): Promise<AccountUser | undefined> {
  const url = server();
  if (!url) {
    useAccount.setState({ status: 'none', demo: true });
    return undefined;
  }
  try {
    const options = useAccount.getState().options ?? (await accountOptions(url));
    // Kept before anything else can fail: a session that ran out has to land on signed out, not on the demo.
    useAccount.setState({ options });
    if (!options.accounts) {
      useAccount.setState({ status: 'none', demo: true, options });
      return undefined;
    }
    const session = savedSession();
    if (!session) {
      useAccount.setState({ status: 'out', options, user: undefined });
      if (!useApp.getState().preview) useApp.setState({ balance: 0 });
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
      if (!useApp.getState().preview) useApp.setState({ balance: 0 });
    } else if (useAccount.getState().status === 'unknown') useAccount.setState({ status: 'none' });
    return undefined;
  }
}

async function signedIn(result: { session: string; user: AccountUser }): Promise<AccountUser> {
  saveSession(result.session);
  useAccount.setState({ status: 'in', user: result.user });
  useApp.setState({ seenWelcome: true, preview: false });
  mirror(result.user);
  // The live studio, on this artist's account.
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

/** Where Google brings a phone back to, in the same tab: the studio, which sends it on to the sign-in page. */
export const googleReturn = (): string | undefined => {
  const url = server();
  return url && `${url}/v1/auth/google/return`;
};

export async function finishGoogleSignIn(credential: string): Promise<AccountUser> {
  return signedIn(await googleSignIn(need(), credential));
}

export async function signOut(): Promise<void> {
  const session = savedSession();
  const url = server();
  if (session && url) await signOutServer({ url, session }).catch(() => undefined);
  saveSession(undefined);
  useAccount.setState((s) => ({ status: s.options?.accounts ? 'out' : 'none', user: undefined }));
  useApp.setState({ balance: 0 });
  await connectServer();
}

function open(url: string): void {
  // The web app goes to Stripe Checkout in the same tab and Stripe brings the artist back.
  if (Platform.OS === 'web' && typeof window !== 'undefined') window.location.assign(url);
  else void Linking.openURL(url);
}

/** Opens Stripe Checkout for one payment. `way`: where they were, to land back on it after. */
export async function pay(payment: Payment, way: WayBack = {}): Promise<void> {
  const session = savedSession();
  if (!session) throw new StudioError('Sign in first.', 401, 'SIGN_IN');
  const { url } = await checkoutUrl({ url: need(), session }, payment);
  keepWayBack(way);
  open(url);
}

/** Asks the studio about a payment they just came back from. `ready`: it's on their balance, and on every screen. */
export async function checkPayment(id: string): Promise<{ paid: boolean; ready: boolean }> {
  const session = savedSession();
  if (!session) throw new StudioError('Sign in to see your payment.', 401, 'SIGN_IN');
  const { paid, ready, user } = await paymentStatus({ url: need(), session }, id);
  useAccount.setState((s) => ({ status: 'in', options: s.options, user }));
  mirror(user);
  return { paid, ready };
}

/**
 * How buying works here. `live`: Stripe Checkout. `demo`: pretend, only in the preview link or a copy of
 * the app with no studio. `closed`: the studio doesn't take payments yet. `asking`: it hasn't answered, so
 * nothing can be bought, for real or pretend.
 */
export function useBuying(): 'live' | 'demo' | 'closed' | 'asking' {
  const preview = useApp((s) => s.preview);
  return useAccount((a) => (preview || a.demo ? 'demo' : a.options?.payments ? 'live' : a.options ? 'closed' : 'asking'));
}

/**
 * What a signed-in artist would owe for this video if its paid work started now, when that's more than they
 * have. 0 when they can go ahead: it's covered, it's the free one, or nobody's charged. A video shot where
 * they are is paid for when it's saved, so it's never held up by this.
 */
export function owed(p: Project | undefined): number {
  const s = useServer.getState();
  const a = useAccount.getState();
  if (!p || p.pipeline !== 'live' || s.config?.key || a.status !== 'in' || !a.user || a.user.owner) return 0;
  // Paid for once, with its first drawing.
  const kind = kindOf(p);
  if (kind === 'anime' ? animeStarted(p.anime!) : kind !== 'switched') return 0;
  const price = videoPrice(p);
  return a.user.balance < price ? price : 0;
}

/** An export's price, once it's known. `checking` while the studio works it out; `failed` when it couldn't say. */
export interface PriceNow {
  price?: ExportPrice;
  /** What a bigger size, and max detail on top, add to this export, whichever is picked. */
  sizes: SizePrice;
  state: 'ready' | 'checking' | 'failed';
  /** Asks again. */
  again: () => void;
}

/**
 * What exporting this video costs right now. For a signed-in artist it's the studio's own number, from
 * the ledger it charges by, and there's no number at all until it answers: a guess that turns out wrong
 * is worse than a second's wait. The demo counts on this device, and the owner never pays.
 */
export function useExportPrice(p: Project, upscale?: { factor: number; look: UpscaleLook }): PriceNow {
  const owner = useOwner();
  const balance = useApp((s) => s.balance);
  const status = useServer((s) => s.status);
  const live = !owner && status === 'on' && paidOnServer(p);
  const kind = kindOf(p);
  const seconds = Math.round(switchedSeconds(p));
  const [tries, setTries] = useState(0);
  const [answer, setAnswer] = useState<{ key: string; quote?: Quote }>();
  const { factor, look } = upscale ?? {};
  const finished = finishedSeconds(p);
  // The price follows the video's shapes and length, the size picked and the balance, not every change to the project.
  const key = `${p.id}:${kind}:${seconds}:${finished}:${factor ?? ''}:${look ?? ''}:${balance}:${(p.versions ?? []).length}:${tries}`;
  useEffect(() => {
    const cfg = live ? forProject(useServer.getState().config, p) : undefined;
    if (!cfg) return;
    let on = true;
    quoteVideo(cfg, { kind, seconds, factor, look, finished })
      .then((quote) => on && setAnswer({ key, quote }))
      .catch(() => on && setAnswer({ key }));
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, key]);
  const again = () => setTries((n) => n + 1);
  const sizes = owner ? { size: 0, detail: 0 } : sizePrice(p);
  if (owner) return { state: 'ready', price: { video: 0, extras: 0, free: false, paid: true }, sizes, again };
  if (!live) {
    const extras = exportCost({ ...p, paid: videoPrice(p) });
    const video = exportCost(p) - extras;
    return { state: 'ready', price: { video, extras, free: false, paid: !!p.paid }, sizes, again };
  }
  if (answer?.key !== key) return { state: 'checking', sizes, again };
  const q = answer.quote;
  if (!q) return { state: 'failed', sizes, again };
  return { state: 'ready', price: { video: q.due, extras: q.extras, free: q.free, paid: q.paid > 0 }, sizes: { size: q.size, detail: q.detail }, again };
}

/**
 * The artist's first video (shot where they are, no switch) is free and still there to make. Someone
 * who hasn't signed in yet gets it with their account, so they see it too.
 */
export function useFreeVideo(): boolean {
  const preview = useApp((s) => s.preview);
  return useAccount((s) => (s.status === 'in' && !!s.user?.freeVideo) || (s.status === 'out' && !preview));
}

/** Hooks cost nothing right now, however many: nobody can pay yet, so nobody's asked to. Until the studio's said, it's what it was made with. */
export function useHooksFree(): boolean {
  const preview = useApp((s) => s.preview);
  return useAccount((s) => !s.demo && s.status !== 'none' && (s.options ? !!s.options.hooksFree : HOOKS_FREE_TILL_PAYING)) && !preview;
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

/** Anime snippets can be made here. Someone who hasn't signed in yet sees them too. */
export function useAnimeOn(): boolean {
  const preview = useApp((s) => s.preview);
  const caps = useServer((s) => s.status === 'on' && !!s.caps?.anime);
  const asked = useAccount((s) => s.status === 'out' && !!s.options?.anime);
  return caps || (asked && !preview);
}

/** 1440p and 4K can be made right now. Not known yet counts as yes: it only goes away when the studio says so. */
export function useBiggerOn(): boolean {
  const caps = useServer((s) => (s.status === 'on' ? s.caps : undefined));
  const asked = useAccount((s) => s.options?.bigger);
  return caps ? !!caps.upscale?.length : asked !== false;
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

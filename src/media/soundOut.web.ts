import type { AudioCodec } from 'mediabunny';

// What a video's sound is written with. Every phone and every app plays AAC, and every browser writes its own kind: an
// iPhone has none before iOS 26, and one that did have it put the song a twelfth of a second behind the picture. Ours is
// the same everywhere and lands where it should, so it goes first. A browser's own is for when ours won't come.

/** How a song's written. */
export const SOUND = { numberOfChannels: 2, sampleRate: 48_000, bitrate: 256_000 } as const;

/** Longer than this and it isn't coming. */
const WAIT_MS = 12_000;

const runsOurs = () => typeof WebAssembly !== 'undefined' && typeof Worker !== 'undefined' && typeof document !== 'undefined';

let ours: Promise<void> | undefined;
/**
 * Sends for ours, once. It's a file of its own (`scripts/postbuild-web.mjs` puts it there): imported, it had the bundler
 * load the whole video library with the first page.
 */
const bringOurs = (): Promise<void> =>
  (ours ??= (async () => {
    // It looks for the library it adds itself to by this name.
    const here = globalThis as { Mediabunny?: unknown; MediabunnyAacEncoder?: { registerAacEncoder: () => void } };
    here.Mediabunny = await import('mediabunny');
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script');
      const late = setTimeout(() => reject(new Error('The sound writer never came.')), WAIT_MS);
      script.src = '/aac.js';
      script.onload = () => (clearTimeout(late), resolve());
      script.onerror = () => (clearTimeout(late), reject(new Error('The sound writer never came.')));
      document.head.appendChild(script);
    });
    if (!here.MediabunnyAacEncoder) throw new Error('Something else came back.');
    here.MediabunnyAacEncoder.registerAacEncoder();
  })().catch((err: unknown) => {
    // Not this time. The next video asks again.
    ours = undefined;
    throw err;
  }));

async function theirs(): Promise<AudioCodec | undefined> {
  const { getFirstEncodableAudioCodec } = await import('mediabunny');
  return (await getFirstEncodableAudioCodec(['aac'], SOUND).catch(() => null)) ?? undefined;
}

/** Whether a video's sound can be written here. Sends for nothing. */
export const canWriteSound = async (): Promise<boolean> => runsOurs() || !!(await theirs());

/** What the sound's written as, once there's something here to write it. Undefined when there isn't. */
export async function soundOut(): Promise<AudioCodec | undefined> {
  if (runsOurs()) {
    try {
      await bringOurs();
      return 'aac';
    } catch (err) {
      console.warn("sound: using the browser's own", err);
    }
  }
  return theirs();
}

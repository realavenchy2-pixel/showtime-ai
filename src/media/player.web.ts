import { litStretches, type Composition } from './composition';
import { Compositor } from './compositor.web';
import { followCuts, type Cuts } from './cutouts';
import { mediaUrl } from './library';

// Plays a composition: the song is the clock, the compositor draws whatever belongs to that moment.

export interface PlayerState {
  time: number;
  duration: number;
  playing: boolean;
  /** False while the song or the footage on screen is still loading. */
  ready: boolean;
}

/** Longest side of the preview canvas. Phones don't need more, and it keeps every effect at full frame rate. */
const PREVIEW_MAX = 960;

export async function sourceUrls(comp: Composition): Promise<Map<string, string>> {
  const urls = new Map<string, string>();
  await Promise.all(
    comp.sources.map(async (src) => {
      const url = src.mediaId ? await mediaUrl(src.mediaId) : src.url;
      if (url) urls.set(src.id, url);
    }),
  );
  return urls;
}

export function frameSize(aspect: number, longest: number): { width: number; height: number } {
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  return aspect >= 1 ? { width: even(longest), height: even(longest / aspect) } : { width: even(longest * aspect), height: even(longest) };
}

export class Player {
  readonly audio: HTMLAudioElement;
  /** Somebody else's audio player: it's handed back the way it was. */
  private borrowed: boolean;
  private comp?: Composition;
  private compositor: Compositor;
  private raf = 0;
  private listeners = new Set<(s: PlayerState) => void>();
  private lastNotify = 0;
  private state: PlayerState = { time: 0, duration: 0, playing: false, ready: false };
  private disposed = false;
  /** Paused, but the picture still needs redrawing (a seek is landing, a file is decoding). */
  private dirtyUntil = 0;
  /** Who's in front, for the light behind them, and which parts that's for. */
  private cuts?: Cuts;
  private lit = '[]';
  /** Where to stop, for previewing one stretch of the song. */
  private stopAt?: number;

  /** `audio`: a player that's already allowed to make sound, for playing with no tap right before it. */
  constructor(canvas: HTMLCanvasElement, audio?: HTMLAudioElement) {
    this.compositor = new Compositor(canvas);
    // A jump while it's paused lands a moment later, and that's the frame to draw.
    this.compositor.onFrame = () => this.audio.paused && this.touch(60);
    this.borrowed = !!audio;
    this.audio = audio ?? new Audio();
    this.audio.preload = 'auto';
    this.pause = this.pause.bind(this);
    this.audio.addEventListener('ended', this.pause);
    this.audio.addEventListener('loadedmetadata', this.loaded);
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
  }

  private loaded = () => this.emit(true);

  async load(comp: Composition, songUrl: string | undefined): Promise<void> {
    const urls = await sourceUrls(comp);
    if (this.disposed) return;
    this.comp = comp;
    const size = frameSize(comp.aspect, PREVIEW_MAX);
    this.compositor.resize(size.width, size.height);
    this.compositor.setComposition(comp, urls);
    this.light(comp);
    if (songUrl && this.audio.src !== songUrl) this.audio.src = songUrl;
    this.state = { ...this.state, duration: comp.durationSec };
    // A snippet opens at its first frame.
    const now = this.audio.currentTime || 0;
    if (now < comp.startSec || now > comp.durationSec) {
      try {
        this.audio.currentTime = comp.startSec;
      } catch {
        // Not seekable until the song loads; play() and seek() start from the snippet anyway.
      }
      this.state = { ...this.state, time: comp.startSec };
    }
    this.touch();
    this.emit(true);
  }

  /** Has the light's cutouts made for what it's playing, when they aren't already. */
  private light(comp: Composition): void {
    const lit = litStretches(comp);
    const key = JSON.stringify(lit);
    if (key === this.lit) return;
    this.lit = key;
    const before = this.cuts;
    this.cuts = followCuts(lit);
    this.compositor.setCuts(this.cuts);
    before?.stop();
    // Paused on a frame that wasn't cut out yet: it's drawn again when it is.
    void this.cuts?.all(() => this.compositor.unlit && this.touch(120));
  }

  subscribe(fn: (s: PlayerState) => void): () => void {
    this.listeners.add(fn);
    fn(this.state);
    return () => this.listeners.delete(fn);
  }

  private emit(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastNotify < 100) return;
    this.lastNotify = now;
    for (const fn of this.listeners) fn(this.state);
  }

  private touch(ms = 1500): void {
    this.dirtyUntil = performance.now() + ms;
  }

  private loop(): void {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const comp = this.comp;
    if (!comp) return;
    const playing = !this.audio.paused;
    const time = Math.max(comp.startSec, Math.min(comp.durationSec, this.audio.currentTime || 0));
    if (playing && ((this.stopAt !== undefined && time >= this.stopAt) || time >= comp.durationSec - 0.02)) {
      this.stopAt = undefined;
      this.pause();
    }
    // Past the last frame there's nothing to draw, so it stops on the last one instead of going black.
    const shown = Math.max(comp.startSec, Math.min(time, comp.durationSec - 0.06));
    if (playing || performance.now() < this.dirtyUntil) this.compositor.render(shown, playing);
    const ready = this.audio.readyState >= 2 && this.compositor.ready(shown);
    if (playing !== this.state.playing || ready !== this.state.ready || Math.abs(time - this.state.time) > 0.05) {
      const force = playing !== this.state.playing || ready !== this.state.ready;
      this.state = { ...this.state, time, playing, ready };
      this.emit(force);
    }
  }

  play(until?: number): void {
    this.stopAt = until;
    const comp = this.comp;
    if (comp && (this.audio.currentTime >= comp.durationSec - 0.05 || this.audio.currentTime < comp.startSec - 0.05)) this.audio.currentTime = comp.startSec;
    void this.audio.play().catch(() => {});
  }

  pause(): void {
    this.audio.pause();
    this.touch();
  }

  toggle(): void {
    if (this.audio.paused) this.play();
    else this.pause();
  }

  seek(time: number): void {
    const t = Math.max(this.comp?.startSec ?? 0, Math.min(this.comp?.durationSec ?? 0, time));
    this.audio.currentTime = t;
    this.state = { ...this.state, time: t };
    this.touch();
    this.emit(true);
  }

  dispose(): void {
    this.disposed = true;
    this.cuts?.stop();
    cancelAnimationFrame(this.raf);
    this.audio.pause();
    this.audio.removeEventListener('ended', this.pause);
    this.audio.removeEventListener('loadedmetadata', this.loaded);
    if (!this.borrowed) {
      this.audio.removeAttribute('src');
      this.audio.load();
    }
    this.compositor.dispose();
    this.listeners.clear();
  }
}

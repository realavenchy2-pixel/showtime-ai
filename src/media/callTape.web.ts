import type { CallClip } from '@/live/callState';

import { audioContext } from './audio.web';
import { soundOut } from './soundOut.web';

// Keeps the last stretch of a call with the director, so the artist can save the moment after it
// happened: the two of them stacked in one vertical video, with the words on screen. It's kept in
// memory on this device, rolls over as the call goes on, and is gone when the call is, unless the
// artist saves it. Nothing here is uploaded.

/** Everything is drawn on a page this big, whatever size it's written at. */
export const TAPE_W = 720;
export const TAPE_H = 1280;
/** How far back a moment can go. */
export const TAPE_SEC = 60;
const KEY_EVERY_SEC = 2;
/** Where the artist's half starts. */
const SEAM = 720;

/**
 * Full size first. A phone that can't write it and hold a video call at once starts over at the lighter
 * one, and if that's too much as well it stops: the call matters more than the clip of it.
 */
const SIZES = [
  { scale: 1, fps: 24, bitrate: 4_000_000 },
  { scale: 0.75, fps: 20, bitrate: 2_400_000 },
] as const;
/** How it's keeping up is looked at this often, and twice in a row before anything changes. */
const WATCH_MS = 3000;
/** Fewer than this share of the pictures made it: it's not keeping up. */
const KEEPING_UP = 0.55;

/** Collects the sound off the page's own thread, so a busy page doesn't leave holes in it. */
const LISTENER = `registerProcessor('showtime-tape', class extends AudioWorkletProcessor {
  constructor() { super(); this.data = new Float32Array(4096); this.n = 0; }
  process(inputs) {
    const heard = inputs[0][0];
    for (let i = 0; i < 128; i++) {
      this.data[this.n++] = heard ? heard[i] : 0;
      if (this.n < this.data.length) continue;
      this.port.postMessage(this.data, [this.data.buffer]);
      this.data = new Float32Array(4096);
      this.n = 0;
    }
    return true;
  }
});`;

/** H.264 first: it opens everywhere. The others are for browsers that can't write it. */
const CODECS = [
  { codec: 'avc1.64001F', kind: 'avc' },
  { codec: 'avc1.4D401F', kind: 'avc' },
  { codec: 'avc1.42E01F', kind: 'avc' },
  { codec: 'vp09.00.31.08', kind: 'vp9' },
  { codec: 'vp8', kind: 'vp8' },
] as const;

export interface TapeSource {
  director: HTMLVideoElement;
  /** The artist's camera, while it's on. */
  me: () => HTMLVideoElement | undefined;
  /** The front camera shows the artist the way a mirror does. */
  mirrored: () => boolean;
  /** Everything that's heard: the director and the artist's mic. */
  sound: MediaStream[];
  /** The director's picture has to be seen whole, with nothing over it. */
  whole?: boolean;
  name: string;
  caption: () => { from: 'user' | 'director'; text: string } | undefined;
  /** It had to stop: nothing more can be clipped from this call. */
  onStop?: () => void;
}

interface Picture {
  data: Uint8Array;
  key: boolean;
  /** Milliseconds on the page's clock. */
  at: number;
}

interface Sound {
  data: Float32Array;
  /** Seconds on the page's clock. */
  at: number;
}

export function tapeSupported(): boolean {
  return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined' && typeof document !== 'undefined';
}

/** Fills a box with a video, cropped to its middle. `from`: how much of what's cut off is cut from the top. */
function cover(g: CanvasRenderingContext2D, el: HTMLVideoElement, x: number, y: number, w: number, h: number, from: number, mirror = false): void {
  const vw = el.videoWidth;
  const vh = el.videoHeight;
  if (!vw || !vh) return;
  const scale = Math.max(w / vw, h / vh);
  const sw = w / scale;
  const sh = h / scale;
  const sx = (vw - sw) / 2;
  const sy = (vh - sh) * from;
  g.save();
  if (mirror) {
    g.translate(x + w, y);
    g.scale(-1, 1);
    g.drawImage(el, sx, sy, sw, sh, 0, 0, w, h);
  } else g.drawImage(el, sx, sy, sw, sh, x, y, w, h);
  g.restore();
}

function lines(g: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && g.measureText(next).width > width) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

export class CallTape {
  private readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private encoder?: VideoEncoder;
  private codec = '';
  private kind: 'avc' | 'vp9' | 'vp8' = 'avc';
  private size: (typeof SIZES)[number] = SIZES[0];
  private watching = { from: 0, frames: 0, behind: 0 };
  private config?: VideoDecoderConfig;
  private pictures: Picture[] = [];
  private sounds: Sound[] = [];
  private frames = 0;
  private lastKey = 0;
  private lastFrame = 0;
  private raf = 0;
  private stopped = false;
  private nodes: AudioNode[] = [];
  private rate = 48000;

  constructor(private readonly src: TapeSource) {
    this.g = this.canvas.getContext('2d', { alpha: false })!;
    this.fit();
  }

  /** The page it's drawn on, at the size it's written at. */
  private fit(): void {
    this.canvas.width = TAPE_W * this.size.scale;
    this.canvas.height = TAPE_H * this.size.scale;
    this.g.setTransform(this.size.scale, 0, 0, this.size.scale, 0, 0);
  }

  /** Starts rolling. False when this browser can't write any video it could save. */
  async start(): Promise<boolean> {
    if (!tapeSupported()) return false;
    let pick: (typeof CODECS)[number] | undefined;
    for (const c of CODECS) {
      const ok = await VideoEncoder.isConfigSupported(this.encoding(c.codec)).catch(() => undefined);
      if (ok?.supported) {
        pick = c;
        break;
      }
    }
    if (!pick || this.stopped) return false;
    this.kind = pick.kind;
    this.codec = pick.codec;
    this.open();
    await this.listen();
    // Hung up while the sound was being set up.
    if (this.stopped) return false;
    this.raf = requestAnimationFrame(this.roll);
    return true;
  }

  private open(): void {
    const encoder = new VideoEncoder({
      output: (chunk, meta) => {
        if (meta?.decoderConfig) this.config = meta.decoderConfig;
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        this.pictures.push({ data, key: chunk.type === 'key', at: chunk.timestamp / 1000 });
        this.forget();
      },
      // The call goes on; it just can't be clipped anymore.
      error: () => this.encoder === encoder && this.giveUp(),
    });
    encoder.configure(this.encoding(this.codec));
    this.encoder = encoder;
  }

  private encoding(codec: string): VideoEncoderConfig {
    return { codec, width: this.canvas.width, height: this.canvas.height, bitrate: this.size.bitrate, framerate: this.size.fps, latencyMode: 'realtime' };
  }

  private giveUp(): void {
    this.stop();
    this.src.onStop?.();
  }

  /** Too much for this phone: a fresh tape at the lighter size, or none. One file can only be one size. */
  private lighten(): void {
    const next = SIZES[SIZES.indexOf(this.size) + 1];
    if (!next) return this.giveUp();
    try {
      this.encoder?.close();
    } catch {
      // Already closed.
    }
    this.size = next;
    this.pictures = [];
    this.config = undefined;
    this.frames = 0;
    this.fit();
    try {
      this.open();
    } catch {
      this.giveUp();
    }
  }

  /** Counts the pictures that made it. The page in the background, or a phone that slept, says nothing about that. */
  private watch(now: number): void {
    const w = this.watching;
    const span = now - w.from;
    if (w.from && span < WATCH_MS) return;
    if (w.from && span < WATCH_MS * 2) w.behind = w.frames < (span / 1000) * this.size.fps * KEEPING_UP ? w.behind + 1 : 0;
    w.from = now;
    w.frames = 0;
    if (w.behind < 2) return;
    w.behind = 0;
    this.lighten();
  }

  /** Both voices, mixed to one track of samples stamped with when they were heard. */
  private async listen(): Promise<void> {
    try {
      const ac = audioContext();
      this.rate = ac.sampleRate;
      const tap = await this.ear(ac);
      if (this.stopped) return;
      const quiet = ac.createGain();
      quiet.gain.value = 0;
      for (const stream of this.src.sound) {
        if (!stream.getAudioTracks().length) continue;
        const node = ac.createMediaStreamSource(stream);
        node.connect(tap);
        this.nodes.push(node);
      }
      // Something only runs on its way to the speaker, so it goes there without a sound.
      tap.connect(quiet);
      quiet.connect(ac.destination);
      this.nodes.push(tap, quiet);
    } catch {
      // The clip comes out silent rather than not at all.
    }
  }

  /** What catches the samples: off the page's thread where the browser can, on it where it can't. */
  private async ear(ac: AudioContext): Promise<AudioNode> {
    try {
      const url = URL.createObjectURL(new Blob([LISTENER], { type: 'text/javascript' }));
      await ac.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
      const node = new AudioWorkletNode(ac, 'showtime-tape', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit' });
      node.port.onmessage = (e: MessageEvent<Float32Array<ArrayBuffer>>) => this.hear(e.data);
      return node;
    } catch {
      const node = ac.createScriptProcessor(4096, 1, 1);
      node.onaudioprocess = (e) => this.hear(e.inputBuffer.getChannelData(0).slice());
      return node;
    }
  }

  /**
   * One stretch of sound, one after the other. It can get here late but never early, so an early one sets
   * the clock right, and only a real hole moves it on.
   */
  private hear(data: Float32Array): void {
    if (this.stopped) return;
    const heardAt = performance.now() / 1000 - data.length / this.rate;
    const last = this.sounds[this.sounds.length - 1];
    const next = last ? last.at + last.data.length / this.rate : heardAt;
    this.sounds.push({ data, at: heardAt < next || heardAt - next > 0.8 ? heardAt : next });
  }

  private roll = (): void => {
    if (this.stopped) return;
    this.raf = requestAnimationFrame(this.roll);
    const now = performance.now();
    if (now - this.lastFrame < 1000 / this.size.fps - 4) return;
    this.watch(now);
    const encoder = this.encoder;
    // A phone that can't keep up drops pictures, never the call.
    if (!encoder || encoder.state !== 'configured' || encoder.encodeQueueSize > 4) return;
    this.lastFrame = now;
    this.paint();
    const key = this.frames === 0 || now - this.lastKey >= KEY_EVERY_SEC * 1000;
    if (key) this.lastKey = now;
    const frame = new VideoFrame(this.canvas, { timestamp: Math.round(now * 1000) });
    encoder.encode(frame, { keyFrame: key });
    frame.close();
    this.frames += 1;
    this.watching.frames += 1;
  };

  private paint(): void {
    const { g } = this;
    const me = this.src.me();
    const both = !!me && me.videoWidth > 0;
    g.fillStyle = '#000';
    g.fillRect(0, 0, TAPE_W, TAPE_H);
    // The director's upright picture has their face near the top. The artist holds the phone, so theirs is lower.
    // One that has to be seen whole is a square, and fills the top exactly.
    cover(g, this.src.director, 0, 0, TAPE_W, both || this.src.whole ? SEAM : TAPE_H, 0.18);
    if (both) {
      cover(g, me, 0, SEAM, TAPE_W, TAPE_H - SEAM, 0.4, this.src.mirrored());
      g.fillStyle = '#000';
      g.fillRect(0, SEAM - 2, TAPE_W, 4);
    }

    // Who's who. The director is an AI, and the clip says so wherever it ends up.
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.font = '600 24px Inter_600SemiBold, Inter, system-ui, sans-serif';
    const tag = `${this.src.name} · AI director`;
    const w = g.measureText(tag).width + 36;
    const top = this.src.whole ? SEAM + 24 : 32;
    g.fillStyle = 'rgba(0,0,0,0.6)';
    g.beginPath();
    g.roundRect(28, top, w, 48, 24);
    g.fill();
    g.fillStyle = '#fff';
    g.fillText(tag, 46, top + 25);
    g.textAlign = 'right';
    g.font = '700 24px Sora_700Bold, Sora, system-ui, sans-serif';
    g.shadowColor = 'rgba(0,0,0,0.8)';
    g.shadowBlur = 8;
    g.fillText('showtimeai.app', TAPE_W - 32, TAPE_H - 44);
    g.shadowBlur = 0;

    const caption = this.src.caption();
    if (!caption?.text) return;
    const mine = caption.from === 'user';
    const size = mine ? 38 : 48;
    g.textAlign = 'center';
    g.font = `800 ${size}px Sora_800ExtraBold, Sora, system-ui, sans-serif`;
    g.lineJoin = 'round';
    g.lineWidth = 12;
    g.strokeStyle = 'rgba(0,0,0,0.85)';
    g.fillStyle = '#fff';
    const rows = lines(g, caption.text, TAPE_W - 96);
    const middle = both ? (mine ? TAPE_H - 150 : SEAM) : TAPE_H - 260;
    rows.forEach((row, i) => {
      const y = middle + (i - (rows.length - 1) / 2) * size * 1.18;
      g.strokeText(row, TAPE_W / 2, y);
      g.fillText(row, TAPE_W / 2, y);
    });
  }

  /** Lets go of what's too old to be in a clip. A clip opens on a whole picture, so the cut is at one. */
  private forget(): void {
    const newest = this.pictures[this.pictures.length - 1]?.at ?? 0;
    const oldest = newest - (TAPE_SEC + KEY_EVERY_SEC) * 1000;
    let cut = 0;
    for (let i = 0; i < this.pictures.length && this.pictures[i].at <= oldest; i++) if (this.pictures[i].key) cut = i;
    if (cut > 0) this.pictures.splice(0, cut);
    const from = (this.pictures[0]?.at ?? 0) / 1000 - 1;
    let gone = 0;
    while (gone < this.sounds.length && this.sounds[gone].at < from) gone += 1;
    if (gone > 0) this.sounds.splice(0, gone);
  }

  /** Seconds of call on the tape. */
  get seconds(): number {
    if (this.pictures.length < 2) return 0;
    return Math.min(TAPE_SEC, (this.pictures[this.pictures.length - 1].at - this.pictures[0].at) / 1000);
  }

  /**
   * Keeps what's on the tape right now. Picking how much of it to save comes later. `until` ends it
   * earlier (milliseconds on the page's clock), and `seconds` is all that's held on to.
   */
  async keep(only: { until?: number; seconds?: number } = {}): Promise<CallClip | undefined> {
    await this.encoder?.flush().catch(() => undefined);
    const { until = Infinity, seconds = TAPE_SEC } = only;
    let pictures = this.pictures.filter((x) => x.at <= until);
    const end = pictures[pictures.length - 1]?.at ?? 0;
    const from = pictures.findLastIndex((x) => x.key && x.at <= end - seconds * 1000);
    pictures = pictures.slice(Math.max(0, from));
    const sounds = this.sounds.filter((x) => x.at > (pictures[0]?.at ?? 0) / 1000 - 1);
    const { config, kind, rate } = this;
    const { fps } = this.size;
    if (!config || pictures.length < 2) return undefined;
    const small = document.createElement('canvas');
    small.width = 180;
    small.height = 320;
    small.getContext('2d')?.drawImage(this.canvas, 0, 0, 180, 320);
    return {
      id: `clip-${Date.now().toString(36)}`,
      at: Date.now(),
      seconds: Math.floor(Math.min(seconds, (end - pictures[0].at) / 1000)),
      thumb: small.toDataURL('image/jpeg', 0.7),
      render: (seconds) => write({ pictures, sounds, config, kind, rate, fps }, seconds),
    };
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    cancelAnimationFrame(this.raf);
    for (const node of this.nodes) {
      try {
        node.disconnect();
      } catch {
        // Already gone.
      }
      if ('onaudioprocess' in node) (node as ScriptProcessorNode).onaudioprocess = null;
      if ('port' in node) (node as AudioWorkletNode).port.close();
    }
    this.nodes = [];
    try {
      if (this.encoder && this.encoder.state !== 'closed') this.encoder.close();
    } catch {
      // Already closed.
    }
  }
}

/** Writes the last `seconds` of a kept moment as a video file. Only the sound is encoded; the picture already is. */
async function write(tape: { pictures: Picture[]; sounds: Sound[]; config: VideoDecoderConfig; kind: 'avc' | 'vp9' | 'vp8'; rate: number; fps: number }, seconds: number): Promise<{ blob: Blob; extension: 'mp4' | 'webm'; seconds: number }> {
  const mb = await import('mediabunny');
  const last = tape.pictures[tape.pictures.length - 1];
  const want = last.at - Math.max(2, seconds) * 1000;
  let first = 0;
  for (let i = 0; i < tape.pictures.length && tape.pictures[i].at <= want + 200; i++) if (tape.pictures[i].key) first = i;
  const pictures = tape.pictures.slice(first);
  const from = pictures[0].at;
  const length = (last.at - from) / 1000 + 1 / tape.fps;

  const extension = tape.kind === 'avc' ? 'mp4' : 'webm';
  const format = extension === 'mp4' ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat();
  const output = new mb.Output({ format, target: new mb.BufferTarget() });
  const video = new mb.EncodedVideoPacketSource(tape.kind);
  output.addVideoTrack(video, { frameRate: tape.fps });
  const encoding = { numberOfChannels: 1, sampleRate: tape.rate, bitrate: 128_000 };
  const own = () => mb.getFirstEncodableAudioCodec(format.getSupportedAudioCodecs(), encoding).catch(() => null);
  const codec = !tape.sounds.length ? undefined : extension === 'mp4' ? await soundOut() : await own();
  const audio = codec ? new mb.AudioBufferSource({ codec, bitrate: 128_000 }) : undefined;
  if (audio) output.addAudioTrack(audio);
  await output.start();

  for (let i = 0; i < pictures.length; i++) {
    const p = pictures[i];
    const next = pictures[i + 1]?.at ?? p.at + 1000 / tape.fps;
    await video.add(new mb.EncodedPacket(p.data, p.key ? 'key' : 'delta', (p.at - from) / 1000, (next - p.at) / 1000), i === 0 ? { decoderConfig: tape.config } : undefined);
  }
  video.close();
  if (audio) {
    const buffer = new AudioBuffer({ length: Math.ceil(length * tape.rate), numberOfChannels: 1, sampleRate: tape.rate });
    const out = buffer.getChannelData(0);
    for (const s of tape.sounds) {
      const at = Math.round((s.at - from / 1000) * tape.rate);
      for (let i = Math.max(0, -at); i < s.data.length && at + i < out.length; i++) out[at + i] = Math.max(-1, Math.min(1, s.data[i]));
    }
    await audio.add(buffer);
    audio.close();
  }
  await output.finalize();
  const file = output.target.buffer;
  if (!file) throw new Error("That clip didn't save. Try again.");
  return { blob: new Blob([file], { type: extension === 'mp4' ? 'video/mp4' : 'video/webm' }), extension, seconds: length };
}

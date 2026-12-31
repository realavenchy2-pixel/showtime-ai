import type { Input } from 'mediabunny';

import type { Project, Take } from '@/engine/types';

import { decodeSong, songUrl } from './audio.web';
import { mediaBlob } from './library';
import { SOUND, soundOut } from './soundOut.web';
import type { RawSound, RawTake } from './types';

// A take the way the camera saw it: no look, no effects, no crop. The picture is copied out of the file
// just as it was written, frame for frame, so nothing's lost and it's quick. Under it goes the song, lined up
// the way it is in the video, or the sound the mic picked up in the room.

const SAMPLE_RATE = SOUND.sampleRate;
/** Coming in or going out in the middle of a song clicks without a moment to do it in. */
const FADE = 0.02;
/** Bigger than this and a phone runs out of memory holding the file twice. */
const MOST_BYTES = 500 * 1024 * 1024;
/** What every phone and every app plays, so it can go over as it is. Anything else is written again as H.264. */
const PLAYS_ANYWHERE = ['avc', 'hevc'];

/** The song under the whole file: its first frame is this far into the song, or that long before it. */
export async function songUnder(p: Pick<Project, 'song'>, take: Pick<Take, 'start' | 'mediaOffsetSec'>, seconds: number): Promise<AudioBuffer> {
  const url = p.song && (await songUrl(p.song));
  if (!url) throw new Error("The song isn't on this device anymore.");
  const ac = new OfflineAudioContext(2, Math.max(1, Math.ceil(seconds * SAMPLE_RATE)), SAMPLE_RATE);
  const song = ac.createBufferSource();
  song.buffer = await decodeSong(ac, url);
  const at = take.start - take.mediaOffsetSec;
  const from = Math.max(0, -at);
  const level = ac.createGain();
  if (at > 0) {
    level.gain.setValueAtTime(0, from);
    level.gain.linearRampToValueAtTime(1, from + FADE);
  }
  level.gain.setValueAtTime(1, Math.max(from + FADE, seconds - FADE));
  level.gain.linearRampToValueAtTime(0, seconds);
  song.connect(level).connect(ac.destination);
  song.start(from, Math.max(0, at));
  return ac.startRendering();
}

async function roomSound(file: Blob): Promise<AudioBuffer | undefined> {
  try {
    return await new OfflineAudioContext(2, 1, SAMPLE_RATE).decodeAudioData(await file.arrayBuffer());
  } catch {
    // There was no mic.
    return undefined;
  }
}

/** `beat` gives the beat for a stretch of the song: it's only there once the song's been taken apart. */
export async function makeRawTake(p: Project, take: Take, sound: RawSound, opts: { onProgress?: (fraction: number) => void; signal?: AbortSignal; beat?: (start: number, seconds: number) => Promise<AudioBuffer | undefined> } = {}): Promise<RawTake> {
  const file = take.mediaId ? await mediaBlob(take.mediaId) : undefined;
  if (!file) throw new Error("That take isn't on this device anymore.");
  const mb = await import('mediabunny');
  const stopped = () => {
    if (opts.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  };
  let input: Input | undefined;
  try {
    input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    const codec = track && (await track.getCodec());
    if (!track || !codec) throw new Error('That take could not be read.');
    const copies = PLAYS_ANYWHERE.includes(codec);
    // The room's own sound on a file every phone plays: that's the file as it is.
    if (sound === 'room' && copies && /mp4|quicktime/.test(file.type)) {
      opts.onProgress?.(1);
      return { blob: file, extension: /quicktime/.test(file.type) ? 'mov' : 'mp4' };
    }
    if (file.size > MOST_BYTES) throw new Error(sound !== 'room' ? "This one's too big to put the song on here. Save it with the sound of the room." : "This one's too big to save here.");
    const first = await track.getFirstTimestamp();
    const seconds = (await track.computeDuration()) - first;
    const heard = sound === 'song' ? await songUnder(p, take, seconds) : sound === 'beat' ? await opts.beat?.(take.start - take.mediaOffsetSec, seconds) : await roomSound(file);
    if (sound === 'beat' && !heard) throw new Error("The vocals didn't come out this time. Try it again.");
    stopped();
    opts.onProgress?.(0.2);

    // AAC in an MP4. Without anything to write that, plain sound in a MOV: phones and editors play that too.
    const codecOut = await soundOut();
    const target = new mb.BufferTarget();
    const output = new mb.Output({ format: codecOut ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.MovOutputFormat({ fastStart: 'in-memory' }), target });
    const audio = heard && new mb.AudioBufferSource(codecOut ? { codec: codecOut, bitrate: SOUND.bitrate } : { codec: 'pcm-s16' });
    const moved = (n: number) => opts.onProgress?.(0.2 + 0.75 * Math.min(1, n / Math.max(0.1, seconds)));
    try {
      if (copies) {
        const picture = new mb.EncodedVideoPacketSource(codec);
        output.addVideoTrack(picture, { transformationMatrix: await track.getTransformationMatrix() });
        if (audio) output.addAudioTrack(audio);
        await output.start();
        const config = await track.getDecoderConfig();
        let n = 0;
        for await (const packet of new mb.EncodedPacketSink(track).packets()) {
          stopped();
          await picture.add(packet.clone({ timestamp: packet.timestamp - first }), n === 0 && config ? { decoderConfig: config } : undefined);
          if (n++ % 30 === 0) moved(packet.timestamp - first);
        }
        picture.close();
      } else {
        const width = await track.getDisplayWidth();
        const height = await track.getDisplayHeight();
        const picture = new mb.VideoSampleSource({ codec: 'avc', bitrate: width * height >= 1920 * 1080 ? 20_000_000 : 12_000_000, keyFrameInterval: 2 });
        output.addVideoTrack(picture);
        if (audio) output.addAudioTrack(audio);
        await output.start();
        let n = 0;
        for await (const sample of new mb.VideoSampleSink(track).samples()) {
          stopped();
          sample.setTimestamp(Math.max(0, sample.timestamp - first));
          await picture.add(sample);
          if (n++ % 10 === 0) moved(sample.timestamp);
          sample.close();
        }
        picture.close();
      }
      if (audio && heard) {
        await audio.add(heard);
        audio.close();
      }
      await output.finalize();
    } catch (err) {
      await output.cancel().catch(() => undefined);
      throw err;
    }
    if (!target.buffer) throw new Error('That take came out empty.');
    opts.onProgress?.(1);
    return codecOut ? { blob: new Blob([target.buffer], { type: 'video/mp4' }), extension: 'mp4' } : { blob: new Blob([target.buffer], { type: 'video/quicktime' }), extension: 'mov' };
  } finally {
    input?.dispose();
  }
}

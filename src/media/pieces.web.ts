import { PIECE_FPS, type Piece } from '@/engine/byHand';
import type { Project } from '@/engine/types';

import { mediaBlob } from './library';
import { beatUnder } from './parts.web';
import { pickVideos } from './pick';
import { songUnder } from './rawTake.web';
import { SOUND, soundOut } from './soundOut.web';
import type { RawTake } from './types';

// One piece of a take, straight from the camera, with that part of the song under it: short enough for one
// pass of the switch, an even number of frames a second whatever the phone did, and starting on the exact
// frame it goes back to.

/** A hair into each frame, so rounding never picks the one before it. */
const SAME_FRAME = 0.004;

export async function makePiece(p: Project, piece: Piece, opts: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {}): Promise<RawTake> {
  const take = p.takes.find((t) => t.id === piece.takeId);
  const file = take?.mediaId ? await mediaBlob(take.mediaId) : undefined;
  if (!take || !file) throw new Error("That take isn't on this device anymore.");
  const mb = await import('mediabunny');
  const seconds = piece.end - piece.start;
  const stopped = () => {
    if (opts.signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  };
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error('That take could not be read.');
    // The same moments of the file the export takes, so a piece that comes back is frame for frame where it was.
    const first = await track.getFirstTimestamp();
    const from = take.mediaOffsetSec + (piece.start - take.start);
    const frames = Math.max(1, Math.round(seconds * PIECE_FPS));
    const moments = (function* () {
      for (let i = 0; i < frames; i++) yield Math.max(first, from + i / PIECE_FPS + SAME_FRAME);
    })();
    // Drawn the way it's watched: a phone that filmed upright wrote it sideways with a note to turn it.
    const canvas = document.createElement('canvas');
    canvas.width = (await track.getDisplayWidth()) & ~1;
    canvas.height = (await track.getDisplayHeight()) & ~1;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('This browser could not open that take.');

    const codec = await soundOut();
    const target = new mb.BufferTarget();
    const output = new mb.Output({ format: codec ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.MovOutputFormat({ fastStart: 'in-memory' }), target });
    const big = canvas.width * canvas.height >= 1920 * 1080;
    const picture = new mb.CanvasSource(canvas, { codec: 'avc', bitrate: big ? 28_000_000 : 16_000_000, keyFrameInterval: 1 });
    const audio = new mb.AudioBufferSource(codec ? { codec, bitrate: SOUND.bitrate } : { codec: 'pcm-s16' });
    output.addVideoTrack(picture);
    output.addAudioTrack(audio);
    try {
      await output.start();
      let n = 0;
      let seen = false;
      for await (const sample of new mb.VideoSampleSink(track).samplesAtTimestamps(moments)) {
        stopped();
        // Nothing at this moment: the last frame stays up.
        if (sample) {
          sample.draw(ctx, 0, 0, canvas.width, canvas.height);
          sample.close();
          seen = true;
        }
        await picture.add(n / PIECE_FPS, 1 / PIECE_FPS);
        if (n++ % 6 === 0) opts.onProgress?.(Math.min(0.95, n / frames));
      }
      if (!seen) throw new Error('That part of the take came out empty.');
      picture.close();
      // The beat with nobody on it, once the song's been taken apart: the switch hears what's under it, and with a voice
      // in there the people behind them start saying the words too.
      const under = p.song && (await beatUnder(p.song, piece.start, frames / PIECE_FPS).catch(() => undefined));
      await audio.add(under ?? (await songUnder(p, { start: piece.start, mediaOffsetSec: 0 }, frames / PIECE_FPS)));
      audio.close();
      stopped();
      await output.finalize();
    } catch (err) {
      await output.cancel().catch(() => undefined);
      throw err;
    }
    if (!target.buffer) throw new Error('That piece came out empty.');
    opts.onProgress?.(1);
    return codec ? { blob: new Blob([target.buffer], { type: 'video/mp4' }), extension: 'mp4' } : { blob: new Blob([target.buffer], { type: 'video/quicktime' }), extension: 'mov' };
  } finally {
    input.dispose();
  }
}

/** A switched piece from the camera roll or the computer. */
export async function pickPiece(): Promise<{ mediaId: string; durationSec: number } | null> {
  const { videos, failed } = await pickVideos(undefined);
  if (!videos.length && failed.length) throw new Error("That file won't open here. Download the MP4 of it, not the MOV.");
  return videos[0] ?? null;
}

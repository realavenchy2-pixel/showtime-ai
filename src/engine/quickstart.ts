import { pickPart, setFormat } from './actions';
import { formatTime } from './director';
import { composeBrief, setBackgrounds, smartSnippetStart } from './production';
import { barSec, scenesFor } from './samples';
import type { Project, Song } from './types';

// One tap from the song to the shoot. A first-time artist shouldn't answer six questions before
// they see anything, so the director answers them: a pro music video, the strongest 30 seconds of
// the song, and the camera it already defaults to. The one choice left to the artist is the one that
// changes the price: shoot where they are, or get switched somewhere new. Everything stays open in
// the plan, and after the export the full song is one touch-up away.

export const QUICK_SECONDS = 30;

export type QuickWhere = 'real' | 'new';

const round = (n: number) => Math.round(n * 1000) / 1000;

/**
 * The part of the song a quick start uses: 30 seconds from where the artist said (`from`), or the
 * strongest 30, or all of a shorter song. Whole bars from right on a downbeat, so the first cut, the last one
 * and a loop of it all land with the music. What plays under the song is this same part, to the bar.
 */
export function quickPart(song: Song, from?: number, seconds = QUICK_SECONDS): { start: number; end: number } {
  if (song.durationSec <= seconds + 1) return { start: 0, end: song.durationSec };
  const bar = barSec(song.bpm);
  const length = Math.max(1, Math.round(seconds / bar)) * bar;
  let start = song.downbeatSec + Math.round(((from ?? smartSnippetStart(song, seconds)) - song.downbeatSec) / bar) * bar;
  while (start + length > song.durationSec + 0.001) start -= bar;
  while (start < 0) start += bar;
  return { start: round(start), end: round(Math.min(song.durationSec, start + length)) };
}

/** What the director proposes before anything is made, for the card under the song. */
export function quickPitch(song: Song, from?: number): { start: number; end: number; scenes: number; line: string } {
  const part = quickPart(song, from);
  const scenes = scenesFor(song, part).filter((s) => s.scene).length;
  const seconds = Math.round(part.end - part.start);
  const whole = part.start < 0.05 && part.end > song.durationSec - 0.05;
  const where = whole ? 'the whole song' : `${formatTime(part.start)} to ${formatTime(part.end)}, ${from === undefined ? 'the strongest part' : 'the part you picked'}`;
  const line = `A ${seconds}-second video from ${where}, in ${scenes} ${scenes === 1 ? 'scene' : 'scenes'}. I plan every shot and guide you through each one.`;
  return { ...part, scenes, line };
}

/** Everything the plan asks, answered the way the director would. Open until the plan locks. */
export function quickSetup(p: Project, where: QuickWhere, from?: number): Project {
  if (p.planApproved || p.job || !p.song) return p;
  let next = setFormat(p, { mode: 'music' });
  // Pro music video is the default, so say it out loud: the plan's first question is answered.
  next = { ...next, format: next.format ?? { mode: 'music' } };
  next = setBackgrounds(next, where);
  next = pickPart(next, 'snippet', quickPart(p.song, from));
  return { ...next, quickStart: where };
}

/**
 * What the director plans from. Nothing was asked, so it goes by the song, and the line says so
 * (an empty brief would skip the director and fall back to stock scenes).
 */
export function quickBrief(p: Project): string {
  const said = composeBrief(p);
  const where =
    p.backgrounds === 'real'
      ? 'Shot where I am: pick real, everyday spots that look good on camera and give each scene a different one.'
      : 'Put me somewhere new: give each scene its own world.';
  const theirs = !!p.song && !!p.range && Math.abs(p.range.start - quickPart(p.song).start) > 0.05;
  const part = theirs ? `the part I picked, ${formatTime(p.range!.start)} to ${formatTime(p.range!.end)}` : 'the strongest part';
  return [`Plan it for me from the song: a ${QUICK_SECONDS}-second music video from ${part}.`, where, said].filter(Boolean).join(' ').slice(0, 3000);
}

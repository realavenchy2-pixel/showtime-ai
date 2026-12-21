import { pickPart, setFormat, snippetRange } from './actions';
import { formatTime } from './director';
import { composeBrief, setBackgrounds, smartSnippetStart } from './production';
import { scenesFor } from './samples';
import type { Project, Song } from './types';

// One tap from the song to the shoot. A first-time artist shouldn't answer six questions before
// they see anything, so the director answers them: a pro music video, the strongest 30 seconds of
// the song, and the camera it already defaults to. The one choice left to the artist is the one that
// changes the price: shoot where they are, or get switched somewhere new. Everything stays open in
// the plan, and after the export the full song is one touch-up away.

export const QUICK_SECONDS = 30;

export type QuickWhere = 'real' | 'new';

/** The part of the song a quick start uses: the strongest 30 seconds, or all of a shorter song. */
export function quickPart(song: Song): { start: number; end: number } {
  if (song.durationSec <= QUICK_SECONDS + 1) return { start: 0, end: song.durationSec };
  return snippetRange(song, smartSnippetStart(song, QUICK_SECONDS), QUICK_SECONDS);
}

/** What the director proposes before anything is made, for the card under the song. */
export function quickPitch(song: Song): { start: number; end: number; scenes: number; line: string } {
  const part = quickPart(song);
  const scenes = scenesFor(song, part).filter((s) => s.scene).length;
  const seconds = Math.round(part.end - part.start);
  const whole = part.start < 0.05 && part.end > song.durationSec - 0.05;
  const where = whole ? 'the whole song' : `${formatTime(part.start)} to ${formatTime(part.end)}, the strongest part`;
  const line = `A ${seconds}-second video from ${where}, in ${scenes} ${scenes === 1 ? 'scene' : 'scenes'}. I plan every shot and guide you through each one.`;
  return { ...part, scenes, line };
}

/** Everything the plan asks, answered the way the director would. Open until the plan locks. */
export function quickSetup(p: Project, where: QuickWhere): Project {
  if (p.planApproved || p.job || !p.song) return p;
  let next = setFormat(p, { mode: 'music' });
  // Pro music video is the default, so say it out loud: the plan's first question is answered.
  next = { ...next, format: next.format ?? { mode: 'music' } };
  next = setBackgrounds(next, where);
  next = pickPart(next, 'snippet', quickPart(p.song));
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
  return [`Plan it for me from the song: a ${QUICK_SECONDS}-second music video from the strongest part.`, where, said].filter(Boolean).join(' ').slice(0, 3000);
}

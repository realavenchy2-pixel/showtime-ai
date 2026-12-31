import { describe, expect, it } from 'vitest';

import { createProject, setFormat, videoRange } from '../actions';
import { BAND } from '../band';
import { hasParts, hears, partsElsewhere, partsOver, setParts, wantsParts } from '../parts';
import { withScenes } from '../samples';
import type { Project, Song, SongParts } from '../types';

const song: Song = withScenes({ id: 's', title: 'I Need', durationSec: 146, bpm: 79, downbeatSec: 0.02, sections: [], lyrics: [], analyzed: true, source: 'import', audioId: 'need' });
const band = (range = { start: 10, end: 25 }): Project => ({ ...setFormat(createProject({ song, formats: ['9:16'], path: 'ai' }), { mode: 'band', preset: 'bar' }), range });
const apart = (from: number, to: number): SongParts => ({ from, to, drums: 'd', bass: 'b', other: 'o' });

describe('a song taken apart', () => {
  it('covers the video and a little around it, and never past the ends of the song', () => {
    expect(partsOver(band())).toEqual({ from: 8, to: 27 });
    expect(partsOver(band({ start: 0.5, end: 146 }))).toEqual({ from: 0, to: 146 });
  });

  it('reaches as far as a take that runs past the video', () => {
    expect(partsOver(band(), { start: 11, end: 20 })).toEqual({ from: 8, to: 27 });
    expect(partsOver(band(), { start: 4, end: 31.2 })).toEqual({ from: 2, to: 33.2 });
    // Apart for the video isn't apart for that take, so it's done again a little wider.
    const done = setParts(band(), apart(8, 27));
    expect(hasParts(done.song, partsOver(done, { start: 4, end: 31 }))).toBe(false);
    expect(partsElsewhere({ ...band(), id: 'mine' }, [{ ...done, id: 'other' }], partsOver(band(), { start: 4, end: 31 }))).toBeUndefined();
  });

  it('is wanted for a band, until it is there for the part the video is made of', () => {
    const p = band();
    expect(wantsParts(p)).toBe(true);
    expect(wantsParts(setFormat(p, { mode: 'snippet', preset: 'spin' }))).toBe(false);
    const done = setParts(p, apart(8, 27));
    expect(wantsParts(done)).toBe(false);
    expect(hasParts(done.song, partsOver(done))).toBe(true);
    // Another part of the song was never taken apart.
    const moved = { ...done, range: { start: 60, end: 75 } };
    expect(videoRange(moved).start).toBe(60);
    expect(wantsParts(moved)).toBe(true);
  });

  it('is never done twice for the same song', () => {
    const other = { ...setParts(band(), apart(0, 60)), id: 'other' };
    expect(partsElsewhere(band(), [other])).toEqual(apart(0, 60));
    expect(partsElsewhere(band({ start: 80, end: 95 }), [other])).toBeUndefined();
    expect(partsElsewhere(band(), [{ ...other, song: { ...other.song!, audioId: 'another' } }])).toBeUndefined();
  });

  it('gives everybody in the band something to hear, and nobody the voice', () => {
    for (const { id } of BAND) expect(['drums', 'bass', 'other', 'beat']).toContain(hears(id));
    expect(hears('drums')).toBe('drums');
    expect(hears('bass')).toBe('bass');
  });
});

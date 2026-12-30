import { describe, expect, it } from 'vitest';

import { createProject } from '../actions';
import { fixHook, setUpHook } from '../hook';
import { setLiveSongRead } from '../production';
import { songFromImport, withScenes } from '../samples';
import { linesFromHeard } from '../songread';
import type { Project, Song } from '../types';
import { around, heardAll, heardOver, knownOver, linesOver, partReadFailed, rewrite, setPartWords, startPartRead, swapFor, swapsFor, videoLines } from '../words';

const song = (): Song => withScenes(songFromImport({ audioId: 'a1', title: 'Broke', durationSec: 120, bpm: 120, downbeatSec: 0, peaks: [], sections: [] }, true));
const part = { start: 40, end: 56 };
const heard = [
  { start: 40.4, end: 41.9, text: 'came up from nothing' },
  { start: 42.5, end: 44, text: 'now they know my name' },
  { start: 46, text: 'run it up' },
];
const said = (s: Song, over = part) => linesOver(s, over).map((l) => l.text);

describe('the words on the screen', () => {
  it('land where they were sung, and the last word of a line lands where it was heard', () => {
    const [first, second, third] = linesOver(heardOver(song(), part, heard), part);
    expect(first.words.map((w) => w.text)).toEqual(['came', 'up', 'from', 'nothing']);
    expect(first.start).toBeCloseTo(40.4, 2);
    expect(first.end).toBeCloseTo(41.9, 1);
    expect(second.start).toBeCloseTo(42.5, 2);
    // No word on when it ends: a rapper's pace.
    expect(third.end - third.start).toBeCloseTo(0.9, 1);
  });

  it("a line's end that makes no sense is left out of it", () => {
    const at = (end: number) => linesFromHeard(song(), [{ start: 10, end, text: 'one two three four' }, { start: 14, text: 'five' }])[0].words[3].t;
    // Before it starts, all at once, or on top of the next line.
    expect(at(9)).toBeCloseTo(11.35, 1);
    expect(at(10.1)).toBeCloseTo(11.35, 1);
    expect(at(99)).toBeLessThan(14);
  });

  it('fixing one word leaves every beat where it was, and every other line alone', () => {
    const before = heardOver(song(), part, heard);
    const after = rewrite(before, part, ['came up from mudd', 'now they know my name', 'run it up'])!;
    expect(said(after)).toEqual(['came up from mudd', 'now they know my name', 'run it up']);
    expect(linesOver(after, part).map((l) => l.words.map((w) => w.t))).toEqual(linesOver(before, part).map((l) => l.words.map((w) => w.t)));
    expect(rewrite(before, part, said(before))).toBeUndefined();
  });

  it('more words or fewer still start where the line does and stop before the next one', () => {
    const before = heardOver(song(), part, heard);
    const after = linesOver(rewrite(before, part, ['I came up from nothing at all', 'they know', 'run it up'])!, part);
    expect(after[0].start).toBeCloseTo(40.4, 2);
    expect(after[0].end).toBeLessThan(42.5);
    expect(after[1].words).toHaveLength(2);
    expect(after[1].start).toBeCloseTo(42.5, 2);
    expect(after[2].start).toBeCloseTo(46, 2);
  });

  it('an emptied line goes away, and nothing else moves', () => {
    const after = linesOver(rewrite(heardOver(song(), part, heard), part, ['came up from nothing', '  ', 'run it up'])!, part);
    expect(after.map((l) => l.text)).toEqual(['came up from nothing', 'run it up']);
    expect(after[1].start).toBeCloseTo(46, 2);
  });

  it('typed in where nothing was heard, they spread over the part', () => {
    const after = linesOver(rewrite(song(), part, ['one two three', 'four five six'])!, part);
    expect(after.map((l) => l.text)).toEqual(['one two three', 'four five six']);
    expect(after[0].start).toBe(40);
    expect(after[1].start).toBeCloseTo(48, 1);
    expect(rewrite(song(), part, ['', ' '])).toBeUndefined();
  });

  it('what the artist fixed stays fixed when the song is heard again', () => {
    const fixed = rewrite(heardOver(song(), part, heard), part, ['came up from mudd', 'now they know my name', 'run it up'])!;
    expect(knownOver(fixed, part)).toBe(true);
    const all = heardAll(fixed, [{ start: 12, text: 'first verse' }, { start: 40.4, text: 'came up from nothing' }, { start: 80, text: 'last verse' }]);
    expect(all.map((l) => l.words.map((w) => w.text).join(' '))).toEqual(['first verse', 'came up from mudd', 'now they know my name', 'run it up', 'last verse']);
    // The part next to it, a little of it gone over already.
    const next = heardOver({ ...fixed, lyrics: all }, { start: 44, end: 60 }, [{ start: 46, text: 'ran it down' }, { start: 57, text: 'brand new line' }]);
    expect(said(next, { start: 40, end: 60 })).toEqual(['came up from mudd', 'now they know my name', 'run it up', 'brand new line']);
    expect(knownOver(next, { start: 44, end: 60 })).toBe(true);
  });

  it("an artist's own words are never written over by what was heard", () => {
    const mine = { ...song(), lyrics: [{ sectionId: 's', words: [{ text: 'mine', t: 5 }] }] };
    expect(heardAll(mine, [{ start: 1, text: 'theirs' }])).toBe(mine.lyrics);
  });
});

describe('what else a line could be saying', () => {
  const unsure = [{ start: 40.4, end: 41.9, text: 'try me gone sparking', or: ['try me guns sparking', 'try me got sparking'] }, { start: 43, end: 44, text: 'run it up' }];
  const hook = () => {
    const p = setUpHook(createProject({ song: song(), formats: ['9:16'], path: 'ai' }), { from: 40, seconds: 15 });
    return setPartWords(p, p.range!, unsure);
  };

  it('stays with the line until the artist has been over the words', () => {
    const p = hook();
    expect(videoLines(p).map((l) => l.or)).toEqual([unsure[0].or, undefined]);
    // The start of a line isn't the line.
    expect(linesOver(p.song!, { start: 40.4, end: 41 })[0].or).toBeUndefined();
    // Picked, typed, or left the way it was: they've seen it.
    const picked = fixHook(p, { lines: ['try me guns sparking', 'run it up'] });
    expect(videoLines(picked).map((l) => [l.text, l.or])).toEqual([['try me guns sparking', undefined], ['run it up', undefined]]);
    const fine = fixHook(p, { lines: ['try me gone sparking', 'run it up'], title: p.title });
    expect(videoLines(fine).map((l) => [l.text, l.or])).toEqual([['try me gone sparking', undefined], ['run it up', undefined]]);
    expect(videoLines(fine)[0].words).toEqual(videoLines(p)[0].words);
    // That's said while it's being made too: nothing on it changes.
    const busy: Project = { ...p, job: { id: 'j', stage: 'export', label: '', progress: 0.3, elapsedMs: 0, durationMs: 1 } };
    expect(videoLines(fixHook(busy, { lines: ['try me gone sparking', 'run it up'] }))[0].or).toBeUndefined();
    // Only the title: nobody looked at the words.
    expect(videoLines(fixHook(p, { title: 'Big Keefing' }))[0].or).toEqual(unsure[0].or);
  });

  it('is only the words that change, so it is quick to read', () => {
    expect(swapFor('try me gone sparking', 'try me guns sparkin\'')).toBe('guns');
    expect(swapFor("bitch I'm gnarly", 'picture me gnarly')).toBe('picture me');
    expect(swapFor("I'ma cop a Harley", 'I might cop a Harley')).toBe('I might');
    expect(swapFor('Call me Big Keefing', 'call me big chief')).toBe('chief');
    // Nothing the same, or a word that's gone: the whole line says it.
    expect(swapFor('run it up', 'burn them down')).toBe('burn them down');
    expect(swapFor('try me gone sparking', 'try me sparking')).toBe('try me sparking');
  });

  it('is a tap, and so is the way back', () => {
    const [line] = unsure;
    expect(swapsFor(line, line.text)).toEqual([{ to: 'try me guns sparking', swap: 'guns' }, { to: 'try me got sparking', swap: 'got' }]);
    expect(swapsFor(line, 'try me guns sparking').map((s) => s.swap)).toEqual(['gone', 'got']);
    // Typed by hand, they know better. And the same swap is there once.
    expect(swapsFor(line, 'try me, gunshots')).toEqual([]);
    expect(swapsFor({ text: 'run it up' }, 'run it up')).toEqual([]);
    expect(swapsFor({ text: 'run it up', or: ['ran it up', 'Ran it up'] }, 'run it up')).toHaveLength(1);
  });
});

describe('what goes along to be listened to', () => {
  it('is the part with the bars before it, and never more than the studio takes', () => {
    expect(around({ start: 74, end: 88 }, 143)).toEqual({ start: 64, end: 92 });
    // The top of the song has nothing before it, and the end nothing after.
    expect(around({ start: 0, end: 15 }, 143)).toEqual({ start: 0, end: 19 });
    expect(around({ start: 128, end: 143 }, 143)).toEqual({ start: 118, end: 143 });
    for (const over of [{ start: 60, end: 90 }, { start: 3, end: 33 }, { start: 100, end: 134.5 }]) {
      const wide = around(over, 143);
      expect(wide.end - wide.start).toBeLessThanOrEqual(35);
      expect(wide.start).toBeLessThanOrEqual(over.start);
      expect(wide.end).toBeGreaterThanOrEqual(over.end);
    }
  });
});

describe('the words on a hook', () => {
  const base = () => createProject({ song: song(), formats: ['9:16'], path: 'ai' });
  const hook = () => setUpHook(base(), { from: 40, seconds: 15 });
  const live = (lyrics: { start: number; text: string }[]) => ({ genres: ['Rap'], moods: [], energyLevel: 'high' as const, energyMoves: false, voice: 'high' as const, lyrics, similar: [] });

  it('come from its own part, listened to up close, whichever comes back first', () => {
    const p = startPartRead(hook());
    expect(p.partRead).toBe('reading');
    expect(startPartRead(p)).toBe(p);
    const close = setPartWords(p, p.range!, heard);
    expect(close.partRead).toBeUndefined();
    expect(videoLines(close).map((l) => l.text)).toEqual(heard.map((h) => h.text));
    const after = setLiveSongRead(close, live([{ start: 5, text: 'intro words' }, { start: 41, text: 'came up from muffins' }]));
    expect(videoLines(after).map((l) => l.text)).toEqual(heard.map((h) => h.text));
    expect(after.song!.lyrics[0].words[0].text).toBe('intro');
    // The whole song first, then its part.
    const before = setPartWords(setLiveSongRead(p, live([{ start: 5, text: 'intro words' }, { start: 41, text: 'came up from muffins' }])), p.range!, heard);
    expect(videoLines(before).map((l) => l.text)).toEqual(heard.map((h) => h.text));
    expect(before.song!.lyrics[0].words[0].text).toBe('intro');
    expect(partReadFailed(p).partRead).toBe('failed');
  });

  it('get fixed before the video is made, and nothing changes while it is being made', () => {
    const p = setPartWords(hook(), hook().range!, heard);
    const fixed = fixHook(p, { lines: ['came up from mudd', 'now they know my name', 'run it up'] });
    expect(videoLines(fixed)[0].text).toBe('came up from mudd');
    const busy: Project = { ...p, job: { id: 'j', stage: 'export', label: '', progress: 0.3, elapsedMs: 0, durationMs: 1 } };
    expect(fixHook(busy, { lines: ['x', 'y', 'z'] })).toBe(busy);
    expect(fixHook(p, { lines: videoLines(p).map((l) => l.text) })).toBe(p);
  });
});

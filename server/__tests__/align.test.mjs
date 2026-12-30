import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { bySound, layOver, onlyIfSaid, onTheWord, otherWays, samplesOf, soundsIn, spoken, stayClose, waysToHear } from '../src/align.mjs';
import { hearing } from './hearing.mjs';
import { wav } from './wav.mjs';

// Eleven words out of LibriSpeech (CC BY 4.0), at eight thousand a second, and when each of them starts: a much bigger
// model said so (wav2vec2, MMS_FA).
const SENTENCE = new Uint8Array(readFileSync(new URL('./sentence.wav', import.meta.url)));
const SAID = ['Yet these thoughts affected', 'Hester Prynne less with hope', 'than apprehension.'];
const STARTS = [0.46, 0.66, 0.94, 1.28, 1.7, 2.1, 2.48, 2.88, 3.1, 3.56, 3.8];
const lines = (...text) => text.map((t, i) => ({ start: i, text: t }));

describe('when every word is said', () => {
  it('comes from the sound, whatever time anybody put on it', async () => {
    const sound = await soundsIn(SENTENCE);
    const { lines: out, fit } = onTheWord(lines(...SAID), sound);
    expect(out.map((l) => l.text)).toEqual(SAID);
    out.flatMap((l) => l.at).forEach((t, i) => expect(Math.abs(t - STARTS[i])).toBeLessThan(0.13));
    for (const l of out) {
      expect([l.start, l.end]).toEqual([l.at[0], l.at.at(-1)]);
      expect(l.till.every((t, i) => t > l.at[i])).toBe(true);
    }
    expect(fit).toBeGreaterThan(-0.4);

    // Words of some other song aren't in there, and no words at all are nothing to place.
    expect(onTheWord(lines('happy birthday to you my dear', 'a lazy dog in the summer garden', 'mister postman bring me a letter'), sound)).toBeUndefined();
    expect(onTheWord([], sound)).toBeUndefined();

    // Settled by somebody who never heard it: close is fine, and a line that isn't what's there goes back.
    expect(stayClose(out, ['yet these thoughts affect it', 'Hester Prynne less with hope', undefined], sound)).toEqual(['yet these thoughts affect it', 'Hester Prynne less with hope', undefined]);
    expect(stayClose(out, ['yet these thoughts affected', 'nobody ever wanted a wedding', 'than apprehension'], sound)[1]).toBe('Hester Prynne less with hope');
  }, 30_000);

  it("is nobody's guess when it can't be heard", async () => {
    // Too short, too long, and not a sound.
    expect(await soundsIn(wav(0.1, { rate: 16000 }))).toBeUndefined();
    expect(await soundsIn(wav(601, { rate: 1000 }))).toBeUndefined();
    expect(await soundsIn(new Uint8Array([1, 2, 3]))).toBeUndefined();
    expect(onTheWord(lines('run it up'), undefined)).toBeUndefined();
    expect(stayClose([{ text: 'run it up' }], ['ran it up'], undefined)).toEqual(['ran it up']);
  });

  it('goes through a whole song a piece at a time, and the words are where they were', async () => {
    // Half a minute of nothing, the sentence right across where two pieces meet, and nothing again.
    const said = samplesOf(SENTENCE);
    const song = wav(44, { rate: 16000 });
    const view = new DataView(song.buffer);
    const from = 32;
    said.forEach((v, i) => view.setInt16(44 + (from * 16000 + i) * 2, Math.max(-1, Math.min(1, v)) * 32767, true));
    const sound = await soundsIn(song);
    expect(sound.steps).toBeGreaterThan(43.9 * 25);
    expect(sound.steps).toBeLessThan(44.2 * 25);
    expect(sound.heard).toHaveLength(sound.steps * sound.sounds.length);
    onTheWord(lines(...SAID), sound)
      .lines.flatMap((l) => l.at)
      .forEach((t, i) => expect(Math.abs(t - from - STARTS[i])).toBeLessThan(0.17));
  }, 30_000);

  it('takes sound at any speed', () => {
    expect(samplesOf(wav(2, { rate: 24000 }))).toHaveLength(32000);
    expect(samplesOf(wav(2, { rate: 16000 }))).toHaveLength(32000);
  });

  it('spells things the way they are said', () => {
    const said = { "Ain't": "ain't", 'sparkin’,': "sparkin'", Beyoncé: 'beyonce', '808s': 'eight oh eight s', 24: 'twenty four', '$100': 'one hundred dollars', 1999: 'nineteen ninety nine', 2000: 'two thousand', '24/7': 'twenty four seven', 'R&B': 'r and b', '...': '', '100%': 'one hundred percent' };
    for (const [word, out] of Object.entries(said)) expect([word, spoken(word)]).toEqual([word, out]);
  });
});

describe('laying words over what was heard', () => {
  it('puts them where they fit best, in order, and keeps a line together', () => {
    const h = hearing(100, { ' run': [10, 60], ' it': [14, 64], ' up': [18, 68] });
    // Once is all that was written down. It's one of the two, not a word from each.
    const [run, , up] = layOver(h.heard, h.steps, h.sounds, [['run', 'it', 'up']]).words;
    expect(up.start - run.start).toBe(8);
    // Both of them written down: both of them placed.
    expect(layOver(h.heard, h.steps, h.sounds, [['run', 'it', 'up'], ['run', 'it', 'up']]).words.map((w) => w.start)).toEqual([10, 14, 18, 60, 64, 68]);
  });

  it('leaves off a slur somebody heard where nobody said one', () => {
    const h = { ...hearing(100, { ' so': [10], ' many': [14], ' love': [22], ' me': [26] }) };
    const heard = onTheWord(lines('so many niggas love me'), h).lines;
    const [without] = onlyIfSaid(heard, [heard, onTheWord(lines('so many love me'), h).lines], h);
    expect(without).toMatchObject({ start: 0.4, end: 1.04, text: 'so many love me', at: [0.4, 0.56, 0.88, 1.04] });
    // Two of them heard it. It's theirs to say, whatever the sound looks like here.
    expect(onlyIfSaid(heard, [heard, heard, onTheWord(lines('so many love me'), h).lines], h)).toEqual(heard);
    // And so it is when one did and it's there.
    const said = hearing(100, { ' so': [10], ' many': [14], ' niggas': [18], ' love': [22], ' me': [26] });
    const there = onTheWord(lines('so many niggas love me'), said).lines;
    expect(onlyIfSaid(there, [there, []], said)).toEqual(there);
    // Any other word is left alone, however well it fits.
    const other = onTheWord(lines('so many people love me'), h).lines;
    expect(onlyIfSaid(other, [other], h)).toEqual(other);
  });

  it('picks the hearing the sound agrees with, line by line, when nobody can settle it', () => {
    const h = hearing(100, { ' try': [4], ' me': [9], ' guns': [14], ' spark': [20], ing: [23], ' so': [40], ' many': [44], ' love': [52], ' me ': [56] });
    const on = (...text) => onTheWord(lines(...text), h).lines;
    const base = on('try me gone sparking', 'so many love me');
    expect(bySound(base, [on('try me guns sparking', 'so many love me')], h)).toEqual(['try me guns sparking', 'so many love me']);
    // What's right stays, whatever somebody else made of it.
    const right = on('try me guns sparking', 'so many love me');
    expect(bySound(right, [base], h)).toEqual(['try me guns sparking', 'so many love me']);
    // A word one of them left out isn't gone, and one of them hearing less isn't a reason to say less.
    expect(bySound(right, [on('try guns sparking', 'so many me')], h)).toEqual(['try me guns sparking', 'so many love me']);
    // Nothing to go by: the way it was heard.
    expect(bySound(lines('try me gone sparking'), [on('try me guns sparking')], h)).toEqual(['try me gone sparking']);
    expect(bySound(base, [right], undefined)).toEqual(['try me gone sparking', 'so many love me']);
  });

  it('keeps the other ways to hear a line, closest first, for somebody who sees it is wrong', () => {
    const h = hearing(100, { ' try': [4], ' me': [9], ' guns': [14], ' spark': [20], ing: [23], ' so': [40], ' many': [44] });
    const on = (...text) => onTheWord(lines(...text), h).lines;
    const base = on('try me gone sparking', 'so many');
    const [first, second] = waysToHear(base, [on('try me guns sparking', 'so many'), on('try me Gone sparkin', 'so many')], h);
    expect(first.map((w) => w.text)).toEqual(['try me guns sparking', 'try me gone sparking']);
    expect(second.map((w) => w.text)).toEqual(['so many']);
    expect(otherWays(first, 'try me guns sparking')).toEqual(['try me gone sparking']);
    // Settled to something nobody heard: all of them are other ways.
    expect(otherWays(first, 'try me, gunshots')).toHaveLength(2);
    // Something from the line next to it isn't one.
    expect(otherWays([...first, { text: 'something', by: 0 }], 'try me guns sparking')).toEqual(['try me gone sparking']);
    expect(otherWays(second, 'so many')).toEqual([]);
    // Nothing to go by but what was heard: the one there is.
    expect(waysToHear(lines('try me gone sparking'), [on('try me guns sparking')], undefined)).toEqual([[{ text: 'try me gone sparking', by: 0 }]]);
    // It stays with its line when the words get their times.
    expect(onTheWord([{ start: 0, text: 'try me guns sparking', or: ['try me gone sparking'] }], h).lines[0].or).toEqual(['try me gone sparking']);
  });

  it('goes by everybody, the title and what songs are made of, where the sound could be either', () => {
    // The sound says "me" and "sparking", and nothing about what's between them.
    const h = hearing(100, { ' try': [4], ' me': [9], ' spark': [24], ing: [27] });
    const on = (text) => onTheWord(lines(text), h).lines;
    const [heathen, heavens] = ['try me heathen sparking', 'try me heavens sparking'].map(on);
    // Two of them agree. Then again, it's what the song is called.
    expect(waysToHear(heavens, [heathen, heathen], h)[0][0].text).toBe('try me heathen sparking');
    expect(waysToHear(heathen, [heathen, heavens], h, 'Heavens Final V2')[0][0].text).toBe('try me heavens sparking');
    // Heard as plain words by one of them and as a gun by another, in a song: it's the gun.
    expect(waysToHear(on('try me gone sparking'), [on('try me guns sparking')], h)[0][0].text).toBe('try me guns sparking');
  });

  it("puts what somebody took for a new sentence back in the middle of a line, small letter and all", () => {
    const h = hearing(100, { ' boy': [4], ' you': [9], ' swear': [14], ' had': [30] });
    const base = onTheWord(lines('boy you swore'), h).lines;
    const other = onTheWord(lines('Boy', 'You swear'), h).lines;
    expect(waysToHear(base, [other], h)[0].map((w) => w.text)).toContain('Boy you swear');
  });

  it('spells a word it has no sound for out of its letters', () => {
    const h = hearing(40, { ' ': [9], g: [10], n: [11], a: [12], r: [13], l: [14], y: [15] });
    expect(layOver(h.heard, h.steps, h.sounds, [['gnarly']]).words).toEqual([{ start: 9, end: 16 }]);
  });

  it("says so when they can't all fit", () => {
    const h = hearing(4, {});
    expect(layOver(h.heard, h.steps, h.sounds, [['one', 'two', 'three', 'four', 'five']])).toBeUndefined();
    expect(layOver(h.heard, h.steps, h.sounds, [])).toBeUndefined();
  });
});

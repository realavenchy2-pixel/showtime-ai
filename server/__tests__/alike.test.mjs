import { describe, expect, it } from 'vitest';

import { alikeBrief, midLine, saidLike, songWord, songWords, soundsApart, soundsLike } from '../src/alike.mjs';
import { settleBrief } from '../src/settle.mjs';
import { atSpeed, openWav } from '../src/sound.mjs';

describe('words that sound alike', () => {
  it('knows how a word is said, in the book or not', () => {
    expect(saidLike('Harley')).toBe('harlI');
    // Said the way songs say it, and the same with the end left off.
    expect(saidLike("sparkin'")).toBe(saidLike('sparking'));
    expect(saidLike('homies')).toBe('hOmIz');
    // A name nobody has in a book goes by its letters.
    expect(saidLike('Keefing')).toBe('kIfiN');
    expect(saidLike('...')).toBe('');
  });

  it('tells how far apart two of them are', () => {
    const apart = (a, b) => soundsApart(saidLike(a), saidLike(b));
    expect(apart('guns', 'guns')).toBe(0);
    expect(apart('holly', 'harley')).toBeLessThan(apart('holly', 'money'));
    expect(apart('gone', 'gun')).toBeLessThan(0.3);
    expect(apart('heathen', 'truck')).toBeGreaterThan(0.6);
  });

  it("finds what was really said in Avery's hook, out of what it was heard as", () => {
    expect(soundsLike('holly')[0]).toBe('harley');
    expect(soundsLike('nolly')).toContain('gnarly');
    expect(soundsLike('gone')).toContain('gun');
    expect(soundsLike('Keefing')).toContain('chief');
    // The title's in there too, however it was heard.
    expect(soundsLike('heathen', 6, ['Keefing'])).toContain('Keefing');
    // Itself, and what's said the same, is nothing new.
    expect(soundsLike('sparkin')).not.toContain('sparking');
    expect(soundsLike('...')).toEqual([]);
  });

  it('knows what only a song would say, and what anybody would', () => {
    for (const w of ['guns', 'Harley', "sparkin'", 'picture', 'Royce']) expect(songWord(w), w).toBe(true);
    for (const w of ['gone', 'for', 'heathen', 'keep', 'the', '...']) expect(songWord(w), w).toBe(false);
    // Short enough to be told all of them, and none of them twice.
    expect(songWords().length).toBeLessThan(1000);
    expect(new Set(songWords()).size).toBe(songWords().length);
  });

  it('takes the capital off a little word that is not the start of anything', () => {
    expect(['You', 'And', "Don't", 'I', "I'm", "I'ma", 'Harley', 'YOU'].map(midLine)).toEqual(['you', 'and', "don't", 'I', "I'm", "I'ma", 'Harley', 'YOU']);
  });

  it('says it under the lines that have one, for whoever settles them, and leaves the little words alone', () => {
    const lines = [{ start: 1, text: 'I might cop a holly' }, { start: 2, text: 'it is what it is' }];
    const brief = alikeBrief(lines, 'Big Keefing');
    expect(brief).toMatch(/\n1\. .*holly: harley/);
    expect(brief).not.toMatch(/\n2\./);
    expect(alikeBrief([lines[1]])).toBeUndefined();
    expect(settleBrief(lines, [], 'Big Keefing')).toContain(brief);
  });
});

describe('the same sound at another speed', () => {
  it('has all of it in there, and says it plays longer or shorter', () => {
    const wav = Buffer.alloc(44 + 32_000);
    wav.write('RIFF', 0, 'latin1');
    wav.write('WAVEfmt ', 8, 'latin1');
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(16_000, 24);
    wav.writeUInt32LE(32_000, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write('data', 36, 'latin1');
    const slow = atSpeed(new Uint8Array(wav), 0.8);
    expect(openWav(slow)).toMatchObject({ rate: 12_800, seconds: 1.25 });
    expect(slow.subarray(44)).toEqual(new Uint8Array(wav).subarray(44));
    // The one it was made from is the way it was, and anything that isn't sound goes back the way it came.
    expect(openWav(atSpeed(new Uint8Array(wav), 1.06)).rate).toBe(16_960);
    expect(openWav(new Uint8Array(wav)).rate).toBe(16_000);
    const not = new Uint8Array([1, 2, 3]);
    expect(atSpeed(not, 0.8)).toBe(not);
  });
});

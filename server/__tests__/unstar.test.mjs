import { describe, expect, it } from 'vitest';

import { cleanPart, cleanRead, linesFromWords, phrases } from '../src/songread.mjs';
import { cleanSettled } from '../src/settle.mjs';
import { leadOnly, unstarred } from '../src/unstar.mjs';

describe('words that came back with stars in them', () => {
  it('puts back the word the artist said', () => {
    for (const [heard, said] of [
      ["Got so many n****s who love me", 'Got so many niggas who love me'],
      ['That n***a my twin', 'That nigga my twin'],
      ['these n***as', 'these niggas'],
      ['N****, please', 'Nigga, please'],
      ['f*** that', 'fuck that'],
      ['F**k that', 'Fuck that'],
      ["f***in' with me", "fuckin' with me"],
      ['no f*****g way', 'no fucking way'],
      ['she a bad b****', 'she a bad bitch'],
      ['b*tches and s***', 'bitches and shit'],
      ['lil p****', 'lil pussy'],
      ['motherf***er', 'motherfucker'],
      ['bulls***', 'bullshit'],
      ['punk-a** kid', 'punk-ass kid'],
      ['h**s', 'hoes'],
      ["that b****'s mine", "that bitch's mine"],
      ['WHAT THE SH*T', 'WHAT THE SHIT'],
      // One letter of it says nothing about the rest of the line.
      ['WHAT THE F***', 'WHAT THE Fuck'],
      ['what the f--k', 'what the fuck'],
      ['holy sh_t', 'holy sh_t'],
      ['so many n-ggas', 'so many niggas'],
      ["lil b-tch, don't judge me", "lil bitch, don't judge me"],
      ['P-ssy', 'Pussy'],
      ['f-cked up', 'fucked up'],
    ])
      expect(unstarred(heard).replace(/\s+/g, ' ').trim()).toBe(said);
    // However it was going to end, it goes on the screen the way it's said in a song.
    expect(unstarred('n****r')).toBe('nigga');
  });

  it('leaves everything else the way it was', () => {
    for (const text of ["I might cop a Harley, picture me gnarly", 'A$AP', 'wait-- what', 'so--so', "ridin' 24/7", 'co-op', 'T-shirt', 're-up', 'A-list', 'the B-side', 'X-ray', 'lo-fi', 'so-so', 'Wu-Tang', '']) expect(unstarred(text)).toBe(text);
    // Somebody leaning on a word isn't hiding it.
    expect(unstarred('I *swear* and **swear**')).toBe('I swear and swear');
    expect(unstarred(undefined)).toBe('');
  });

  it("drops one there's no telling, and never shows a star", () => {
    expect(unstarred('x*** in the **** back').replace(/\s+/g, ' ')).toBe(' in the back');
  });

  it('happens wherever words come in', () => {
    expect(cleanPart({ lines: [{ start: 1, text: 'Got so many n****s' }, { start: 2, text: '[music]' }, { start: 3, text: '****' }] }, 10).map((l) => l.text)).toEqual(['Got so many niggas']);
    expect(cleanRead({ lyrics: [{ start: 1, text: 'lil b****' }, { start: 2, text: '****' }] }).lyrics).toEqual([{ start: 1, text: 'lil bitch' }]);
    expect(phrases('Got so many n****s who love me. (yeah) [music]', 4).map((l) => l.text)).toEqual(['Got so many niggas who love me.']);
    expect(linesFromWords([{ text: 'n****s', start: 0, end: 0.3 }, { text: 'love', start: 0.3, end: 0.5 }, { text: '****', start: 0.5, end: 0.6 }])[0].text).toBe('niggas love');
    expect(cleanSettled([{ text: 'got so many niggas' }], { lines: [{ n: 1, text: 'got so many n****s' }] })).toEqual(['got so many niggas']);
    expect(leadOnly('Boy (boy) you swear')).toBe('Boy   you swear');
  });
});

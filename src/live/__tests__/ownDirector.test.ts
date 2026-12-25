import { describe, expect, it } from 'vitest';

import { firstName } from '@/lib/names';

import type { DirectorOptions, OwnDirector } from '../client';
import { asMember, finished, NOTE_MAX, readOwn, startingPoint, surprise, withFace } from '../ownDirector';

const options: DirectorOptions = {
  faces: [
    { id: 'f-nova', name: 'Nova', voice: 'v-high', image: 'nova.jpg', poster: 'nova-wide.jpg', video: 'nova.mp4' },
    { id: 'f-mack', name: 'Mack', voice: 'v-low', image: 'mack.jpg' },
    { id: 'f-zo', name: 'Zo', voice: 'v-low2', image: 'zo.jpg' },
  ],
  voices: [
    { id: 'v-low', label: 'No nonsense', low: true, sample: 'low.mp3' },
    { id: 'v-low2', label: 'Easygoing', low: true },
    { id: 'v-high', label: 'Best friend', low: false, sample: 'high.mp3' },
  ],
  styles: [
    { id: 'hype', label: 'The hype one', line: 'Gasses you up.' },
    { id: 'blunt', label: 'The blunt one', line: 'Hard to impress.' },
  ],
};
const mack: OwnDirector = { face: 'f-mack', voice: 'v-high', style: 'blunt', name: 'Auntie Rose', callMe: 'Ave' };

describe('a director the artist makes', () => {
  it('stands in the lineup with the face, voice and attitude they picked', () => {
    expect(asMember(mack, options)).toMatchObject({ id: 'mine', name: 'Auntie Rose', style: 'The blunt one', line: 'Hard to impress.', image: 'mack.jpg', sample: 'high.mp3', from: { face: 'f-mack', voice: 'v-high', style: 'blunt' } });
    // Before the pictures are read there's a name, and nobody else's face.
    expect(asMember(mack)).toMatchObject({ id: 'mine', name: 'Auntie Rose', image: undefined, sample: undefined });
    // A face or a voice that's gone: the closest thing that still works.
    expect(asMember({ ...mack, face: 'gone', voice: 'gone' }, options)).toMatchObject({ name: 'Auntie Rose', image: 'nova.jpg', sample: 'high.mp3' });
  });

  it('starts from the one they made, or from whoever they work with now', () => {
    expect(startingPoint(options, mack)).toEqual(mack);
    // They never typed a name: it follows the face.
    expect(startingPoint(options, { ...mack, name: 'Mack' }).name).toBe('');
    expect(startingPoint(options, undefined, { id: 'zo', name: 'Zo', from: { face: 'f-zo', voice: 'v-low', style: 'blunt' } })).toEqual({ face: 'f-zo', voice: 'v-low', style: 'blunt', name: '' });
    // Someone the owner added with a face that isn't on the list, or nobody at all.
    expect(startingPoint(options, undefined, { id: 'x', name: 'Dre', from: { face: 'theirs', voice: 'theirs', style: 'hype' } })).toEqual({ face: 'f-nova', voice: 'v-high', style: 'hype', name: '' });
    expect(startingPoint(options)).toEqual({ face: 'f-nova', voice: 'v-high', style: 'hype', name: '' });
  });

  it('gives a new face the voice that fits it, until they pick a voice by ear', () => {
    const draft = startingPoint(options);
    expect(withFace(draft, options, 'f-mack', false).voice).toBe('v-low');
    expect(withFace({ ...draft, voice: 'v-high' }, options, 'f-mack', true).voice).toBe('v-high');
  });

  it('shuffles to somebody new whose voice fits the face, and keeps what was typed', () => {
    for (let i = 0; i < 40; i++) {
      const next = surprise(mack, options, () => (i % 10) / 10);
      expect(next.face).not.toBe('f-mack');
      expect(next.style).toBe('hype');
      const face = options.faces.find((f) => f.id === next.face)!;
      const range = (id: string) => options.voices.find((v) => v.id === id)!.low;
      expect(range(next.voice)).toBe(range(face.voice));
      expect(next).toMatchObject({ name: 'Auntie Rose', callMe: 'Ave' });
    }
    expect(surprise(mack, options, () => 1).face).toBe('f-zo');
  });

  it('is kept tidy: named after the face when no name was typed, with nothing empty in it', () => {
    expect(finished({ face: 'f-mack', voice: 'v-low', style: 'blunt', name: '  ', callMe: ' ', note: '' }, options)).toEqual({ face: 'f-mack', voice: 'v-low', style: 'blunt', name: 'Mack' });
    const long = finished({ ...mack, name: '  Big   Tone  ', push: 'hard', note: `Keep it short.\n\n${'x'.repeat(500)}` }, options);
    expect(long.name).toBe('Big Tone');
    expect(long.push).toBe('hard');
    expect(long.note).toHaveLength(NOTE_MAX);
    expect(long.note).not.toContain('\n');
  });

  it('reads back what was kept on the device, and nothing that was not a director', () => {
    expect(readOwn(JSON.parse(JSON.stringify(finished({ ...mack, push: 'easy' }, options))))).toEqual({ ...mack, push: 'easy' });
    expect(readOwn({ ...mack, push: 'louder', note: 4, extra: 'x' })).toEqual(mack);
    for (const x of [undefined, null, 'mine', 3, {}, { face: 'f-mack' }]) expect(readOwn(x)).toBeUndefined();
  });
});

describe('what a director goes by', () => {
  it('is a first name, unless the first word is only half of it', () => {
    expect(['Nova', 'Dre Wallace', 'Marcus Lee Cole'].map(firstName)).toEqual(['Nova', 'Dre', 'Marcus']);
    for (const whole of ['Auntie Rose', 'Big Tone', 'Miss Dee', 'Lil Ron', 'DJ Kay', 'J Rock', 'Your director']) expect(firstName(whole)).toBe(whole);
    expect(firstName('  Rose from the block ')).toBe('Rose');
    expect(firstName('Big')).toBe('Big');
  });
});

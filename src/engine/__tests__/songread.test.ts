import { describe, expect, it } from 'vitest';

import { createProject, settle } from '../actions';
import { readScene, scenesOf, setLiveSongRead, setSongAbout, songReadFailed, startSongRead } from '../production';
import { DEMO_TRACKS, songFromDemo, withScenes } from '../samples';
import { energyCurve, linesFromHeard, moodWords, readSong, referenceIdea, soundRefs, storyIdea, themesFor, themeWords, wordRefs } from '../songread';
import { summarize } from '../summary';

describe("the director's read of the song", () => {
  it('reads genre, mood, energy and the songs it sounds like as soon as the song is set', () => {
    const p = settle(createProject({ song: songFromDemo(DEMO_TRACKS[0]), vibe: 'Drill', formats: ['16:9'], path: 'ai' }));
    const read = p.songRead!;
    expect(read.genres).toContain('Drill');
    expect(read.moods.map((m) => m.name)).toContain('aggressive');
    expect(read.energy).toHaveLength(24);
    expect(soundRefs(read)).toHaveLength(3);
    // The lyrics match: what the song is about, and songs that say the same thing.
    expect(read.themes!.length).toBeGreaterThan(0);
    expect(wordRefs(read).map((r) => r.why)).toEqual(read.themes);
    // In the demo the references are samples, never real songs.
    expect(read.similar.every((r) => r.sample && r.artist === 'Sample reference')).toBe(true);
  });

  it('gives a live project no sample references', () => {
    const read = readSong(songFromDemo(DEMO_TRACKS[0]), 'Trap', { samples: false });
    expect(read.similar).toEqual([]);
    expect(referenceIdea(read)).toBeUndefined();
    expect(storyIdea(read)).toBeUndefined();
  });

  it('finds the energy in the waveform, and in the song parts when there is none', () => {
    const song = songFromDemo(DEMO_TRACKS[0]);
    const peaks = Array.from({ length: 240 }, (_, i) => (i > 100 && i < 140 ? 1 : 0.3));
    const curve = energyCurve({ ...song, peaks });
    expect(Math.max(...curve)).toBe(1);
    expect(curve[11]).toBeGreaterThan(curve[2]);
    const fromParts = energyCurve(song);
    const hook = song.sections.find((s) => s.kind === 'hook')!;
    expect(fromParts[Math.floor((hook.start / song.durationSec) * 24) + 1]).toBe(0.9);
  });

  it('feeds the mood to every shot call and the director, and the references only as inspiration', () => {
    const p = settle(createProject({ song: withScenes(songFromDemo(DEMO_TRACKS[0])), vibe: 'Drill', formats: ['16:9'], path: 'ai' }));
    expect(readScene(p, scenesOf(p)[0]).about).toContain(moodWords(p.songRead!));
    const s = summarize(p) as { songRead?: { moods: string[]; themes: string[]; songs: { match: string }[] } };
    expect(s.songRead?.moods).toContain('aggressive');
    expect(s.songRead?.themes).toEqual(p.songRead!.themes);
    expect(s.songRead?.songs.filter((r) => r.match === 'sound')).toHaveLength(3);
    expect(referenceIdea(p.songRead!)).toMatch(/We take the feel, not the shots/);
  });
});

describe('the lyrics match', () => {
  const song = songFromDemo(DEMO_TRACKS[0]);
  const line = (text: string, t = 1) => ({ sectionId: song.sections[0].id, words: text.split(' ').map((w, i) => ({ text: w, t: t + i * 0.3 })) });

  it('hears what the song is about from its words, then from the artist, then from the vibe', () => {
    expect(themesFor({ ...song, lyrics: [line('came up from the bottom with my day ones'), line('broke then I made it, my brothers stay loyal')] }, 'Trap')).toEqual([
      'Coming up from nothing',
      'Loyalty to the day ones',
    ]);
    expect(themesFor({ ...song, lyrics: [] }, 'Melodic', 'about my ex who left me')).toEqual(['Love and heartbreak']);
    expect(themesFor({ ...song, lyrics: [] }, 'Drill')).toEqual(['Street life and survival']);
  });

  it('says the themes plainly and pitches the story they tell', () => {
    const read = readSong({ ...song, lyrics: [line('came up from the bottom'), line('my day ones stay loyal')] }, 'Trap', { samples: true });
    expect(themeWords(read)).toBe('Coming up from nothing and loyalty to the day ones');
    expect(storyIdea(read)).toMatch(/^Your song is about coming up from nothing and loyalty to the day ones\. Videos for songs that say the same thing: opens where it started/);
  });

  it('reads the artist’s own words about the song into the demo read', () => {
    let p = settle(createProject({ song: { ...song, lyrics: [] }, vibe: 'Drill', formats: ['16:9'], path: 'ai' }));
    expect(p.songRead!.themes).toEqual(['Street life and survival']);
    p = setSongAbout(p, 'Missing my girl since she left', 'Love hurts');
    expect(p.songRead!.themes![0]).toBe('Love and heartbreak');
  });

  it('turns the words heard into lyric lines, word by word, in the right part of the song', () => {
    const lines = linesFromHeard(song, [
      { start: song.sections[1].start + 0.5, text: 'second part line' },
      { start: 0.2, text: 'first   line here now' },
      { start: song.durationSec + 5, text: 'past the end' },
    ]);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ sectionId: song.sections[0].id });
    expect(lines[0].words.map((w) => w.text)).toEqual(['first', 'line', 'here', 'now']);
    expect(lines[0].words[0].t).toBe(0.2);
    expect(lines[0].words[1].t - lines[0].words[0].t).toBeLessThanOrEqual(0.46);
    expect(lines[1]).toMatchObject({ sectionId: song.sections[1].id });
  });

  it('puts every word right where it was said, when that was heard too', () => {
    const [line] = linesFromHeard(song, [{ start: 1, end: 2.4, text: 'call me Big Keefing', at: [1, 1.28, 1.52, 2.4] }]);
    expect(line.words.map((w) => w.t)).toEqual([1, 1.28, 1.52, 2.4]);
    // Not one for every word, or out of order: spread over the line, like one that came without them.
    for (const at of [[1, 1.2], [1, 2.4, 1.5, 1.9]]) expect(linesFromHeard(song, [{ start: 1, end: 2.2, text: 'call me Big Keefing', at }])[0].words.map((w) => w.t)).toEqual([1, 1.4, 1.8, 2.2]);
  });
});

describe('the live song read in the project', () => {
  it('takes the live read, keeps the waveform energy, and pitches from the real videos', () => {
    let p = settle(createProject({ song: songFromDemo(DEMO_TRACKS[0]), vibe: 'Trap', formats: ['16:9'], path: 'ai', pipeline: 'live' }));
    expect(p.songRead!.similar).toEqual([]);
    const energy = p.songRead!.energy;
    p = startSongRead(p);
    expect(p.songReadState).toBe('reading');
    p = setLiveSongRead(p, {
      genres: ['Rap / hip-hop', 'Trap'],
      moods: [{ name: 'aggressive', score: 0.6 }, { name: 'groovy', score: 0.9 }],
      bpm: 79,
      key: 'C minor',
      energyLevel: 'high',
      energyMoves: false,
      voice: 'high',
      similar: [{ title: 'Song One', artist: 'Artist A', videoUrl: 'https://www.youtube.com/watch?v=a', takeaways: ['Slow wide opening'] }],
    });
    expect(p.songReadState).toBeUndefined();
    // The tempo is the one it's cut to, whatever the listener made of it.
    expect(p.songRead).toMatchObject({ source: 'live', key: 'C minor', bpm: Math.round(p.song!.bpm) });
    expect(p.songRead!.moods.map((m) => m.name)).toEqual(['aggressive']);
    expect(p.songRead!.energy).toEqual(energy);
    expect(p.planIdeas!.some((i) => /slow wide opening/.test(i.pitch))).toBe(true);
    expect(songReadFailed(p).songReadState).toBe('failed');
  });

  it('fills an uploaded song’s words from what was heard, keeps the artist’s own, and pitches the story', () => {
    const base = settle(createProject({ song: { ...songFromDemo(DEMO_TRACKS[0]), lyrics: [] }, vibe: 'Trap', formats: ['16:9'], path: 'ai', pipeline: 'live' }));
    const live = {
      genres: ['Rap / hip-hop'],
      moods: [{ name: 'uplifting', score: 0.7 }],
      energyLevel: 'high' as const,
      energyMoves: true,
      voice: 'high' as const,
      lyrics: [{ start: 1, text: 'came up from the bottom' }],
      themes: ['Coming up from nothing'],
      similar: [
        { title: 'Song One', artist: 'Artist A', takeaways: ['Slow wide opening'], match: 'sound' as const },
        { title: 'Story Song', artist: 'Artist E', takeaways: ['Starts broke, ends on top'], match: 'words' as const, why: 'From the bottom' },
      ],
    };
    const p = setLiveSongRead(base, live);
    expect(p.song!.lyrics[0].words.map((w) => w.text).join(' ')).toBe('came up from the bottom');
    expect(p.songRead!.themes).toEqual(['Coming up from nothing']);
    expect(wordRefs(p.songRead!)).toEqual([expect.objectContaining({ title: 'Story Song', why: 'From the bottom' })]);
    expect(p.planIdeas!.some((i) => /starts broke, ends on top/.test(i.pitch))).toBe(true);
    // Words the artist already has are theirs: the heard ones never replace them.
    const own = settle(createProject({ song: songFromDemo(DEMO_TRACKS[0]), vibe: 'Trap', formats: ['16:9'], path: 'ai', pipeline: 'live' }));
    expect(setLiveSongRead(own, live).song!.lyrics).toEqual(own.song!.lyrics);
  });
});

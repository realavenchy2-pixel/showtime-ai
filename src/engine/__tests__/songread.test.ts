import { describe, expect, it } from 'vitest';

import { createProject, settle } from '../actions';
import { readScene, scenesOf, setLiveSongRead, songReadFailed, startSongRead } from '../production';
import { DEMO_TRACKS, songFromDemo, withScenes } from '../samples';
import { energyCurve, moodWords, readSong, referenceIdea } from '../songread';
import { summarize } from '../summary';

describe("the director's read of the song", () => {
  it('reads genre, mood, energy and the songs it sounds like as soon as the song is set', () => {
    const p = settle(createProject({ song: songFromDemo(DEMO_TRACKS[0]), vibe: 'Drill', formats: ['16:9'], path: 'ai' }));
    const read = p.songRead!;
    expect(read.genres).toContain('Drill');
    expect(read.moods.map((m) => m.name)).toContain('aggressive');
    expect(read.energy).toHaveLength(24);
    expect(read.similar.length).toBe(3);
    // In the demo the references are samples, never real songs.
    expect(read.similar.every((r) => r.sample && r.artist === 'Sample reference')).toBe(true);
  });

  it('gives a live project no sample references', () => {
    const read = readSong(songFromDemo(DEMO_TRACKS[0]), 'Trap', { samples: false });
    expect(read.similar).toEqual([]);
    expect(referenceIdea(read)).toBeUndefined();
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
    const s = summarize(p) as { songRead?: { moods: string[]; soundsLike: unknown[] } };
    expect(s.songRead?.moods).toContain('aggressive');
    expect(s.songRead?.soundsLike).toHaveLength(3);
    expect(referenceIdea(p.songRead!)).toMatch(/We take the feel, not the shots/);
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
    expect(p.songRead).toMatchObject({ source: 'live', key: 'C minor', bpm: 79 });
    expect(p.songRead!.moods.map((m) => m.name)).toEqual(['aggressive']);
    expect(p.songRead!.energy).toEqual(energy);
    expect(p.planIdeas!.some((i) => /slow wide opening/.test(i.pitch))).toBe(true);
    expect(songReadFailed(p).songReadState).toBe('failed');
  });
});

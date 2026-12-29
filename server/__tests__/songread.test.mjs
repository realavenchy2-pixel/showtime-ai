import { describe, expect, it } from 'vitest';

import { cleanPart, cleanRead, createSongRead, looksLikeTheVideo, MAX_PART, MAX_PART_SEC, parseJson, videoSongTitle, wavSeconds } from '../src/songread.mjs';
import { wav } from './wav.mjs';

const LISTENED = {
  genres: ['Rap / hip-hop', 'Trap', 'Underground hip hop', 'Extra'],
  moods: [{ name: 'Aggressive', score: 0.56 }, { name: 'energetic', score: 0.56 }, { name: 'groovy', score: 0.9 }],
  bpm: 79,
  key: 'C minor',
  energyLevel: 'high',
  energyMoves: false,
  voice: 'high',
  soundsLike: [
    { title: 'Song One', artist: 'Artist A' },
    { title: 'Song Two', artist: 'Artist B' },
    { title: 'Song Three', artist: 'Artist C' },
    { title: 'Song Four', artist: 'Artist D' },
  ],
  lyrics: [
    { start: 12.34, text: '  Came up from   the bottom ' },
    { start: 4, text: 'Intro line' },
    { start: 'x', text: 'no time' },
    { start: 20, text: '' },
  ],
  themes: ['Coming up from nothing', 'Loyalty to the day ones', 'Third', 'Fourth'],
  saysLike: [
    { title: 'Song One', artist: 'artist a', theme: 'Same as the sound list' },
    { title: 'Story Song', artist: 'Artist E', theme: 'From the bottom to the top' },
    { title: 'Day Ones', artist: 'Artist F', theme: 'Loyalty' },
    { title: 'Extra', artist: 'Artist G', theme: 'More' },
  ],
};

function mockFetch({ youtube = true } = {}) {
  const calls = [];
  const fn = async (url, init) => {
    const u = String(url);
    calls.push({ url: u, body: init?.body ? JSON.parse(init.body) : undefined });
    if (u.startsWith('https://v3.fal.media/')) return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'audio/mpeg' } });
    if (u.includes('youtube/v3/search')) {
      const q = new URL(u).searchParams.get('q');
      // Artist B has no official video: only a reaction comes up.
      if (q.startsWith('Artist B')) return Response.json({ items: [{ id: { videoId: 'x' }, snippet: { title: 'Artist B Song Two REACTION', channelTitle: 'Someone' } }] });
      const artist = q.split(' Song')[0];
      return Response.json({ items: [{ id: { videoId: artist.replace(/\W/g, '') }, snippet: { title: `${artist} - official video`, channelTitle: artist } }] });
    }
    if (u.includes(':generateContent')) {
      const parts = JSON.parse(init.body).contents[0].parts;
      if (parts[0].inline_data) return Response.json({ candidates: [{ content: { parts: [{ text: '```json\n' + JSON.stringify(LISTENED) + '\n```' }] } }] });
      const story = parts[1].text.includes('The song is about');
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ takeaways: story ? ['Starts broke, ends on top', 'The real block and the real crew', 'Builds to the first big moment'] : ['Slow wide opening', 'Hard side light', 'Cuts on every bar'] }) }] } }] });
    }
    return new Response('no', { status: 404 });
  };
  return { fn, calls, youtube };
}

describe('the live song read', () => {
  it('reads JSON with or without a code fence, and keeps only what the app uses', () => {
    expect(parseJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(parseJson('nothing here')).toBeUndefined();
    const r = cleanRead(LISTENED);
    expect(r.genres).toHaveLength(3);
    expect(r.moods.map((m) => m.name)).toEqual(['aggressive', 'energetic']);
    expect(r).toMatchObject({ bpm: 79, key: 'C minor', energyLevel: 'high', voice: 'high' });
    expect(r.lyrics).toEqual([
      { start: 4, text: 'Intro line' },
      { start: 12.3, text: 'Came up from the bottom' },
    ]);
    expect(r.themes).toEqual(['Coming up from nothing', 'Loyalty to the day ones', 'Third']);
    expect(r.saysLike).toHaveLength(4);
  });

  it('hears who would be in the band, each one once, and nobody it made up', () => {
    const r = cleanRead({ ...LISTENED, band: [{ player: 'bass', plays: '  The 808,  long and heavy ' }, { player: 'theremin', plays: 'x' }, { player: 'bass', plays: 'again' }, { player: 'drums' }, null] });
    expect(r.band).toEqual([{ player: 'bass', plays: 'The 808, long and heavy' }, { player: 'drums', plays: '' }]);
    expect(cleanRead(LISTENED).band).toEqual([]);
  });

  it('names the song from the video found when the listener misremembered it', () => {
    expect(videoSongTitle('Lil Test - Real Song (Official Music Video)', 'Lil Test')).toBe('Real Song');
    expect(videoSongTitle('Real Song [4K]', 'Lil Test')).toBe('Real Song');
  });

  it('skips covers, reactions and other artists when looking for the video', () => {
    const ref = { title: 'Song', artist: 'Lil Test' };
    expect(looksLikeTheVideo({ snippet: { title: 'Lil Test - Song (Official Video)', channelTitle: 'LilTestVEVO' } }, ref)).toBe(true);
    expect(looksLikeTheVideo({ snippet: { title: 'Lil Test - Song REACTION', channelTitle: 'x' } }, ref)).toBe(false);
    expect(looksLikeTheVideo({ snippet: { title: 'Someone else - Song', channelTitle: 'y' } }, ref)).toBe(false);
  });

  it('listens, finds the first three songs with a real video, and watches them', async () => {
    const m = mockFetch();
    const sr = createSongRead({ geminiKey: 'g', youtubeKey: 'y', fetch: m.fn });
    const read = await sr.read({ audioUrl: 'https://v3.fal.media/files/song.mp3', mime: 'audio/mpeg' });
    expect(read.similar.map((s) => s.artist)).toEqual(['Artist A', 'Artist C', 'Artist D', 'Artist E', 'Artist F']);
    expect(read.similar[0]).toMatchObject({ match: 'sound', videoUrl: 'https://www.youtube.com/watch?v=ArtistA', takeaways: ['Slow wide opening', 'Hard side light', 'Cuts on every bar'] });
    // The lyrics match: songs about the same thing, watched for how they tell it.
    expect(read.similar[3]).toMatchObject({ match: 'words', why: 'From the bottom to the top', artist: 'Artist E', takeaways: ['Starts broke, ends on top', 'The real block and the real crew', 'Builds to the first big moment'] });
    expect(read.themes).toEqual(['Coming up from nothing', 'Loyalty to the day ones', 'Third']);
    expect(read.lyrics).toHaveLength(2);
    expect(read.saysLike).toBeUndefined();
    const listen = m.calls.find((c) => c.body?.contents?.[0]?.parts?.[0]?.inline_data);
    expect(listen.url).toContain('gemini-3.8-flash:generateContent');
    expect(listen.body.contents[0].parts[0].inline_data.mime_type).toBe('audio/mpeg');
    expect(m.calls.filter((c) => c.body?.contents?.[0]?.parts?.[0]?.file_data)).toHaveLength(5);
  });

  it('without a video key, names the songs without videos or takeaways', async () => {
    const m = mockFetch();
    const read = await createSongRead({ geminiKey: 'g', fetch: m.fn }).read({ audioUrl: 'https://v3.fal.media/files/song.mp3' });
    expect(read.similar.map((s) => s.match)).toEqual(['sound', 'sound', 'sound', 'words', 'words']);
    expect(read.similar.every((s) => !s.videoUrl && s.takeaways.length === 0)).toBe(true);
    expect(m.calls.some((c) => c.url.includes('youtube'))).toBe(false);
  });

  it('told to only listen, it looks for no videos and still hears the words', async () => {
    const m = mockFetch();
    const read = await createSongRead({ geminiKey: 'g', youtubeKey: 'y', fetch: m.fn }).read({ audioUrl: 'https://v3.fal.media/files/song.mp3', videos: false });
    expect(read.lyrics).toHaveLength(2);
    expect(read.themes[0]).toBe('Coming up from nothing');
    expect(m.calls.some((c) => c.url.includes('youtube'))).toBe(false);
    expect(m.calls.filter((c) => c.body?.contents?.[0]?.parts?.[0]?.file_data)).toHaveLength(0);
  });

  it('only reads songs from its own upload storage, and says when it is not set up', async () => {
    const m = mockFetch();
    await expect(createSongRead({ geminiKey: 'g', fetch: m.fn }).read({ audioUrl: 'https://evil.example.com/a.mp3' })).rejects.toThrow(/uploaded file/);
    await expect(createSongRead({ fetch: m.fn }).read({ audioUrl: 'https://v3.fal.media/a.mp3' })).rejects.toThrow(/not set up/);
    expect(createSongRead({}).caps()).toBeNull();
    expect(createSongRead({ geminiKey: 'g', youtubeKey: 'y' }).caps()).toEqual({ listen: true, videos: true });
  });
});

describe('the words of one part, up close', () => {
  const heard = { lines: [{ start: 4.02, end: 5.5, text: ' now they know my name, ' }, { start: 0.4, end: 1.9, text: '"came up from nothing"' }, { start: 99, text: 'after it' }, { start: -1, text: 'before it' }, { start: 6, end: 5, text: 'run it up' }, { start: 7, text: '...' }, { start: 'x', text: 'no time' }, null] };

  it('keeps the lines that are in it, in order, with an end only where it makes sense', () => {
    expect(cleanPart(heard, 16)).toEqual([
      { start: 0.4, end: 1.9, text: 'came up from nothing' },
      { start: 4.02, end: 5.5, text: 'now they know my name' },
      { start: 6, text: 'run it up' },
    ]);
    expect(cleanPart(undefined, 16)).toEqual([]);
    expect(cleanPart({ lines: 'none' }, 16)).toEqual([]);
  });

  it('knows how long the sound really is, whatever its header says', () => {
    expect(wavSeconds(wav(16))).toBeCloseTo(16, 2);
    for (const says of [9999, 0, 4_000_000_000]) expect(wavSeconds(wav(16, { says }))).toBeCloseTo(16, 2);
    expect(wavSeconds(new Uint8Array([1, 2, 3]))).toBeUndefined();
    expect(wavSeconds(new TextEncoder().encode('not a sound at all, just some words'))).toBeUndefined();
    // Half a minute fits, the way the app sends it.
    expect(wav(MAX_PART_SEC, { rate: 22050 }).length).toBeLessThan(MAX_PART);
  });

  it('listens quickly, and again the plain way when that is not taken', async () => {
    const asked = [];
    const answer = (config) => async (_url, init) => {
      const sent = JSON.parse(init.body);
      asked.push(sent);
      if (config && sent.generationConfig.thinkingConfig) return Response.json({ error: { message: 'no such setting' } }, { status: 400 });
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(heard) }] } }] });
    };
    const out = await createSongRead({ geminiKey: 'g', fetch: answer(false) }).part(wav(16), 16);
    expect(out.lines.map((l) => l.text)).toEqual(['came up from nothing', 'now they know my name', 'run it up']);
    expect(asked).toHaveLength(1);
    expect(asked[0].generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
    expect(asked[0].contents[0].parts[0].inline_data.mime_type).toBe('audio/wav');
    expect(asked[0].contents[0].parts[1].text).toContain('16 seconds cut out of a song');
    asked.length = 0;
    expect((await createSongRead({ geminiKey: 'g', fetch: answer(true) }).part(wav(16), 16)).lines).toHaveLength(3);
    expect(asked.at(-1).generationConfig.thinkingConfig).toBeUndefined();
  });
});

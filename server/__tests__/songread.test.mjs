import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanPart, cleanRead, createSongRead, linesFromWords, looksLikeTheVideo, MAX_PART, MAX_PART_SEC, parseJson, videoSongTitle, wavSeconds } from '../src/songread.mjs';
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

describe('the other pair of ears, when the first is busy', () => {
  /** "word@start-end", the way they come back. */
  const words = (line) =>
    line.split(' ').flatMap((w) => {
      const [text, at] = w.split('@');
      const [start, end] = at.split('-').map(Number);
      return [{ text, start, end, type: 'word' }, { text: ' ', start: end, end, type: 'spacing' }];
    });
  const heard = words('Came@0.4-0.7 up@0.7-0.9 from@0.9-1.1 nothing,@1.1-1.6 now@2.2-2.4 they@2.4-2.6 know@2.6-2.9 my@2.9-3 name.@3-3.4');

  it('puts words into lines where they breathe and where a phrase ends', () => {
    expect(linesFromWords(heard)).toEqual([
      { start: 0.4, end: 1.1, text: 'Came up from nothing' },
      { start: 2.2, end: 3, text: 'now they know my name' },
    ]);
    // A comma after a word is no place to stop, and a full stop is, breath or not.
    expect(linesFromWords(words("Yeah,@0-0.2 I@0.2-0.3 ain't@0.3-0.5 playin'.@0.5-0.9 Run@0.9-1.1 it@1.1-1.2 up@1.2-1.5")).map((l) => l.text)).toEqual(["Yeah I ain't playin'", 'Run it up']);
    // One word by itself has no last word to end on.
    expect(linesFromWords(words('Woah@1-1.4'))).toEqual([{ start: 1, text: 'Woah' }]);
  });

  it('never makes a line longer than eight words: it breaks at the biggest gap, or in the middle', () => {
    const run = Array.from({ length: 12 }, (_, i) => `w${i}@${i / 5}-${i / 5 + (i === 4 ? 0.05 : 0.18)}`).join(' ');
    expect(linesFromWords(words(run)).map((l) => l.text.split(' ').length)).toEqual([5, 7]);
    const even = Array.from({ length: 20 }, (_, i) => `w${i}@${i / 5}-${i / 5 + 0.2}`).join(' ');
    expect(linesFromWords(words(even)).map((l) => l.text.split(' ').length)).toEqual([5, 5, 5, 5]);
  });

  it("leaves out who's behind the lead, sounds, and anything without a time", () => {
    const said = [...words('Big@0-0.3 Keefing@0.3-0.8 (yeah@0.8-1 yeah)@1-1.2 again@1.2-1.5'), { text: '[music]', start: 2, end: 3, type: 'audio_event' }, { text: 'lost', type: 'word' }];
    expect(linesFromWords(said).map((l) => l.text)).toEqual(['Big Keefing again']);
    expect(linesFromWords(undefined)).toEqual([]);
  });

  const lines = (...text) => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ lines: text.map((t, i) => ({ start: i + 1, text: t })) }) }] } }] });
  const busy = () => Response.json({ error: { message: 'This model is currently experiencing high demand.' } }, { status: 503 });
  /** Who was asked, in order, and what each of them does. */
  function studio({ gemini, scribe, whisper, patienceMs = 5000, ...cfg }) {
    const asked = [];
    const fetch = async (url, init) => {
      const u = String(url);
      const who = u.includes('gemini-3.8') ? 'first' : u.includes('gemini-3.6') ? 'backup' : /3\.\d-flash-lite/.test(u) ? 'lite' : u.includes('openai') ? 'third' : 'other';
      asked.push({ who, url: u, body: who === 'third' ? init.body : JSON.parse(init.body), auth: init.headers.authorization, signal: init.signal });
      return who === 'other' ? scribe() : who === 'third' ? whisper() : gemini(who, init);
    };
    return { asked, read: createSongRead({ geminiKey: 'g', falKey: 'f', patienceMs, ...cfg, fetch }) };
  }
  const who = (s) => s.asked.map((a) => a.who);
  beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));
  afterEach(() => vi.restoreAllMocks());

  it('asks another company the moment the first says no, and stores nothing', async () => {
    const s = studio({ gemini: busy, scribe: () => Response.json({ text: '', words: heard }) });
    expect((await s.read.part(wav(16), 16)).lines).toEqual([
      { start: 0.4, end: 1.1, text: 'Came up from nothing' },
      { start: 2.2, end: 3, text: 'now they know my name' },
    ]);
    expect(who(s)).toEqual(['first', 'other']);
    const { url, body, auth } = s.asked[1];
    expect(url).toBe('https://fal.run/fal-ai/elevenlabs/speech-to-text/scribe-v2');
    expect(auth).toBe('Key f');
    expect(body).toMatchObject({ tag_audio_events: false, diarize: false });
    expect(body.audio_url).toMatch(/^data:audio\/wav;base64,UklG/);
  });

  it("doesn't wait on a slow one: whoever has the words first wins, and the other is let go", async () => {
    const forever = (_who, init) => new Promise((_, no) => init.signal.addEventListener('abort', () => no(new Error('let go'))));
    const s = studio({ gemini: forever, scribe: () => Response.json({ words: heard }), patienceMs: 20 });
    expect((await s.read.part(wav(16), 16)).lines).toHaveLength(2);
    expect(s.asked[0].signal.aborted).toBe(true);
    await new Promise((r) => setTimeout(r, 40));
    // Being let go isn't a reason to ask anybody else.
    expect(who(s)).toEqual(['first', 'other']);
  });

  it('asks nobody else when the first is quick', async () => {
    const s = studio({ gemini: () => lines('came up from nothing'), scribe: () => Response.json({ words: heard }), patienceMs: 20 });
    expect((await s.read.part(wav(16), 16)).lines).toEqual([{ start: 1, text: 'came up from nothing' }]);
    await new Promise((r) => setTimeout(r, 40));
    expect(who(s)).toEqual(['first']);
  });

  it("goes to the other one first when it didn't come out last time", async () => {
    const s = studio({ gemini: busy, scribe: () => Response.json({ words: heard }) });
    expect((await s.read.part(wav(16), 16, { again: true })).lines).toHaveLength(2);
    expect(who(s)).toEqual(['other']);
  });

  it('gets to the last one when two are down, and to a plain answer when all are', async () => {
    const down = () => Response.json({ detail: 'User is locked. Reason: Exhausted balance.' }, { status: 403 });
    const s = studio({ gemini: (w) => (w === 'backup' ? lines('run it up') : busy()), scribe: down });
    expect((await s.read.part(wav(16), 16)).lines.map((l) => l.text)).toEqual(['run it up']);
    expect(who(s)).toEqual(['first', 'other', 'lite', 'backup']);
    // Google's small ones have room when the big ones don't.
    const small = studio({ gemini: (w) => (w === 'lite' ? lines('run it up') : busy()), scribe: down });
    expect((await small.read.part(wav(16), 16)).lines).toHaveLength(1);
    expect(small.asked.at(-1).url).toContain('gemini-3.5-flash-lite');
    const none = studio({ gemini: busy, scribe: down });
    await expect(none.read.part(wav(16), 16)).rejects.toMatchObject({ status: 502, code: 'NOT_HEARD', message: expect.not.stringMatching(/model|balance|demand/i) });
    expect(who(none)).toEqual(['first', 'other', 'lite', 'backup', 'lite']);
  });

  it('has a third to ask when the second is out of money, until the day it goes', async () => {
    const down = () => Response.json({ detail: 'User is locked. Reason: Exhausted balance.' }, { status: 403 });
    const whisper = () => Response.json({ text: 'Came up', words: [{ word: 'Came', start: 0.4, end: 0.6 }, { word: 'up', start: 0.6, end: 0.9 }, { word: 'again', start: 1.6, end: 1.9 }] });
    const s = studio({ gemini: busy, scribe: down, whisper, openaiKey: 'o' });
    expect((await s.read.part(wav(16), 16)).lines).toEqual([{ start: 0.4, end: 0.6, text: 'Came up' }, { start: 1.6, text: 'again' }]);
    expect(who(s)).toEqual(['first', 'other', 'third']);
    const { url, auth, body } = s.asked[2];
    expect([url, auth]).toEqual(['https://api.openai.com/v1/audio/transcriptions', 'Bearer o']);
    expect([body.get('model'), body.get('response_format'), body.getAll('timestamp_granularities[]')]).toEqual(['whisper-1', 'verbose_json', ['word']]);
    expect(body.get('file').size).toBe(wav(16).length);
    vi.setSystemTime(new Date('2027-02-27T12:00:00Z'));
    const after = studio({ gemini: (w) => (w === 'backup' ? lines('run it up') : busy()), scribe: down, whisper, openaiKey: 'o' });
    expect((await after.read.part(wav(16), 16)).lines).toHaveLength(1);
    expect(who(after)).toEqual(['first', 'other', 'lite', 'backup']);
    vi.useRealTimers();
  });

  it("takes it that nobody's singing only when nobody hears anything", async () => {
    const s = studio({ gemini: () => lines(), scribe: () => Response.json({ words: heard }) });
    expect((await s.read.part(wav(16), 16)).lines).toHaveLength(2);
    const beat = studio({ gemini: () => lines(), scribe: () => Response.json({ words: [] }) });
    expect(await beat.read.part(wav(16), 16)).toEqual({ lines: [] });
  });

  it('works with either one set up, and says so with neither', async () => {
    const alone = studio({ gemini: (w) => (w === 'backup' ? lines('run it up') : busy()), scribe: busy, falKey: undefined });
    expect((await alone.read.part(wav(16), 16)).lines).toHaveLength(1);
    expect(who(alone)).toEqual(['first', 'lite', 'backup']);
    const other = studio({ gemini: busy, scribe: () => Response.json({ words: heard }), geminiKey: undefined });
    expect(other.read.hears()).toBe(true);
    expect((await other.read.part(wav(16), 16)).lines).toHaveLength(2);
    expect(who(other)).toEqual(['other']);
    expect(createSongRead({}).hears()).toBe(false);
    await expect(createSongRead({}).part(wav(16), 16)).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
  });
});

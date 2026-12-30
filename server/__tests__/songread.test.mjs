import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanSettled, songName } from '../src/settle.mjs';
import { cleanPart, cleanRead, createSongRead, inPart, linesFromWords, listenAll, looksLikeTheVideo, MAX_PART, MAX_PART_SEC, parseJson, videoSongTitle, wavSeconds } from '../src/songread.mjs';
import { openWav, voiceForward } from '../src/sound.mjs';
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
    // Two of them, at once.
    expect(asked).toHaveLength(2);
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
  const forever = (_who, init) => new Promise((_, no) => init.signal.addEventListener('abort', () => no(new Error('let go'))));
  /** Who was asked, in order, and what each of them does. */
  function studio({ gemini, scribe, whisper, claude, patienceMs = 5000, graceMs = 20, ...cfg }) {
    const asked = [];
    const fetch = async (url, init) => {
      const u = String(url);
      const who = u.includes('gemini-3.8') ? 'first' : u.includes('gemini-3.6') ? 'backup' : /3\.\d-flash-lite/.test(u) ? 'lite' : u.includes('openai') ? 'third' : u.includes('anthropic') ? 'settle' : 'other';
      asked.push({ who, url: u, body: who === 'third' ? init.body : JSON.parse(init.body), auth: init.headers.authorization, signal: init.signal });
      return who === 'other' ? scribe() : who === 'third' ? whisper() : who === 'settle' ? claude(init) : gemini(who, init);
    };
    return { asked, read: createSongRead({ geminiKey: 'g', falKey: 'f', patienceMs, graceMs, ...(claude ? { claude: { apiKey: 'c', fetch } } : {}), ...cfg, fetch }) };
  }
  const who = (s) => s.asked.map((a) => a.who);
  beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));
  afterEach(() => vi.restoreAllMocks());

  it('has two listen at once, from two companies: one with the voice brought forward, one with every word timed', async () => {
    const s = studio({ gemini: () => lines('came up from nothing'), scribe: () => Response.json({ text: '', words: heard }) });
    // The one that times every word is the one to go by.
    const loud = wav(16);
    loud.fill(37, 60);
    expect((await s.read.part(loud, 16, { title: 'Big Keefing.mp3' })).lines).toEqual([
      { start: 0.4, end: 1.1, text: 'Came up from nothing' },
      { start: 2.2, end: 3, text: 'now they know my name' },
    ]);
    expect(who(s)).toEqual(['first', 'other']);
    const [first, { url, body, auth }] = s.asked;
    expect(first.body.contents[0].parts[1].text).toContain('called "Big Keefing", with the voice brought forward');
    expect(url).toBe('https://fal.run/fal-ai/elevenlabs/speech-to-text/scribe-v2');
    expect(auth).toBe('Key f');
    // Nothing's stored: the sound goes along in the request. And it's told the title.
    expect(body).toMatchObject({ tag_audio_events: false, diarize: false, keyterms: ['Big Keefing'] });
    expect(body.audio_url).toMatch(/^data:audio\/wav;base64,UklG/);
    // The one it gets isn't the one with the voice brought forward.
    expect(body.audio_url.endsWith(first.body.contents[0].parts[0].inline_data.data)).toBe(false);
  });

  it('puts the next one in the place of one that says no', async () => {
    const down = () => Response.json({ detail: 'User is locked. Reason: Exhausted balance.' }, { status: 403 });
    const s = studio({ gemini: (w) => lines(w === 'first' ? 'came up from nothing' : 'came up from nothin'), scribe: down });
    const loud = wav(16);
    loud.fill(37, 60);
    expect((await s.read.part(loud, 16)).lines).toEqual([{ start: 1, text: 'came up from nothing' }]);
    expect(who(s)).toEqual(['first', 'other', 'backup']);
    // The second pair of ears gets it the way it was sent.
    expect(s.asked[2].body.contents[0].parts[1].text).not.toContain('brought forward');
  });

  it("doesn't wait long for the second: the words are on the screen while somebody's standing there", async () => {
    const s = studio({ gemini: (w, init) => (w === 'first' ? lines('came up from nothing') : forever(w, init)), scribe: () => new Promise(() => {}), patienceMs: 20 });
    expect((await s.read.part(wav(16), 16)).lines).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 40));
    // Being let go isn't a reason to ask anybody else.
    expect(who(s)).toEqual(['first', 'other']);
    expect(s.asked[0].signal.aborted).toBe(true);
  });

  it('asks somebody else as well when both are slow', async () => {
    const s = studio({ gemini: (w, init) => (w === 'backup' ? lines('run it up') : forever(w, init)), scribe: () => new Promise(() => {}), patienceMs: 20 });
    expect((await s.read.part(wav(16), 16)).lines).toHaveLength(1);
    expect(who(s).slice(0, 3)).toEqual(['first', 'other', 'backup']);
  });

  it("goes to the others first when it didn't come out last time", async () => {
    const s = studio({ gemini: () => lines('run it up'), scribe: () => Response.json({ words: heard }) });
    expect((await s.read.part(wav(16), 16, { again: true })).lines).toHaveLength(2);
    expect(who(s)).toEqual(['other', 'lite']);
  });

  it('gets to the last one when two are down, and to a plain answer when all are', async () => {
    const down = () => Response.json({ detail: 'User is locked. Reason: Exhausted balance.' }, { status: 403 });
    const s = studio({ gemini: (w) => (w === 'backup' ? lines('run it up') : busy()), scribe: down });
    expect((await s.read.part(wav(16), 16)).lines.map((l) => l.text)).toEqual(['run it up']);
    // Google's small ones have room when the big ones don't.
    const small = studio({ gemini: (w) => (w === 'lite' ? lines('run it up') : busy()), scribe: down });
    expect((await small.read.part(wav(16), 16)).lines).toHaveLength(1);
    expect(small.asked.at(-1).url).toContain('flash-lite');
    const none = studio({ gemini: busy, scribe: down });
    await expect(none.read.part(wav(16), 16)).rejects.toMatchObject({ status: 502, code: 'NOT_HEARD', message: expect.not.stringMatching(/model|balance|demand/i) });
    expect([...who(none)].sort()).toEqual(['backup', 'first', 'lite', 'lite', 'other']);
  });

  it('has a third to ask when the second is out of money, until the day it goes', async () => {
    const down = () => Response.json({ detail: 'User is locked. Reason: Exhausted balance.' }, { status: 403 });
    const whisper = () => Response.json({ text: 'Came up', words: [{ word: 'Came', start: 0.4, end: 0.6 }, { word: 'up', start: 0.6, end: 0.9 }, { word: 'again', start: 1.6, end: 1.9 }] });
    const s = studio({ gemini: busy, scribe: down, whisper, openaiKey: 'o' });
    expect((await s.read.part(wav(16), 16, { title: 'Big Keefing' })).lines).toEqual([{ start: 0.4, end: 0.6, text: 'Came up' }, { start: 1.6, text: 'again' }]);
    const { url, auth, body } = s.asked.find((a) => a.who === 'third');
    expect([url, auth]).toEqual(['https://api.openai.com/v1/audio/transcriptions', 'Bearer o']);
    expect([body.get('model'), body.get('response_format'), body.getAll('timestamp_granularities[]')]).toEqual(['whisper-1', 'verbose_json', ['word']]);
    expect(body.get('prompt')).toMatch(/^Big Keefing\. Rap lyrics/);
    expect(body.get('file').size).toBe(wav(16).length);
    vi.setSystemTime(new Date('2027-02-27T12:00:00Z'));
    const after = studio({ gemini: (w) => (w === 'backup' ? lines('run it up') : busy()), scribe: down, whisper, openaiKey: 'o' });
    expect((await after.read.part(wav(16), 16)).lines).toHaveLength(1);
    expect(who(after)).not.toContain('third');
    vi.useRealTimers();
  });

  it("takes it that nobody's singing only when nobody hears anything", async () => {
    const s = studio({ gemini: () => lines(), scribe: () => Response.json({ words: heard }) });
    expect((await s.read.part(wav(16), 16)).lines).toHaveLength(2);
    const beat = studio({ gemini: () => lines(), scribe: () => Response.json({ words: [] }), claude: () => Response.json({}, { status: 500 }) });
    expect(await beat.read.part(wav(16), 16)).toEqual({ lines: [] });
    // Nothing was heard, so there's nothing to settle.
    expect(who(beat)).not.toContain('settle');
  });

  it('works with either one set up, and says so with neither', async () => {
    const alone = studio({ gemini: (w) => (w === 'backup' ? lines('run it up') : busy()), scribe: busy, falKey: undefined });
    expect((await alone.read.part(wav(16), 16)).lines).toHaveLength(1);
    const other = studio({ gemini: busy, scribe: () => Response.json({ words: heard }), geminiKey: undefined });
    expect(other.read.hears()).toBe(true);
    expect((await other.read.part(wav(16), 16)).lines).toHaveLength(2);
    expect(who(other)).toEqual(['other']);
    expect(createSongRead({}).hears()).toBe(false);
    await expect(createSongRead({}).part(wav(16), 16)).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
  });

  it('rejects only once everybody has said no', async () => {
    const no = (why) => () => Promise.reject(new Error(why));
    await expect(listenAll([no('one'), no('two'), no('three')], { want: 2, ms: 1000 })).rejects.toThrow('three');
    await expect(listenAll([no('one'), async () => ({ lines: ['a'] })], { want: 2, ms: 1000, grace: 1000 })).resolves.toEqual([{ lines: ['a'] }]);
    // In the order they're listed, whoever's back first.
    const later = (l) => () => new Promise((r) => setTimeout(() => r({ lines: [l] }), 10));
    await expect(listenAll([later('a'), async () => ({ lines: ['b'] })], { want: 2, ms: 1000, grace: 1000 })).resolves.toEqual([{ lines: ['a'] }, { lines: ['b'] }]);
  });

  const settled = (...text) => () => Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ lines: text.map((t, i) => ({ n: i + 1, text: t })) }) }] });

  it('works out what was really said, from what both heard, the title and the rhyme', async () => {
    const s = studio({ gemini: (w) => (w === 'first' ? lines('call me a big heathen', 'sold it at the cornice door') : lines('call me a big keefin')), falKey: undefined, claude: settled('call me Big Keefing', 'sold it at the corner store.') });
    expect((await s.read.part(wav(16), 16, { title: 'Big Keefing' })).lines).toEqual([
      { start: 1, text: 'call me Big Keefing' },
      { start: 2, text: 'sold it at the corner store' },
    ]);
    const { url, body } = s.asked.at(-1);
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(body.messages[0].content).toContain('called "Big Keefing"');
    expect(body.messages[0].content).toContain('1. [1.0s] call me a big heathen');
    expect(body.messages[0].content).toContain('[1.0s] call me a big keefin');
  });

  it('keeps what was heard when nobody can settle it', async () => {
    for (const claude of [() => Response.json({ error: { message: 'overloaded' } }, { status: 529 }), () => Response.json({ stop_reason: 'refusal', content: [] }), () => new Promise((_, no) => setTimeout(() => no(new Error('late')), 5))]) {
      const s = studio({ gemini: () => lines('run it up'), falKey: undefined, claude });
      expect((await s.read.part(wav(16), 16)).lines).toEqual([{ start: 1, text: 'run it up' }]);
    }
  });

  it('gives back only the piece that goes on the screen, counted from where it starts', async () => {
    // Eight seconds of it, six seconds in: what's before and after is only there to follow along.
    const s = studio({ gemini: () => lines(...Array.from({ length: 15 }, (_, i) => `line ${i + 1}`)), falKey: undefined });
    const { lines: got } = await s.read.part(wav(16), 16, { over: { from: 6, to: 14 } });
    expect(got.map((l) => [l.start, l.text])).toEqual([6, 7, 8, 9, 10, 11, 12, 13].map((n) => [n - 6, `line ${n}`]));
    expect(s.asked[0].body.contents[0].parts[1].text).toContain('between 6 and 14 seconds');
  });
});

describe('putting the words where they go', () => {
  it('cuts a line that runs over the edge, and leaves the rest alone', () => {
    const line = { start: 9, end: 11, text: 'one two three four five' };
    expect(inPart([line], { from: 10, to: 20 })).toEqual([{ start: 0, end: 1, text: 'three four five' }]);
    expect(inPart([line], { from: 2, to: 10 })).toEqual([{ start: 7, end: 7.5, text: 'one two' }]);
    expect(inPart([line], { from: 0, to: 20 })).toEqual([line]);
    expect(inPart([line], { from: 12, to: 20 })).toEqual([]);
    // A word right on the cut is in it.
    expect(inPart([{ start: 9.95, text: 'go' }], { from: 10, to: 20 })).toEqual([{ start: 0, text: 'go' }]);
  });

  it("doesn't take an answer that wandered off", () => {
    const heard = [{ start: 0, text: 'keefin' }, { start: 1, end: 2, text: 'call me a big heathen' }, { start: 3, text: 'I swear aint no argument' }, { start: 5, text: 'yo' }];
    const say = (...text) => ({ lines: text.map((t, i) => ({ n: i + 1, text: t })) });
    expect(cleanSettled(heard, say('', '"call me Big Keefing."', "I swear ain't no arguin'", '')).map((l) => l.text)).toEqual(['call me Big Keefing', "I swear ain't no arguin'"]);
    // A whole line gone, a paragraph in place of five words, a note: that line stays the way it was heard.
    expect(cleanSettled(heard, say('keefin', '', 'I swear there is no way that anybody could ever be arguing with me about this one', '[ad-lib]')).map((l) => l.text)).toEqual(heard.map((l) => l.text));
    expect(cleanSettled(heard, { lines: [{ n: 3, text: "I swear ain't no arguin'" }, { n: 9, text: 'nowhere' }, null] }).map((l) => l.text)).toEqual(['keefin', 'call me a big heathen', "I swear ain't no arguin'", 'yo']);
    expect(cleanSettled(heard, undefined)).toEqual(heard);
  });

  it("takes the song's name out of whatever the file was called", () => {
    expect(songName('Big_Keefing_V2.mp3')).toBe('Big Keefing V2');
    expect(songName(' "Run  It"\nUp ')).toBe('Run It Up');
    for (const nothing of [undefined, '', '0142.wav', '...']) expect(songName(nothing)).toBeUndefined();
    expect(songName('x y'.repeat(60)).length).toBeLessThanOrEqual(80);
  });
});

describe('the voice brought forward', () => {
  /** A second of one tone, and how loud it still is after. */
  const tone = (hz, rate = 22050) => {
    const file = wav(1, { rate });
    const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
    const { from } = openWav(file);
    for (let i = 0; i < rate; i++) view.setInt16(from + i * 2, Math.sin((2 * Math.PI * hz * i) / rate) * 3000, true);
    return file;
  };
  /** Two tones at once: how much louder the second one is than the first, before and after. */
  const loud = (file, hz) => {
    const { from, rate } = openWav(file);
    const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
    let re = 0;
    let im = 0;
    for (let i = 4000; i < rate; i++) {
      const v = view.getInt16(from + i * 2, true);
      re += v * Math.cos((2 * Math.PI * hz * i) / rate);
      im += v * Math.sin((2 * Math.PI * hz * i) / rate);
    }
    return Math.hypot(re, im);
  };

  it('takes the 808 out from under it and keeps every second', () => {
    const both = tone(50);
    const voice = tone(2000);
    const [a, b] = [both, voice].map((f) => new DataView(f.buffer, f.byteOffset, f.byteLength));
    const { from, rate } = openWav(both);
    for (let i = 0; i < rate; i++) a.setInt16(from + i * 2, a.getInt16(from + i * 2, true) + b.getInt16(from + i * 2, true), true);
    const out = voiceForward(both);
    expect(openWav(out).seconds).toBeCloseTo(1, 3);
    expect(openWav(out).rate).toBe(rate);
    expect(loud(both, 2000) / loud(both, 50)).toBeCloseTo(1, 1);
    expect(loud(out, 2000) / loud(out, 50)).toBeGreaterThan(20);
  });

  it("leaves alone what it can't work on", () => {
    const words = new TextEncoder().encode('not a sound at all, just some words');
    expect(voiceForward(words)).toBe(words);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanSettled, songName } from '../src/settle.mjs';
import { cleanPart, cleanRead, createSongRead, inPart, linesFromWords, listenAll, looksLikeTheVideo, MAX_PART, MAX_PART_SEC, parseJson, phrases, unrushed, videoSongTitle, wavSeconds } from '../src/songread.mjs';
import { openWav, voiceForward } from '../src/sound.mjs';
import { hearing } from './hearing.mjs';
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
  it("is heard on fal, where there's no line, and by Google's own free one when that says no", async () => {
    const calls = [];
    const QUOTA = { error: { message: 'You exceeded your current quota, please check your plan and billing details. limit: 20' } };
    const EMPTY = { detail: 'User is locked. Reason: Exhausted balance.' };
    const make = ({ fal, google, ...cfg }) =>
      createSongRead({
        geminiKey: 'g',
        falKey: 'f',
        ...cfg,
        fetch: async (url, init) => {
          const u = String(url);
          calls.push({ url: u, body: init?.body ? JSON.parse(init.body) : undefined, key: init?.headers?.authorization });
          if (u.startsWith('https://v3.fal.media/')) return new Response(new Uint8Array(2000), { headers: { 'content-type': 'audio/mpeg' } });
          if (u.includes('generativelanguage')) return google(init);
          if (u === 'https://fal.run/openrouter/router/audio') return fal(init);
          return new Response('no', { status: 404 });
        },
      });
    const song = { audioUrl: 'https://v3.fal.media/files/song.mp3', videos: false, title: 'Big Keefing' };
    const there = () => Response.json({ output: '```json\n' + JSON.stringify(LISTENED) + '\n```', usage: { cost: 0.01 } });
    const here = () => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ ...LISTENED, bpm: 140 }) }] } }] });
    const said = (body, status) => () => Response.json(body, { status });
    expect(await make({ fal: there, google: said(QUOTA, 429) }).read(song)).toMatchObject({ bpm: 79, key: 'C minor' });
    const asked = calls.find((c) => c.url.includes('openrouter'));
    expect(asked).toMatchObject({ key: 'Key f', body: { model: 'google/gemini-3.8-flash' } });
    expect(asked.body.audio_url).toMatch(/^data:audio\/mpeg;base64,/);
    expect(asked.body.prompt).toMatch(/called "Big Keefing"/);
    expect(calls.some((c) => c.url.includes('generativelanguage'))).toBe(false);
    // Empty, or taking too long: Google's own is asked, and it's the same read.
    expect((await make({ fal: said(EMPTY, 403), google: here }).read(song)).bpm).toBe(140);
    expect((await make({ fal: (init) => new Promise((_, no) => init.signal.addEventListener('abort', () => no(new Error('let go')))), google: here, hedgeMs: 10 }).read(song)).bpm).toBe(140);
    // No account there at all, and it's how it always was.
    expect((await make({ fal: there, google: here, falKey: undefined }).read(song)).bpm).toBe(140);
    // Nobody can: it says so, in words about the song and not about anybody's plan.
    await expect(make({ fal: said(EMPTY, 403), google: said(QUOTA, 429) }).read(song)).rejects.toThrow();
  });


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

  it("goes over a whole song's words like a hook's: right, and when they're said", async () => {
    const asked = [];
    const HEARD = { ' came': [250], ' up': [254, 502], ' from': [258], ' nothing': [262], ' run': [494], ' it': [498] };
    const fetch = async (url, init) => {
      const u = String(url);
      const body = JSON.parse(init.body);
      asked.push(u.includes('anthropic') ? 'settle' : u.includes('transcribe') ? 'speech' : 'first');
      if (u.includes('transcribe')) return Response.json({ candidates: [{ content: { parts: [{ text: 'Came up from nothing. Run it up.' }] } }] });
      if (u.includes('anthropic')) return Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ lines: [{ n: 1, text: body.messages[0].content.includes('Came up from nothing') ? 'came up from nothing' : '?' }, { n: 2, text: 'run it up' }] }) }] });
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ ...LISTENED, lyrics: [{ start: 2, text: 'gave up from nothing' }, { start: 4, text: 'run it up' }] }) }] } }] });
    };
    const read = (sounds) => createSongRead({ geminiKey: 'g', claude: { apiKey: 'c', fetch }, sounds, fetch }).read({ bytes: wav(30), mime: 'audio/wav', title: 'Run It Up', videos: false });
    expect((await read(async () => hearing(750, HEARD))).lyrics).toEqual([
      { start: 10, end: 10.48, text: 'came up from nothing', at: [10, 10.16, 10.32, 10.48] },
      { start: 19.76, end: 20.08, text: 'run it up', at: [19.76, 19.92, 20.08] },
    ]);
    expect(asked.sort()).toEqual(['first', 'settle', 'speech']);
    // Can't be listened to here, or it's some other song's words: the way they were heard.
    const heard = [{ start: 2, text: 'gave up from nothing' }, { start: 4, text: 'run it up' }];
    expect((await read(async () => undefined)).lyrics).toEqual(heard);
    const loud = hearing(750, {});
    for (let t = 0; t < 750; t++) loud.heard[(t + 1) * loud.sounds.length - 1] = -4;
    expect((await read(async () => loud)).lyrics).toEqual(heard);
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
      // The one that only writes down speech answers in words.
      if (sent.generationConfig.audioTranscriptionConfig) return Response.json({ candidates: [{ content: { parts: [{ text: 'Came up.' }] } }] });
      if (config && sent.generationConfig.thinkingConfig) return Response.json({ error: { message: 'no such setting' } }, { status: 400 });
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(heard) }] } }] });
    };
    const sounds = async () => undefined;
    const out = await createSongRead({ geminiKey: 'g', sounds, fetch: answer(false) }).part(wav(16), 16);
    expect(out.lines.map((l) => l.text)).toEqual(['came up from nothing', 'now they know my name', 'run it up']);
    // Three quick ones at once. The sound can't say when any of it is said here, so then one that can.
    expect(asked.map((a) => !!a.generationConfig.audioTranscriptionConfig)).toEqual([true, true, true, false]);
    expect(asked[3].generationConfig.thinkingConfig).toEqual({ thinkingLevel: 'low' });
    expect(asked[3].contents[0].parts[0].inline_data.mime_type).toBe('audio/wav');
    expect(asked[3].contents[0].parts[1].text).toContain('16 seconds cut out of a song');
    asked.length = 0;
    expect((await createSongRead({ geminiKey: 'g', sounds, fetch: answer(true) }).part(wav(16), 16)).lines).toHaveLength(3);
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
  const said = (text) => Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
  const busy = () => Response.json({ error: { message: 'This model is currently experiencing high demand.' } }, { status: 503 });
  const forever = (_who, init) => new Promise((_, no) => init.signal.addEventListener('abort', () => no(new Error('let go'))));
  /** Who was asked, in order, and what each of them does. */
  function studio({ gemini, scribe, speech = () => busy(), whisper, claude, onFal = () => busy(), patienceMs = 5000, graceMs = 20, ...cfg }) {
    const asked = [];
    const paid = [];
    const fetch = async (url, init) => {
      const u = String(url);
      if (u.includes('openrouter/router/audio')) {
        paid.push({ body: JSON.parse(init.body), signal: init.signal });
        return onFal(JSON.parse(init.body), init);
      }
      const who = u.includes('transcribe') ? 'speech' : u.includes('gemini-3.8') ? 'first' : u.includes('gemini-3.6') ? 'backup' : /3\.\d-flash-lite/.test(u) ? 'lite' : u.includes('openai') ? 'third' : u.includes('anthropic') ? 'settle' : 'other';
      asked.push({ who, url: u, body: who === 'third' ? init.body : JSON.parse(init.body), auth: init.headers.authorization, signal: init.signal });
      return who === 'speech' ? speech(init) : who === 'other' ? scribe() : who === 'third' ? whisper() : who === 'settle' ? claude(init) : gemini(who, init);
    };
    return { asked, paid, read: createSongRead({ geminiKey: 'g', falKey: 'f', patienceMs, graceMs, sounds: async () => undefined, ...(claude ? { claude: { apiKey: 'c', fetch } } : {}), ...cfg, fetch }) };
  }
  const who = (s) => s.asked.map((a) => a.who);
  beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));
  afterEach(() => vi.restoreAllMocks());

  const sentTo = (a) => Buffer.from(a.body.contents[0].parts[0].inline_data.data, 'base64');
  const rate = (a) => sentTo(a).readUInt32LE(24);

  it('has the one that writes down speech listen three times at once, at three speeds, and the one that times every word come along', async () => {
    const s = studio({ gemini: () => lines('came up from nothing'), speech: () => said('Came up from nothing.'), scribe: () => Response.json({ text: '', words: heard }) });
    const loud = wav(16);
    loud.fill(37, 60);
    // The one that times every word is the one to go by, where the sound can't say.
    expect((await s.read.part(loud, 16, { title: 'Big Keefing.mp3' })).lines).toEqual([
      { start: 0.4, end: 1.1, text: 'Came up from nothing' },
      { start: 2.2, end: 3, text: 'now they know my name' },
    ]);
    // Nobody else gets asked: these are back in a second or two.
    expect(who(s).sort()).toEqual(['other', 'speech', 'speech', 'speech']);
    const [speech, quick, slow] = s.asked.filter((a) => a.who === 'speech');
    const normal = Buffer.from(loud).readUInt32LE(24);
    expect([speech, quick, slow].map(rate)).toEqual([normal, Math.round(normal * 1.06), Math.round(normal * 0.88)]);
    expect(sentTo(quick).subarray(44)).toEqual(sentTo(speech).subarray(44));
    // Google's one for speech gets the sound, what to listen out for, and nothing to do.
    expect(speech.url).toContain('models/gemini-3.5-transcribe:generateContent');
    expect(speech.body.contents[0].parts).toHaveLength(1);
    const listFor = (a) => a.body.generationConfig.audioTranscriptionConfig.customVocabulary;
    expect(speech.body.generationConfig.audioTranscriptionConfig).toMatchObject({ mode: 'VERBATIM', customVocabulary: expect.arrayContaining(['Big Keefing', 'Keefing', 'finna', 'Harley']) });
    // Short ones that sound like plain words made it hear them everywhere.
    for (const w of ["gon'", "I'ma"]) expect(listFor(speech)).not.toContain(w);
    // The slow one gets every word songs are made of. A thousand's the most it takes.
    expect(listFor(slow)).toEqual(expect.arrayContaining(['Keefing', 'guns', 'gnarly']));
    expect(listFor(slow).length).toBeLessThanOrEqual(1000);
    const { url, body, auth } = s.asked.find((a) => a.who === 'other');
    expect(url).toBe('https://fal.run/fal-ai/elevenlabs/speech-to-text/scribe-v2');
    expect(auth).toBe('Key f');
    // Nothing's stored: the sound goes along in the request. And it's told the title.
    expect(body).toMatchObject({ tag_audio_events: false, diarize: false, keyterms: ['Big Keefing'] });
    expect(body.audio_url).toMatch(/^data:audio\/wav;base64,UklG/);
  });

  it("asks the ones that follow the song on fal first, where there's no line, and Google's own when that's slow or says no", async () => {
    const heardThere = (text) => Response.json({ output: JSON.stringify({ lines: [{ start: 1, text }] }), usage: { cost: 0.002 } });
    const s = studio({ gemini: () => lines('nobody asked'), scribe: busy, onFal: () => heardThere('run it up') });
    expect((await s.read.part(wav(16), 16, { title: 'Big Keefing' })).lines).toEqual([{ start: 1, text: 'run it up' }]);
    expect(who(s).filter((w) => w === 'first' || w === 'backup')).toEqual([]);
    expect(s.paid.map((p) => p.body.model).slice(0, 2)).toEqual(['google/gemini-3.8-flash', 'google/gemini-3.6-flash']);
    expect(s.paid[0].body.prompt).toContain('called "Big Keefing"');
    // Slow there: Google's own comes in beside it, and whoever's still at it after that is let go.
    const slow = studio({ gemini: () => lines('from the free one'), scribe: busy, onFal: (_body, init) => forever('', init), hedgeMs: 10 });
    expect((await slow.read.part(wav(16), 16)).lines).toEqual([{ start: 1, text: 'from the free one' }]);
    expect(slow.paid[0].signal.aborted).toBe(true);
    // Nothing on that account: it isn't even tried.
    const dry = studio({ gemini: () => lines('from the free one'), scribe: busy, onFal: () => heardThere('no'), dry: () => true });
    expect((await dry.read.part(wav(16), 16)).lines).toEqual([{ start: 1, text: 'from the free one' }]);
    expect(dry.paid).toHaveLength(0);
  });

  it('puts the next one in the place of one that says no', async () => {
    const down = () => Response.json({ detail: 'User is locked. Reason: Exhausted balance.' }, { status: 403 });
    // Three a minute is all it takes on the free plan: the ones that follow the song take over.
    const s = studio({ gemini: (w) => lines(w === 'first' ? 'came up from nothing' : 'came up from nothin'), scribe: down });
    const loud = wav(16);
    loud.fill(37, 60);
    expect((await s.read.part(loud, 16, { title: 'Big Keefing.mp3' })).lines).toEqual([{ start: 1, text: 'came up from nothing' }]);
    expect(who(s).filter((w) => w !== 'other').slice(0, 5)).toEqual(['speech', 'speech', 'speech', 'first', 'backup']);
    // The first of them gets it with the voice brought forward, and the next the way it was sent.
    const [first, backup] = ['first', 'backup'].map((w) => s.asked.find((a) => a.who === w));
    expect(first.body.contents[0].parts[1].text).toContain('called "Big Keefing", with the voice brought forward');
    expect(sentTo(first)).not.toEqual(Buffer.from(loud));
    expect(backup.body.contents[0].parts[1].text).not.toContain('brought forward');
    expect(sentTo(backup)).toEqual(Buffer.from(loud));
  });

  it("doesn't wait long for the others: the words are on the screen while somebody's standing there", async () => {
    let n = 0;
    const s = studio({ gemini: forever, speech: () => (n++ ? new Promise(() => {}) : said('Came up from nothing.')), scribe: () => new Promise(() => {}), sounds: async () => hearing(100, { ' came': [10], ' up': [14], ' from': [18], ' nothing': [22] }) });
    expect((await s.read.part(wav(4), 4)).lines).toMatchObject([{ start: 0.4, text: 'Came up from nothing' }]);
    const asked = who(s);
    await new Promise((r) => setTimeout(r, 40));
    // Being let go isn't a reason to ask anybody else.
    expect(who(s)).toEqual(asked);
    expect(s.asked.filter((a) => a.who === 'speech').every((a) => a.signal.aborted)).toBe(true);
  });

  it('asks somebody else as well when all of them are slow', async () => {
    const s = studio({ gemini: (w, init) => (w === 'backup' ? lines('run it up') : forever(w, init)), speech: () => new Promise(() => {}), scribe: () => new Promise(() => {}), patienceMs: 20 });
    expect((await s.read.part(wav(16), 16)).lines).toHaveLength(1);
    expect(who(s).filter((w) => w !== 'other').slice(0, 5)).toEqual(['speech', 'speech', 'speech', 'first', 'backup']);
  });

  it("goes to the others first when it didn't come out last time", async () => {
    const s = studio({ gemini: () => lines('run it up'), speech: () => said('Run it up.'), scribe: () => Response.json({ words: heard }) });
    expect((await s.read.part(wav(16), 16, { again: true })).lines).toHaveLength(2);
    // The ones that follow the song are asked on fal first, so they get to Google's own a moment later.
    expect(who(s).filter((w) => w !== 'other').sort()).toEqual(['first', 'lite', 'speech']);
    expect(s.paid[0].body.model).toContain('flash-lite');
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
    expect([...who(none)].sort()).toEqual(['backup', 'first', 'lite', 'lite', 'other', 'speech', 'speech', 'speech']);
  });

  it('says what everybody made of it when whoever is working on it asks, and never who they are', async () => {
    const down = () => Response.json({ detail: 'User is locked. Reason: Exhausted balance.' }, { status: 403 });
    const s = studio({ gemini: (w) => (w === 'first' ? lines('run it up') : busy()), speech: () => Response.json({ error: { message: 'Quota exceeded for metric: per_day, limit: 20, model: gemini-3.5-transcribe' } }, { status: 429 }), scribe: down });
    expect(await s.read.part(wav(16), 16)).toEqual({ lines: [{ start: 1, text: 'run it up' }] });
    const { why } = await s.read.part(wav(16), 16, { why: true });
    expect(why.notes).toEqual(expect.arrayContaining([{ by: 'first', ms: expect.any(Number), heard: ['run it up'] }, { by: 'quick', ms: expect.any(Number), failed: '429, limit: 20' }, { by: 'other', ms: expect.any(Number), failed: '403' }]));
    expect(JSON.stringify(why)).not.toMatch(/gemini|fal|quota|balance/i);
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

  it('goes by everybody when nobody can settle it: turned down, or not there at all', async () => {
    const sounds = async () => hearing(150, { ' try': [25], ' me': [30], ' guns': [35], ' spark': [41], ing: [44] });
    const way = (init) => ({ 1: 'Try me gone sparking.', 1.06: 'Try me guns sparking.', 0.88: 'Try me gun sparking.' })[Math.round((Buffer.from(JSON.parse(init.body).contents[0].parts[0].inline_data.data, 'base64').readUInt32LE(24) / Buffer.from(wav(6)).readUInt32LE(24)) * 100) / 100];
    for (const claude of [() => Response.json({ error: { message: 'invalid x-api-key' } }, { status: 401 }), () => Response.json({ stop_reason: 'refusal', content: [] })]) {
      const s = studio({ gemini: busy, speech: (init) => said(way(init)), falKey: undefined, sounds, claude });
      // What it was before is there to go back to.
      expect((await s.read.part(wav(6), 6)).lines).toMatchObject([{ text: 'Try me guns sparking', or: expect.arrayContaining(['Try me gone sparking']) }]);
    }
    // Somebody was there: it's what they say, and the ways it was heard are there as well.
    const fine = studio({ gemini: busy, speech: (init) => said(way(init)), falKey: undefined, sounds, claude: settled('Try me, guns sparking!') });
    expect((await fine.read.part(wav(6), 6)).lines).toMatchObject([{ text: 'Try me, guns sparking!', or: expect.arrayContaining(['Try me gone sparking']) }]);
  });

  it('goes by the sound: whose words fit it best, when each one is said, and no line that is not in there', async () => {
    // "Came up from nothing" a second in, "run it up" at three.
    const sounds = async () => hearing(150, { ' came': [25], ' up': [29, 83], ' from': [33], ' nothing': [37], ' run': [75], ' it': [79] });
    // Two of them heard it right, and nobody says when. The other one heard something else.
    let n = 0;
    const s = studio({ gemini: busy, speech: () => said(n++ === 1 ? 'Gave a puff of something. Run it up!' : 'Came up from nothing. Run it up!'), falKey: undefined, sounds, claude: settled('Came up from nothing', 'burn every single one of them') });
    expect((await s.read.part(wav(6), 6)).lines).toEqual([
      { start: 1, end: 1.48, text: 'Came up from nothing', at: [1, 1.16, 1.32, 1.48] },
      { start: 3, end: 3.32, text: 'run it up', at: [3, 3.16, 3.32] },
    ].map((l) => ({ ...l, text: expect.stringMatching(new RegExp(`^${l.text}$`, 'i')) })));
    // Whoever settles it sees what everybody heard, side by side.
    expect(s.asked.at(-1).body.messages[0].content).toMatch(/1\. \[1\.0s\] Came up from nothing\n2\. \[3\.0s\] Run it up[\s\S]+gave a puff of something/i);
    // What two of them heard the same is in there once.
    expect(s.asked.at(-1).body.messages[0].content.match(/Came up from nothing/g)).toHaveLength(1);
  });

  it('gives back only the piece that goes on the screen, counted from where it starts', async () => {
    // Eight seconds of it, six seconds in: what's before and after is only there to follow along.
    const s = studio({ gemini: () => lines(...Array.from({ length: 15 }, (_, i) => `line ${i + 1}`)), falKey: undefined });
    const { lines: got } = await s.read.part(wav(16), 16, { over: { from: 6, to: 14 } });
    expect(got.map((l) => [l.start, l.text])).toEqual([6, 7, 8, 9, 10, 11, 12, 13].map((n) => [n - 6, `line ${n}`]));
    expect(s.asked.find((a) => a.who === 'first').body.contents[0].parts[1].text).toContain('between 6 and 14 seconds');
  });
});

describe('putting the words where they go', () => {
  it('leaves off the start of a sentence that goes on after the cut, and the other ways to hear half a line', () => {
    const line = (text, start, or) => {
      const at = text.split(' ').map((_, i) => Math.round((start + i * 0.2) * 100) / 100);
      return { start, end: at.at(-1), text, at, till: at.map((t) => t + 0.15), ...(or ? { or } : {}) };
    };
    const lines = [line('i swear I had a army', 6, ['i swear I had an army']), line('and little', 9.4), line("bitch don't judge me", 9.85)];
    expect(inPart(lines, { from: 5, to: 9.8 }).map((l) => [l.text, l.or])).toEqual([['i swear I had a army', ['i swear I had an army']]]);
    // Said by itself, it's a line.
    expect(inPart(lines.slice(0, 2), { from: 5, to: 9.8 }).map((l) => l.text)).toEqual(['i swear I had a army', 'and little']);
    // Cut in the middle, there's no telling which half another way to hear it is of.
    expect(inPart(lines, { from: 6.3, to: 9.8 })[0]).toEqual({ start: 0.1, end: 0.7, text: 'I had a army', at: [0.1, 0.3, 0.5, 0.7] });
  });

  it('puts words with no times in phrases, evenly', () => {
    expect(phrases("Call me Big Keefin. Call me big chief\nI might cop a Harley, picture me gnarly", 10).map((l) => l.text)).toEqual(['Call me Big Keefin.', 'Call me big chief.', 'I might cop a Harley,', 'picture me gnarly.']);
    const [a, b] = phrases('one two, three four', 4);
    expect([a, b]).toEqual([{ start: 0, end: 1, text: 'one two,' }, { start: 2, end: 3, text: 'three four.' }]);
    expect(phrases('', 4)).toEqual([]);
    expect(phrases(undefined, 4)).toEqual([]);
  });

  it('spreads out lines nobody could have said that fast', () => {
    // What really came back once: a whole hook in the first five seconds.
    const rushed = Array.from({ length: 8 }, (_, i) => ({ start: i * 0.6, text: 'I swear there ain’t no arguing with me' }));
    const out = unrushed(rushed, 16);
    expect(out.map((l) => l.start)).toEqual([0, 2, 4, 6, 8, 10, 12, 14]);
    const fine = rushed.map((l, i) => ({ ...l, start: i * 1.6 }));
    expect(unrushed(fine, 16)).toBe(fine);
    expect(unrushed(rushed.slice(0, 1), 16)).toHaveLength(1);
  });

  it('keeps the time of every word, and leaves off the end of a line that started before', () => {
    const line = { start: 9.2, end: 10.8, text: 'one two three four five', at: [9.2, 9.6, 10, 10.5, 10.8] };
    expect(inPart([line], { from: 9.98, to: 20 })).toEqual([{ start: 0.02, end: 0.82, text: 'three four five', at: [0.02, 0.52, 0.82] }]);
    expect(inPart([line], { from: 10.4, to: 20 })).toEqual([]);
    expect(inPart([line], { from: 5, to: 9.7 })).toEqual([]);
    // Three words of it, all gone in half a second: nobody reads that either. At the other end they stay up.
    const quick = { start: 9.2, end: 10.4, text: 'one two three four five six', at: [9.2, 9.5, 9.8, 10.1, 10.25, 10.4] };
    expect(inPart([quick], { from: 10, to: 20 })).toEqual([]);
    expect(inPart([quick], { from: 5, to: 9.95 })).toHaveLength(1);
    // Two words out of three are most of it.
    expect(inPart([{ start: 1, text: 'run it up', at: [1, 1.5, 2] }], { from: 1.25, to: 9 })).toHaveLength(1);
  });

  it('cuts a line that runs over the edge, and leaves the rest alone', () => {
    const line = { start: 9, end: 11, text: 'one two three four five' };
    expect(inPart([line], { from: 10, to: 20 })).toEqual([{ start: 0, end: 1, text: 'three four five' }]);
    expect(inPart([line], { from: 2, to: 10.4 })).toEqual([{ start: 7, end: 8, text: 'one two three' }]);
    expect(inPart([line], { from: 0, to: 20 })).toEqual([line]);
    expect(inPart([line], { from: 12, to: 20 })).toEqual([]);
    // A word right on the cut is in it.
    expect(inPart([{ start: 9.95, text: 'go' }], { from: 10, to: 20 })).toEqual([{ start: 0, text: 'go' }]);
  });

  it("doesn't take an answer that wandered off", () => {
    const heard = [{ start: 0, text: 'keefin' }, { start: 1, end: 2, text: 'call me a big heathen' }, { start: 3, text: 'I swear aint no argument' }, { start: 5, text: 'yo' }];
    const say = (...text) => ({ lines: text.map((t, i) => ({ n: i + 1, text: t })) });
    expect(cleanSettled(heard, say('', '"call me Big Keefing."', "I swear ain't no arguin'", ''))).toEqual([undefined, 'call me Big Keefing', "I swear ain't no arguin'", undefined]);
    // A whole line gone, a paragraph in place of five words, a note: that line stays the way it was heard.
    expect(cleanSettled(heard, say('keefin', '', 'I swear there is no way that anybody could ever be arguing with me about this one', '[ad-lib]'))).toEqual(heard.map((l) => l.text));
    expect(cleanSettled(heard, { lines: [{ n: 3, text: "I swear ain't no arguin'" }, { n: 9, text: 'nowhere' }, null] })).toEqual(['keefin', 'call me a big heathen', "I swear ain't no arguin'", 'yo']);
    expect(cleanSettled(heard, undefined)).toEqual(heard.map((l) => l.text));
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

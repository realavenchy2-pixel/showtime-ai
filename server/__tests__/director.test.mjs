import { describe, expect, it } from 'vitest';

import { createApp, plainWords } from '../src/app.mjs';
import { createAvatar, PERSONALITIES } from '../src/avatar.mjs';
import { cleanCommands, direct, imageBlocks, review, scout, talk } from '../src/claude.mjs';

/** A fake provider: answers from a route table and remembers every call. */
function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, init = {}) => {
    const u = String(url);
    const method = (init.method ?? 'GET').toUpperCase();
    let body;
    try {
      body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    } catch {
      body = init.body;
    }
    calls.push({ url: u, method, headers: init.headers ?? {}, body });
    for (const [key, answer] of Object.entries(routes)) {
      const [m, pattern] = key.split(' ');
      if (m === method && u.includes(pattern)) {
        const out = typeof answer === 'function' ? answer({ url: u, body }) : answer;
        const status = out?.__status ?? 200;
        const payload = out?.__status ? out.body : out;
        return new Response(typeof payload === 'string' ? payload : JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } });
      }
    }
    return new Response(JSON.stringify({ message: 'not found' }), { status: 404 });
  };
  fn.calls = calls;
  return fn;
}

// Structured outputs: the answer is JSON in a text block. These models reject forced tool use.
const jsonAnswer = (out) => ({ content: [{ type: 'text', text: JSON.stringify(out) }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } });
const JPEG = 'data:image/jpeg;base64,' + btoa('jpeg-bytes');

describe('the director sees', () => {
  it('turns frames into image blocks and drops anything else', () => {
    const blocks = imageBlocks([JPEG, { mime: 'image/png', data: btoa('png') }, 'data:text/plain;base64,aGk=', { mime: 'image/gif', data: 'R0lG' }, { mime: 'image/jpeg', data: 'not base64!' }, 42], 10);
    expect(blocks).toEqual([
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: btoa('jpeg-bytes') } },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: btoa('png') } },
    ]);
    expect(imageBlocks([JPEG, JPEG, JPEG], 2)).toHaveLength(2);
  });

  it('scouts the walkaround with the smart model and the frames in order', async () => {
    const fetch = fakeFetch({
      'POST /v1/messages': jsonAnswer({
        spots: [
          { name: ' Basement ', what: 'Low ceiling, concrete walls', light: 'One lamp on the left' },
          { name: 'Backyard', what: 'Wood fence, open sky', use: 'The balloon scene: phone low, sky behind you' },
          { name: '', what: 'nothing' },
        ],
        pitch: 'Basement for verse one. Backyard for the hook. Then I send you to Paris.',
      }),
    });
    const out = await scout({ apiKey: 'ak', fetch }, { project: { title: 'Windy City', backgrounds: 'new' }, images: [JPEG, JPEG], said: 'this my basement' });
    expect(out.spots).toEqual([
      { name: 'Basement', what: 'Low ceiling, concrete walls', light: 'One lamp on the left' },
      { name: 'Backyard', what: 'Wood fence, open sky', use: 'The balloon scene: phone low, sky behind you' },
    ]);
    expect(out.pitch).toContain('Paris');
    const sent = fetch.calls[0].body;
    expect(sent.model).toBe('claude-opus-5-6');
    // Never forced tool use (a 400 on these models): the shape comes from structured outputs.
    expect(sent.tool_choice).toBeUndefined();
    expect(sent.tools).toBeUndefined();
    expect(sent.output_config.format.type).toBe('json_schema');
    expect(sent.output_config.format.schema.additionalProperties).toBe(false);
    expect(fetch.calls[0].headers['anthropic-version']).toBe('2026-10-21');
    expect(sent.messages[0].content.filter((b) => b.type === 'image')).toHaveLength(2);
    expect(sent.messages[0].content.at(-1).text).toContain('this my basement');
    await expect(scout({ apiKey: 'ak', fetch }, { project: {}, images: [] })).rejects.toThrow('no frames');
  });

  it('reviews a take: keep or again, with a note, never judging sound', async () => {
    const fetch = fakeFetch({ 'POST /v1/messages': jsonAnswer({ verdict: 'again', note: 'Take 2, step back two feet, your head is cut off.' }) });
    const out = await review({ apiKey: 'ak', smartModel: 'claude-fable-5-2', fetch }, { project: {}, take: { n: 2, scene: 1, seconds: 15, plan: { framing: 'medium' } }, images: [JPEG] });
    expect(out).toMatchObject({ verdict: 'again', note: 'Take 2, step back two feet, your head is cut off.' });
    const sent = fetch.calls[0].body;
    // Take checks run on the quick model at low effort, not the smart one.
    expect(sent.model).toBe('claude-sonnet-5-6');
    expect(sent.output_config.effort).toBe('low');
    const brief = sent.messages[0].content.at(-1).text;
    expect(brief).toContain('take 2 of scene 1');
    expect(brief).toContain('never judge lip sync');
    // No clear verdict leaves the take unreviewed: never a silent keep.
    const odd = fakeFetch({ 'POST /v1/messages': jsonAnswer({ verdict: 'maybe', note: 'Fine.' }) });
    expect(await review({ apiKey: 'ak', fetch: odd }, { project: {}, take: {}, images: [JPEG] })).toMatchObject({ verdict: null, note: '' });
    // Capitalized enums still count, and the frame the note is about comes back.
    const keep = fakeFetch({ 'POST /v1/messages': jsonAnswer({ verdict: 'Keep', note: 'Take 1 works.', frame: 1 }) });
    expect(await review({ apiKey: 'ak', fetch: keep }, { project: {}, take: {}, images: [JPEG] })).toMatchObject({ verdict: 'keep', frame: 1 });
    // A refusal or a cut-off answer is no verdict either.
    const refused = fakeFetch({ 'POST /v1/messages': { content: [], stop_reason: 'refusal' } });
    expect((await review({ apiKey: 'ak', fetch: refused }, { project: {}, take: {}, images: [JPEG] })).verdict).toBeNull();
  });

  it('speaks when it is face to face, and plans with the smart model', async () => {
    const fetch = fakeFetch({ 'POST /v1/messages': jsonAnswer({ reply: 'Bet.', commands: [] }) });
    await direct({ apiKey: 'ak', fetch }, { project: {}, text: 'yo', voice: true });
    expect(fetch.calls[0].body.model).toBe('claude-sonnet-5-6');
    expect(fetch.calls[0].body.messages[0].content).toContain('talking out loud');
    await direct({ apiKey: 'ak', fetch }, { project: {}, text: 'basement then paris', task: 'plan', voice: true });
    expect(fetch.calls[1].body.model).toBe('claude-opus-5-6');
    expect(fetch.calls[1].body.messages[0].content).not.toContain('talking out loud');
    expect(fetch.calls[1].body.output_config.effort).toBe('medium');
    // The system prompt is cached: the same long text on every call.
    expect(fetch.calls[0].body.system[0].cache_control).toEqual({ type: 'ephemeral' });
  });

  it('runs all four tasks without forced tools, and says when nothing usable came back', async () => {
    const answers = [jsonAnswer({ reply: 'On it.', commands: [{ type: 'setFxPack', pack: 'drill' }, { type: 'nope' }] })];
    const fetch = fakeFetch({ 'POST /v1/messages': () => answers.shift() ?? jsonAnswer({ reply: 'Again.', commands: [] }) });
    const chat = await direct({ apiKey: 'ak', fetch }, { project: {}, text: 'make it drill' });
    expect(chat).toMatchObject({ reply: 'On it.', commands: [{ type: 'setFxPack', pack: 'drill' }] });
    expect(chat.degraded).toBeUndefined();
    for (const call of fetch.calls) expect(call.body.tool_choice).toBeUndefined();
    // Cut off twice: one retry with more room, then a degraded answer with no commands.
    const cut = fakeFetch({ 'POST /v1/messages': { content: [{ type: 'text', text: '{"reply":"Lay' }], stop_reason: 'max_tokens' } });
    const out = await direct({ apiKey: 'ak', fetch: cut }, { project: {}, text: 'yo', task: 'plan' });
    expect(out).toMatchObject({ reply: '', commands: [], degraded: true });
    expect(cut.calls).toHaveLength(2);
    expect(cut.calls[1].body.max_tokens).toBe(cut.calls[0].body.max_tokens * 2);
    // Not JSON at all: degraded, nothing applied.
    const junk = fakeFetch({ 'POST /v1/messages': { content: [{ type: 'text', text: 'Sure thing!' }], stop_reason: 'end_turn' } });
    expect(await direct({ apiKey: 'ak', fetch: junk }, { project: {}, text: 'yo' })).toMatchObject({ degraded: true, commands: [] });
    // The walkaround with nothing usable asks to walk again.
    await expect(scout({ apiKey: 'ak', fetch: junk }, { project: {}, images: [JPEG] })).rejects.toThrow('Walk me around');
  });

  it('keeps a real spot only as a custom place, and the stage line only on switched scenes', () => {
    expect(
      cleanCommands([
        { type: 'setLook', section: 'Scene 1', location: 'custom', prompt: 'Your basement.', real: true, spot: ' Basement ', stage: 'ignored' },
        { type: 'setLook', section: 'Scene 2', location: 'custom', prompt: 'Paris at night.', spot: 'Backyard', staging: ' Phone low, sky behind you. ' },
        { type: 'setLook', section: 'Scene 3', location: 'beach', real: true },
      ]),
    ).toEqual([
      { type: 'setLook', section: 'Scene 1', location: 'custom', prompt: 'Your basement.', real: true, spot: 'Basement' },
      { type: 'setLook', section: 'Scene 2', location: 'custom', prompt: 'Paris at night.', spot: 'Backyard', stage: 'Phone low, sky behind you.' },
      { type: 'setLook', section: 'Scene 3', location: 'beach' },
    ]);
  });
});

describe('the director on a call', () => {
  /** Claude's streamed answer: words in the pieces given, then a tool call if there is one. */
  const streamed = (pieces, commands, extra = []) => {
    const events = [
      { type: 'message_start', message: { id: 'm1' } },
      { type: 'content_block_start', index: 0, content_block: { type: 'thinking' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'hm, ' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } },
      ...pieces.map((text) => ({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text } })),
      { type: 'content_block_stop', index: 1 },
      ...(commands
        ? [
            { type: 'content_block_start', index: 2, content_block: { type: 'tool_use', id: 't1', name: 'change_video', input: {} } },
            // The arguments come in broken pieces, as they really do.
            ...JSON.stringify({ commands }).match(/.{1,9}/gs).map((partial_json) => ({ type: 'content_block_delta', index: 2, delta: { type: 'input_json_delta', partial_json } })),
            { type: 'content_block_stop', index: 2 },
          ]
        : []),
      ...extra,
      { type: 'message_delta', delta: { stop_reason: commands ? 'tool_use' : 'end_turn' } },
      { type: 'message_stop' },
    ];
    return events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
  };
  const listen = async (turn) => {
    const said = [];
    let end;
    for await (const x of turn) {
      if (x.text !== undefined) said.push(x.text);
      else end = x;
    }
    return { said, end };
  };

  it('starts talking before it is done, in pieces that never split a word, a cue or a name', async () => {
    const fetch = fakeFetch({ 'POST /v1/messages': streamed(['[surpr', 'ised] Wait, hold', ' on. Is that a wat', 'er heater behind you? [laught', 'er] Move it, ', 'or we call it the co-star.'], [{ type: 'setShot', scene: 1, framing: 'close', why: 'Your face sells it.' }, { type: 'nope' }]) });
    const { said, end } = await listen(talk({ apiKey: 'ak', fetch }, { project: { title: 'Windy City' }, text: 'this my basement', cues: true }));
    expect(said.length).toBeGreaterThan(2);
    expect(said.join('')).toBe('[surprised] Wait, hold on. Is that a water heater behind you? [laughter] Move it, or we call it the co-star.');
    for (const piece of said) expect((piece.match(/\[/g) ?? []).length).toBe((piece.match(/\]/g) ?? []).length);
    expect(end).toEqual({ commands: [{ type: 'setShot', scene: 1, framing: 'close', why: 'Your face sells it.' }] });
    const sent = fetch.calls[0].body;
    expect(sent).toMatchObject({ model: 'claude-sonnet-5-6', stream: true, output_config: { effort: 'low' } });
    expect(sent.tool_choice).toBeUndefined();
    expect(sent.tools[0].name).toBe('change_video');
  });

  it('knows who it is, sees the camera, hears the call so far, and never says a line the same way twice', async () => {
    const fetch = fakeFetch({ 'POST /v1/messages': streamed(['Run it back.']) });
    const ask = async (input) => {
      await listen(talk({ apiKey: 'ak', fetch }, { project: { title: 'x' }, ...input }));
      return fetch.calls.at(-1).body.messages[0].content;
    };
    const full = await ask({ text: 'say that again', persona: { name: 'Dre', brief: 'Dry, hard to impress.' }, cues: true, image: JPEG, history: [{ from: 'user', text: 'how was it' }, { from: 'director', text: 'Clean.' }], tone: 'unfiltered' });
    expect(full[0].type).toBe('image');
    const text = full.at(-1).text;
    expect(text).toContain('Your name is Dre. Dry, hard to impress.');
    expect(text).toContain('Artist: how was it\nYou: Clean.');
    expect(text).toContain('Never repeat a line word for word');
    expect(text).toContain('[laughter] is a real laugh');
    expect(text).toContain('The picture is what their camera shows you');
    expect(text).toContain('Roast the take, not the human');
    expect(text).toContain('The artist says: say that again');
    // No camera, no cues: it isn't told it can see, and it never writes brackets.
    const plain = (await ask({ text: 'yo' })).at(-1).text;
    expect(plain).not.toContain('The picture is what');
    expect(plain).toContain('Never write words in square brackets.');
    expect(plain).toContain('Keep the language clean.');
    expect((await ask({ kind: 'open' })).at(-1).text).toContain('The call just connected');
    expect(fetch.calls.at(-1).body.tools).toHaveLength(1);
    expect((await ask({ kind: 'nudge' })).at(-1).text).toContain('quiet for a while');
  });

  it('tells them what just happened in its own words, and changes nothing while it does', async () => {
    const fetch = fakeFetch({ 'POST /v1/messages': streamed(['Scene two, run it back.']) });
    const ask = async (input) => {
      await listen(talk({ apiKey: 'ak', fetch }, input));
      return fetch.calls.at(-1).body;
    };
    const event = await ask({ project: {}, kind: 'event', text: 'Take 2 of scene 2: step back two feet.' });
    expect(event.messages[0].content.at(-1).text).toContain('Take 2 of scene 2: step back two feet.');
    expect(event.messages[0].content.at(-1).text).toContain('in your words');
    expect(event.tools).toBeUndefined();
    expect((await ask({ project: {}, kind: 'bye', text: "that's the time we had" })).messages[0].content.at(-1).text).toContain("that's the time we had");
    // Being cut off is part of the conversation it remembers.
    const after = await ask({ project: {}, text: 'nah listen', history: [{ from: 'director', text: 'So what I want is a wide', cut: true }] });
    expect(after.messages[0].content.at(-1).text).toContain('You: So what I want is a wide ... (they cut you off here)');
    // Before the first video there's nothing to change, only a song to ask about.
    const lounge = await ask({ kind: 'open' });
    expect(lounge.tools).toBeUndefined();
    expect(lounge.messages[0].content.at(-1).text).toContain("There's no video started yet");
  });

  it('can run on a faster voice with no thinking, says so when it had nothing to say, and passes real errors up', async () => {
    const fetch = fakeFetch({ 'POST /v1/messages': streamed([], [{ type: 'wrapShoot' }]) });
    const { said, end } = await listen(talk({ apiKey: 'ak', voiceModel: 'claude-haiku-5-5', fetch }, { project: {}, text: 'done' }));
    expect(said).toEqual([]);
    expect(end).toEqual({ commands: [{ type: 'wrapShoot' }], silent: true });
    expect(fetch.calls[0].body).toMatchObject({ model: 'claude-haiku-5-5', thinking: { type: 'disabled' } });
    expect(fetch.calls[0].body.output_config).toBeUndefined();
    const down = fakeFetch({ 'POST /v1/messages': { __status: 529, body: { error: { type: 'overloaded_error', message: 'Overloaded' } } } });
    await expect(listen(talk({ apiKey: 'ak', fetch: down }, { project: {}, text: 'yo' }))).rejects.toThrow('Overloaded');
    const dropped = fakeFetch({ 'POST /v1/messages': streamed(['Aight so '], undefined, [{ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }]) });
    await expect(listen(talk({ apiKey: 'ak', fetch: dropped }, { project: {}, text: 'yo' }))).rejects.toThrow('Overloaded');
  });
});

describe("the director's face", () => {
  const persona = (id, name, opts = {}) => ({
    id,
    name,
    isDefaultPersona: !!opts.stock,
    avatar: { id: `av-${id}`, displayName: name, portraitImageUrl: `https://lab.anam.ai/${id}.jpg`, idleVideoUrl: `https://cdn.example/${id}.mp4`, renderStyle: opts.style ?? 'realistic', availableVersions: opts.versions ?? ['cara-4', 'cara-4.1-express'] },
    voice: { id: `vo-${id}`, provider: 'ELEVENLABS', providerModelId: opts.voiceModel ?? 'eleven_v4_turbo', sampleUrl: `https://cdn.example/${id}.mp3` },
  });

  it('casts the owner’s realistic personas first, never cartoons, and hides who makes them', async () => {
    const fetch = fakeFetch({
      'GET /v1/personas?': { data: [persona('stock1', 'Cara', { stock: true }), persona('mine', 'Dre'), persona('toon', 'Toon', { style: 'animated_3d' }), { id: 'novoice', name: 'Mute', avatar: { id: 'a' } }] },
    });
    const avatar = createAvatar({ apiKey: 'an', fetch });
    const cast = await avatar.cast();
    // Each one comes with what they're like, so the picker is a choice between people.
    expect(cast).toEqual([
      { id: 'mine', name: 'Dre', style: PERSONALITIES[0].label, line: PERSONALITIES[0].line, image: 'https://lab.anam.ai/mine.jpg', video: 'https://cdn.example/mine.mp4', sample: 'https://cdn.example/mine.mp3' },
      { id: 'stock1', name: 'Cara', style: PERSONALITIES[1].label, line: PERSONALITIES[1].line, image: 'https://lab.anam.ai/stock1.jpg', video: 'https://cdn.example/stock1.mp4', sample: 'https://cdn.example/stock1.mp3' },
    ]);
    expect(fetch.calls[0].headers.authorization).toBe('Bearer an');
    // Cached: the second look costs no call.
    await avatar.cast();
    expect(fetch.calls).toHaveLength(1);
  });

  it('opens a session with its own brain off, on the newest Cara 4 the face can run', async () => {
    const fetch = fakeFetch({
      'GET /v1/personas?': { data: [persona('mine', 'Dre')] },
      'POST /v1/auth/session-token': { sessionToken: 'jwt-123' },
    });
    const out = await createAvatar({ apiKey: 'an', fetch }).session({ castId: 'mine', minutes: 999 });
    expect(out).toEqual({ sessionToken: 'jwt-123', castId: 'mine', name: 'Dre', expressive: true, seconds: 3600 });
    expect(fetch.calls.at(-1).body).toMatchObject({
      maxSessions: 3,
      // Calls aren't recorded or kept on the other side.
      sessionOptions: { dataRetention: { recording: false, transcripts: false } },
      personaConfig: {
        name: 'Dre',
        avatarId: 'av-mine',
        voiceId: 'vo-mine',
        llmId: 'CUSTOMER_CLIENT_V1',
        avatarModel: 'cara-4.1-express',
        skipGreeting: true,
        maxSessionLengthSeconds: 3600,
        directorNotes: { presetStyle: PERSONALITIES[0].style, expressivity: PERSONALITIES[0].expressivity },
        voiceGenerationOptions: { stability: PERSONALITIES[0].steady },
        // Never prompts the artist on its own: that line would come from a brain that's off.
        voiceDetectionOptions: { silenceBeforeSkipTurnSeconds: 0 },
      },
    });
  });

  it('sends no acting notes to a face that would read them out loud, and says it nicely when every line is busy', async () => {
    const old = fakeFetch({
      'GET /v1/personas?': { data: [persona('old', 'Ray', { versions: ['cara-3'], voiceModel: 'eleven_flash_v2_5' })] },
      'POST /v1/auth/session-token': { sessionToken: 'jwt' },
    });
    const out = await createAvatar({ apiKey: 'an', fetch: old }).session({ castId: 'old' });
    expect(out.expressive).toBe(false);
    expect(old.calls.at(-1).body.personaConfig.directorNotes).toBeUndefined();
    expect(old.calls.at(-1).body.personaConfig.voiceGenerationOptions).toBeUndefined();
    for (const status of [429, 402]) {
      const busy = fakeFetch({
        'GET /v1/personas?': { data: [persona('mine', 'Dre')] },
        'POST /v1/auth/session-token': { __status: status, body: { message: 'Concurrency limit reached for your plan' } },
      });
      await expect(createAvatar({ apiKey: 'an', fetch: busy }).session({})).rejects.toMatchObject({ status: 429, code: 'DIRECTOR_BUSY', message: expect.stringContaining('another set') });
    }
  });

  it('takes a hand-picked cast from DIRECTOR_CAST', async () => {
    const fetch = fakeFetch({
      'GET /v1/avatars/av-9': { id: 'av-9', displayName: 'Nine', portraitImageUrl: 'https://lab.anam.ai/9.jpg', availableVersions: ['cara-4'] },
      'GET /v1/voices/el-voice': { id: 'el-voice', provider: 'ELEVENLABS', providerModelId: 'eleven_v4_turbo', sampleUrl: 'https://cdn.example/el.mp3' },
      'POST /v1/auth/session-token': { sessionToken: 'jwt-9' },
    });
    const avatar = createAvatar({ apiKey: 'an', cast: JSON.stringify([{ name: 'Nia', avatarId: 'av-9', voiceId: 'el-voice', personality: 'blunt' }]), fetch });
    const blunt = PERSONALITIES.find((x) => x.id === 'blunt');
    expect(await avatar.cast()).toEqual([{ id: 'cast-1', name: 'Nia', style: blunt.label, line: blunt.line, image: 'https://lab.anam.ai/9.jpg', sample: 'https://cdn.example/el.mp3' }]);
    expect(await avatar.persona('cast-1')).toEqual({ name: 'Nia', brief: blunt.brief });
    // A custom director brings their own way of talking.
    const own = createAvatar({ apiKey: 'an', cast: JSON.stringify([{ name: 'Big Tone', avatarId: 'av-9', voiceId: 'v', brief: 'You call everybody champ.', line: 'South Side, all day.' }]), fetch });
    expect(await own.cast()).toMatchObject([{ name: 'Big Tone', line: 'South Side, all day.' }]);
    expect((await own.persona('cast-1')).brief).toBe('You call everybody champ.');
    await avatar.session({});
    expect(fetch.calls.at(-1).body.personaConfig).toMatchObject({ avatarId: 'av-9', voiceId: 'el-voice', avatarModel: 'cara-4' });
    await expect(createAvatar({ apiKey: 'an', cast: '{nope', fetch }).cast()).rejects.toThrow('DIRECTOR_CAST');
  });
});

describe('the studio server, for the director', () => {
  const env = { ANTHROPIC_API_KEY: 'ak', ANAM_API_KEY: 'an', SHOWTIME_APP_KEY: 'door' };
  const req = (app, path, body) =>
    app(new Request(`https://studio.test${path}`, body === undefined ? { headers: { 'x-showtime-key': 'door' } } : { method: 'POST', headers: { 'content-type': 'application/json', 'x-showtime-key': 'door' }, body: JSON.stringify(body) }));

  it('routes the walkaround, the take check, the cast and the call, and never names a provider', async () => {
    const fetch = fakeFetch({
      'POST /v1/messages': ({ body }) =>
        body.output_config.format.schema.required.includes('spots')
          ? jsonAnswer({ spots: [{ name: 'Basement', what: 'Dark' }], pitch: 'Claude thinks the basement works. Muse Video 2 does the b-roll.' })
          : jsonAnswer({ verdict: 'keep', note: 'Take 1 is a keeper.' }),
      'GET /v1/personas?': { data: [{ id: 'p1', name: 'Dre', avatar: { id: 'a1', renderStyle: 'realistic' }, voice: { id: 'v1' } }] },
      'POST /v1/auth/session-token': { sessionToken: 'jwt' },
    });
    const app = createApp(env, { fetch });
    const caps = await (await req(app, '/v1/capabilities')).json();
    expect(caps.director).toMatchObject({ eyes: true, face: true });
    const scouted = await (await req(app, '/v1/director/scout', { project: {}, images: [JPEG] })).json();
    expect(scouted.spots).toEqual([{ name: 'Basement', what: 'Dark' }]);
    expect(scouted.pitch).not.toMatch(/claude|muse/i);
    expect(await (await req(app, '/v1/director/review', { project: {}, take: { n: 1 }, images: [JPEG] })).json()).toEqual({ verdict: 'keep', note: 'Take 1 is a keeper.' });
    expect(await (await req(app, '/v1/director/cast')).json()).toEqual({ cast: [{ id: 'p1', name: 'Dre', style: PERSONALITIES[0].label, line: PERSONALITIES[0].line }] });
    expect(await (await req(app, '/v1/director/call', { castId: 'p1' })).json()).toMatchObject({ sessionToken: 'jwt', name: 'Dre' });
  });

  it('shows the lineup to anyone, but only talks to people who are in', async () => {
    const fetch = fakeFetch({ 'GET /v1/personas?': { data: [{ id: 'p1', name: 'Dre', avatar: { id: 'a1', renderStyle: 'realistic' }, voice: { id: 'v1' } }] } });
    const app = createApp(env, { fetch });
    const cast = await app(new Request('https://studio.test/v1/director/cast'));
    expect(cast.status).toBe(200);
    expect((await cast.json()).cast).toHaveLength(1);
    for (const path of ['/v1/director/call', '/v1/director/live', '/v1/director/call/end']) expect((await app(new Request(`https://studio.test${path}`, { method: 'POST', body: '{}' }))).status).toBe(401);
    // No faces set up, or their service is down: an empty lineup, never an error on the front page.
    expect(await (await createApp({ SHOWTIME_APP_KEY: 'door' }, { fetch })(new Request('https://studio.test/v1/director/cast'))).json()).toEqual({ cast: [] });
    const down = createApp(env, { fetch: fakeFetch({ 'GET /v1/personas?': { __status: 500, body: {} } }) });
    expect(await (await down(new Request('https://studio.test/v1/director/cast'))).json()).toEqual({ cast: [] });
  });

  it('streams a call line by line, as the director on screen, and never names a provider', async () => {
    const sse = (text) =>
      [{ type: 'content_block_start', content_block: { type: 'text' } }, { type: 'content_block_delta', delta: { type: 'text_delta', text } }, { type: 'content_block_stop' }, { type: 'message_delta', delta: { stop_reason: 'end_turn' } }]
        .map((e) => `data: ${JSON.stringify(e)}\n\n`)
        .join('');
    const fetch = fakeFetch({
      'POST /v1/messages': sse('I run on Claude, but call me Dre. Which room are we in?'),
      'GET /v1/personas?': { data: [{ id: 'p1', name: 'Dre', avatar: { id: 'a1', renderStyle: 'realistic' }, voice: { id: 'v1' } }] },
    });
    const app = createApp(env, { fetch });
    const res = await req(app, '/v1/director/live', { project: {}, text: 'who are you', castId: 'p1', cues: true, image: JPEG });
    expect(res.headers.get('content-type')).toContain('ndjson');
    const lines = (await res.text()).trim().split('\n').map((l) => JSON.parse(l));
    expect(lines.filter((l) => l.text).map((l) => l.text).join('')).toBe('I run on the director, but call me Dre. Which room are we in?');
    expect(lines.at(-2)).toEqual({ commands: [] });
    expect(lines.at(-1)).toEqual({ end: true });
    expect(fetch.calls.find((c) => c.url.includes('/v1/messages')).body.messages[0].content.at(-1).text).toContain('Your name is Dre.');
    // A refusal before the first word is a plain error the app can handle, not a broken stream.
    const down = createApp(env, { fetch: fakeFetch({ 'POST /v1/messages': { __status: 429, body: { error: { type: 'rate_limit_error', message: 'Claude is over its rate limit' } } } }) });
    const bad = await req(down, '/v1/director/live', { project: {}, text: 'yo' });
    expect(bad.status).toBe(429);
    expect((await bad.json()).error.message).not.toMatch(/claude/i);
  });

  it('says so when the face is not set up', async () => {
    const app = createApp({ ANTHROPIC_API_KEY: 'ak', SHOWTIME_APP_KEY: 'door' }, { fetch: fakeFetch({}) });
    const res = await req(app, '/v1/director/call', {});
    expect(res.status).toBe(501);
    expect((await (await req(app, '/v1/capabilities')).json()).director.face).toBe(false);
  });

  it('paints option 1 on one image model and option 2 on the other', async () => {
    const PNG = btoa('png-bytes');
    const routes = {
      'POST api.openai.com/v1/images/generations': { data: [{ b64_json: PNG }] },
      'POST generativelanguage.googleapis.com/v1beta/interactions': { steps: [{ content: [{ type: 'image', mime_type: 'image/png', data: PNG }] }] },
      'POST /v1/uploads': { id: 'u1', upload_url: 'https://s3.amazonaws.com/put', beeble_uri: 'beeble://uploads/u1/reference' },
      'PUT s3.amazonaws.com/put': { ok: true },
    };
    const keys = { BEEBLE_API_KEY: 'bk', SWITCH: 'on', OPENAI_API_KEY: 'ok', GEMINI_API_KEY: 'gk', SHOWTIME_APP_KEY: 'door' };
    const painter = (fetch) => fetch.calls.find((c) => /images\/generations|interactions/.test(c.url)).url;
    const one = fakeFetch(routes);
    await req(createApp(keys, { fetch: one }), '/v1/references', { prompt: 'A rooftop', aspect: '16:9', option: 1 });
    expect(painter(one)).toContain('interactions');
    const two = fakeFetch(routes);
    await req(createApp(keys, { fetch: two }), '/v1/references', { prompt: 'A rooftop', aspect: '16:9', option: 2, retry: true });
    expect(painter(two)).toContain('openai');
  });

  it('keeps the new providers out of what the artist reads', () => {
    expect(plainWords('Anam session failed; ElevenLabs voice busy; cara-4.1-express down; Muse Video 2 queue full')).toBe('the director session failed; the voice busy; the director down; the render service queue full');
  });
});

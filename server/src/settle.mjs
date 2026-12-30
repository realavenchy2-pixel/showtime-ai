// What was really said. Whoever listens to a bar over a loud beat gets the sound of it right and some of the words
// wrong: a Harley comes back as a holly. Somebody who knows how rap goes can hear what it has to be, from the rhyme,
// the title and what people say in a song like that. Claude reads what was heard and says which words they are. It never
// hears the song, so where it can't tell, what was heard stays.

import { alikeBrief } from './alike.mjs';
import { callJson, DEFAULT_SMART_MODEL } from './claude.mjs';
import { unstarred } from './unstar.mjs';

export const SETTLE = `You work out what an artist really said in their own song, for the words on the screen of their music video. Somebody wrote the bars down by ear over a loud beat. They got the sound right and some of the words wrong.

You get the title when there is one, every line as it was heard, sometimes what somebody else heard in the same place, and words out of songs that sound like one that was heard. Those are only there to remind you: most lines have none of them in it.

- The sound is the evidence. The real words sound like what was written down: the same vowels, consonants close to it, about as many syllables. Say it to yourself.
- Bars close together rhyme, in rap often on the vowel alone, and often for four or five lines running. Find the rhyme most of the lines share, then look at the ones that break it: that is usually where it was heard wrong.
- It has to mean something a person would say in this song. Cars, brands, jewelry, money, places, people and slang are likelier than a strange everyday phrase. A line that makes no sense was heard wrong. Read it with the bars around it: one often sets up what the next one says, or answers it, and every word in it should be doing something. A little word that's only there because it had to be something ("got", "gone", "gon'") can be the end or the start of a bigger one.
- The title is usually said in the hook, often more than once, and can be heard as something different every time. Spell it the way the title does. Version notes in it ("V2", "final", "prod.") are not part of it, and a title that is only a file name means nothing.
- Two people hearing the same place differently is a clue: what fits both of them is likely it.
- Keep how they talk: "I'ma", "tryna", "finna", "ain't", "arguin'". Cursing stays. Never clean it up, and never put in a curse or a slur nobody heard.
- Already makes sense, fits the rhyme and sounds right? Leave it exactly as it is. Can't settle it? Keep what was heard.
- A scrap of a line that was cut off, at the very start or the very end: give it no text.

Answer with the same line numbers, all of them, in order. No punctuation at the end of a line, no brackets, no notes.

Example. Heard: 1 "sold my first pack at the cornice door", 2 "mama on the cow she was prayin for more", 3 "now I'm in a rate with the suicide doors". It rhymes on store, more, doors. Answer: 1 "sold my first pack at the corner store", 2 "mama on the couch she was prayin' for more", 3 "now I'm in a Wraith with the suicide doors".`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['lines'],
  properties: {
    lines: {
      type: 'array',
      items: { type: 'object', additionalProperties: false, required: ['n', 'text'], properties: { n: { type: 'integer' }, text: { type: 'string' } } },
    },
  },
};

/** How long it gets. The words as they were heard are there already, so nobody waits on it for long. */
const SETTLE_MS = 15_000;

/** The song's name out of whatever the file was called. Undefined when there's nothing in it that's a name. */
export function songName(title) {
  const name = String(title ?? '')
    .replace(/\.(mp3|wav|m4a|aac|flac|ogg|aiff?)$/i, '')
    .replace(/[\u0000-\u001f"“”<>{}]+/g, ' ')
    .replace(/_+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return /\p{L}{2}/u.test(name) ? name : undefined;
}

/** For somebody who can listen to it as well: the same job, and what else every line could be. The sound picks from it. */
const AGAIN = (seconds, name) => `This is ${seconds} seconds of a song${name ? ` called "${name}"` : ''}, with the voice brought forward. Somebody wrote down what the lead vocal says, for the words on the screen of the artist's own music video. They got the sound of it right and some of the words wrong. Listen to it again, a line at a time, and write what's really said.

- Every line gets "text", what it really says, and "or", up to three other things it could be saying there that sound nearly the same, the likeliest first. Different words, not another spelling. A line that's heard wrong usually has one wrong word in it: put the real one in one of these even when you're not sure.
- The sound decides: the same vowels, consonants close to it, as many syllables.
- Bars close together rhyme, in rap often on the vowel alone, for four or five lines running. The line that breaks the rhyme is usually the one that was heard wrong.
- It has to mean something a person would say in this song. Cars, brands, jewelry, guns, money, places, people and slang are likelier than a strange everyday phrase. A little word that's only there because it had to be something ("got", "gone", "gon'") is often a real one that sounds like it.
- The same line written twice in a row is often two lines that sound alike, and the second one answers the first.
- The title is usually said in the hook: spell it the way the title does. "V2", "final" and "prod." aren't part of it.
- There's a list of words out of songs that sound like ones that were heard. Listen for them, and only use one you can hear.
- Keep how they talk: "tryna", "finna", "ain't", "arguin'". Cursing stays, never starred out. Never put in a curse or a slur nobody says.

Answer only with JSON: {"lines": [{"n": number, "text": string, "or": [string]}]}, with the same line numbers, all of them, in order. No punctuation at the end of a line, no brackets.`;

const heardAs = (lines) => lines.map((l, i) => `${i + 1}. [${l.start.toFixed(1)}s] ${l.text}`).join('\n');
const count = (text) => text.split(' ').filter(Boolean).length;

/** The brief: what was heard, a line a line, and what somebody else made of it. */
export function settleBrief(lines, others, name) {
  return [
    name ? `The song is called "${name}".` : 'Nobody said what the song is called.',
    `What was heard:\n${heardAs(lines)}`,
    ...others.map((o) => `What somebody else heard in the same part, with lines of their own:\n${o.map((l) => `[${l.start.toFixed(1)}s] ${l.text}`).join('\n')}`),
    alikeBrief(lines, name),
  ]
    .filter(Boolean)
    .join('\n\n');
}

/**
 * What every line came to, in order, or nothing for a scrap that's gone. An answer that wandered off (a line missing,
 * or one that can't be the same few syllables) is no answer: that line stays the way it was heard.
 * @param {{ text: string }[]} lines
 * @returns {(string | undefined)[]}
 */
export function cleanSettled(lines, out) {
  const said = new Map((Array.isArray(out?.lines) ? out.lines : []).filter((l) => Number.isInteger(l?.n) && typeof l.text === 'string').map((l) => [l.n, l.text]));
  return lines.map((line, i) => {
    if (!said.has(i + 1)) return line.text;
    const text = unstarred(said.get(i + 1)).replace(/\s+/g, ' ').replace(/^[\s"“”]+|[\s"“”,.;:]+$/g, '').slice(0, 100);
    const [was, is] = [count(line.text), count(text)];
    // Nothing left of it is only right for a scrap at one of the ends.
    if (!is) return was <= 3 && (i === 0 || i === lines.length - 1) ? undefined : line.text;
    return is > was * 2 + 2 || is * 3 < was || /[[\]{}]/.test(text) ? line.text : text;
  });
}

/** The brief for somebody who's going to listen to it again. */
export const againBrief = (lines, others, name, seconds) => `${AGAIN(seconds, name)}\n\n${settleBrief(lines, others.filter((o) => o.length), name)}`;

/**
 * What they made of it, as hearings: what every line really says, and then the other things it could be, one hearing for
 * each. A line they had nothing else for is the way it was. Undefined when there's nothing in it.
 */
export function cleanAgain(lines, out) {
  const all = Array.isArray(out?.lines) ? out.lines.filter((l) => l && Number.isInteger(l.n)) : [];
  if (!all.length) return undefined;
  const nth = (k) => cleanSettled(lines, { lines: all.map((l) => ({ n: l.n, text: k ? (Array.isArray(l.or) ? l.or : [])[k - 1] : l.text })) }).map((text, i) => ({ ...lines[i], text: text ?? lines[i].text }));
  return [0, 1, 2, 3].map(nth).filter((hearing, k) => !k || hearing.some((l, i) => l.text !== lines[i].text));
}

/**
 * What each of the lines really says, in order, undefined for a scrap that's better left off. Nothing at all when nobody
 * was there to say.
 * @param {{ apiKey: string, fetch?: typeof fetch, base?: string, wordsModel?: string }} claude
 * @param {{ start: number, end?: number, text: string }[]} lines
 * @param {{ start: number, text: string }[][]} others
 */
export async function settle(claude, lines, others, name, ms = SETTLE_MS) {
  if (!claude?.apiKey || !lines.length) return undefined;
  const doFetch = claude.fetch ?? fetch;
  try {
    const { out } = await callJson(
      { ...claude, fetch: (url, init) => doFetch(url, { ...init, signal: AbortSignal.timeout(ms) }) },
      { model: claude.wordsModel || DEFAULT_SMART_MODEL, system: SETTLE, content: settleBrief(lines, others.filter((o) => o.length), name), schema: SCHEMA, maxTokens: 4000 + lines.length * 80, effort: 'medium' },
    );
    // Turned down, or cut off: that's nobody having been there.
    return Array.isArray(out?.lines) && out.lines.some((l) => Number.isInteger(l?.n)) ? cleanSettled(lines, out) : undefined;
  } catch (err) {
    console.error('songread: settling the words failed', err instanceof Error ? err.message : err);
    return undefined;
  }
}

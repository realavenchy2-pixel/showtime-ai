// Some of the ones that listen won't spell a curse out: it comes back with stars in it. That's them being polite, not
// what the artist said, and it's the artist's own words going on the artist's own video. So the word goes back in. A
// star's as good as a letter for telling how long it was, and there are only so many words anybody does that to.

/** What gets starred, the likeliest in a song first. */
const WORDS = (
  'nigga niggas fuck fuckin fucking fucked fucks fucker fuckers motherfucker motherfuckers motherfuckin motherfucking muthafucka muthafuckas ' +
  'mothafucka mothafuckas shit shits shitty shittin shitted bullshit bitch bitches bitchin pussy pussies dick dicks ass asses asshole assholes ' +
  'dumbass badass jackass hoe hoes whore whores damn damned goddamn cock cocks cunt cunts tits titties cum slut sluts bastard bastards kill killed killin killer'
).split(' ');

const MASKED = /[\p{L}*'’]*\*[\p{L}*'’]*/gu;
/** "f--k": the same thing done with lines. Only between letters, and only when it comes out to a word. */
const LINED = /(?<![\p{L}-])\p{L}{1,3}[-–_]{2,}\p{L}{1,4}(?![\p{L}-])/gu;

/** "b-tch": and with one line, where it stands for one letter. */
const DASHED = /(?<![\p{L}-])\p{L}{1,3}-\p{L}{2,8}(?![\p{L}-])/gu;

function word(token, exactly) {
  const [, core, rest] = /^(.*?)(['’](?:s|d|ll|re|ve|m)?)?$/su.exec(token);
  // *Like this* is somebody leaning on a word, not hiding it.
  const leaned = /^\*+([\p{L}'’]{2,})\*+$/u.exec(core);
  if (leaned) return leaned[1] + (rest ?? '');
  if (!/\p{L}/u.test(core)) return undefined;
  const like = new RegExp(`^${core.toLowerCase().replace(/['’]/g, '').replace(/\*+/g, '[a-z]+')}$`);
  const off = (w) => Math.abs(w.length - core.length);
  let is = WORDS.filter((w) => like.test(w) && !(exactly && off(w))).sort((a, b) => off(a) - off(b))[0];
  // However that one was going to end, this is how it goes in a song.
  if (!is && !exactly && /^n\*/i.test(core)) is = /s$/i.test(core) ? 'niggas' : 'nigga';
  if (!is) return undefined;
  const shown = core.replace(/[^\p{L}]/gu, '');
  if (shown.length > 1 && shown === shown.toUpperCase()) is = is.toUpperCase();
  else if (/^\p{Lu}/u.test(core)) is = is[0].toUpperCase() + is.slice(1);
  return is + (rest ?? '');
}

/** What was heard, with nothing starred out. A word there's no telling is left out: stars on a video say less than a gap. */
export function unstarred(text) {
  return String(text ?? '')
    .replace(MASKED, (token) => word(token) ?? '')
    .replace(LINED, (token) => word(token.replace(/[-–_]/g, '*'), true) ?? token)
    .replace(DASHED, (token) => word(token.replace('-', '*'), true) ?? token);
}

/** What somebody in the back says, and "[music]", isn't the lead. */
export const leadOnly = (text) => String(text ?? '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ');

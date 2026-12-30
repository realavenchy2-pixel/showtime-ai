// Words that sound alike. Whoever listens to a bar gets the sound of it and puts down the plainest word that has it:
// a Harley comes back as a holly, guns as gone. Whoever settles what was really said does a lot better picking the word
// off a short list than thinking of it. So this knows how words are said (server/models/said.txt, made by
// scripts/make-said.py out of the CMU Pronouncing Dictionary) and which ones songs are made of.

import { readFileSync } from 'node:fs';

/** What songs are made of: rap first, because that's who's here, and then everybody else. */
const SONGS = `
gun guns gunner glock glocks nine forty forties draco dracos uzi ruger rifle rifles shotgun pistol pistols revolver clip clips mag mags shell shells bullet bullets trigger beam beams scope pole poles tool tools stick sticks strap straps strapped heat burner burners switch switches chopper choppers choppa blicky ammo holster vest
harley ferrari ferraris bentley bentleys lambo lamborghini rari maybach wraith phantom ghost benz mercedes beamer bimmer coupe coupes porsche corvette charger challenger mustang jeep tesla range rover audi cadillac escalade impala chevy camaro hellcat trackhawk hemi honda civic truck trucks yacht jet jets engine motor tank tint tints tinted seats leather whip whips foreign foreigns ride rides riding wheels rims swerve swerving speed speeding race racing lane lanes highway freeway drive driving
cash cheese bread dough cake paper bag bags band bands rack racks stack stacks stacking check checks bank banks bankroll guap money dollars dollar million millions billion hundred hundreds hunnid hunnids thousand thousands grand coin coins fortune rich richer wealthy broke bill bills benjamins price paid pay payment profit
diamond diamonds ice icy chain chains cuban link links rollie rolex patek cartier carat carats karat gold golden platinum silver jewels jewelry pendant bracelet necklace grill grills ring rings watch watches bling rolls royce
gucci prada louis vuitton fendi chanel dior versace balenciaga margiela amiri jordan jordans nike nikes kicks sneakers designer drip dripping drippy swag sauce saucy fresh fly clean fit fits dressed
weed kush gas pack packs smoke smoking smoked blunt blunts joint loud zip zips pound pounds lean codeine syrup cup cups double perc percs perky xan xans molly henny hennessy patron tequila whiskey vodka liquor bottle bottles champagne drink drinks drinking drunk sip sipping high faded
trap traps trapping trapper trapped plug plugs plugged block blocks hood hoods ghetto corner corners street streets project projects gang gangs gangster gangsters mob mafia crew squad team brother brothers bro bros cousin homie homies dog dogs dawg opp opps enemy enemies snitch snitches rat rats cop cops feds police judge court jail prison cell cells bail lawyer bond case cases chicago chiraq atlanta miami houston dallas detroit philly brooklyn harlem bronx compton oakland vegas hollywood california texas london paris
kill killer killers killing murder dead die dying died death shoot shooter shooters shooting shot shots spark sparks sparking sparked bang banging blast blasting blow blowing pop popping popped slide slides sliding spin spins spinning step stepper steppers stepping duck ducking bleed bleeding blood bloody grave casket coffin funeral slaughter murk hit hits hitter
bitch bitches hoe hoes thot thots shorty shorties shawty baby babe girl girls bae wife wifey chick chicks model models stripper strippers pussy ass booty thick fine sexy freak freaky nasty kiss lick twerk twerking shake shaking bounce bouncing dance dancing dancer body bodies lips hips thighs waist
king kings queen queens boss bosses bossy chief chiefs goat goats legend legends star stars superstar rockstar famous fame icon champion champ winner winners winning win savage savages beast beasts lion lions tiger tigers wolf wolves shark sharks snake snakes bull bulls bear demon demons devil devils angel angels god lord jesus pray prayed praying prayer prayers heaven hell soul souls spirit ghosts sin sins sinner blessed blessing blessings faith church holy
hustle hustling hustler hustlers grind grinding grinded work working worked juggle finesse flip flipping flipped whipping stove kitchen pot cook cooking cooked chef brick bricks dope crack coke crystal
gnarly crazy lazy hazy shady wavy army armies navy party parties sorry safari charlie marley karate shotty somebody nobody everybody probably calamari beef beefing thief thieves belief relief grief brief leaf teeth reef heathen heathens argue arguing arguments argument talk talking talked walk walking stalking bark barking park parking parked mark marking start starting started charge charging target targets picture pictures pitch pitcher vision visions mission missions kitty creep creepy creeping sleep sleepy sleeping keep keeping deep deeper cheap sweep weep leap
top tops bottom bottoms drop dropped dropping drops rock rocks rocking rocked roll rolls rolling rolled control goal goals cold hold holding bold fold folding sold told old load loaded loading reload code codes mode zone zones alone phone phones throne stone stones bone bones home grown
love loved loving lover lovers hate hated hating hater haters real fake true truth lie lies lying liar trust trusted loyal loyalty betray betrayed pain painful hurt hurting heart hearts broken break breaking scar scars tears cry crying cried struggle struggling hungry hunger starve starving poor suffer suffering stress stressed depressed lonely feel feeling feelings fall falling miss missing missed wish wishing dream dreams dreaming night nights midnight morning sun sunshine moon sky skies rain raining storm stormy thunder lightning ocean river water waves fire burn burning burned flame flames light lights shine shining glow glowing dark darkness shadow shadows mirror mirrors eyes smile smiling touch touching skin tattoo tattoos tatted rose roses flower flowers picture photo camera movie scene script
mama momma mom daddy papa pops father mother son sons daughter family fam kids child children granny grandma uncle auntie
rap rapper rappers rapping song songs sing singing singer beat beats bass drum drums studio booth mic verse verses hook hooks bar bars flow flows record records label labels deal deals sign signed tour touring show shows showtime stage crowd fans album mixtape plaque plaques grammy chart charts radio dj remix sound sounds
run running ran jump jumping fight fighting fought win lose losing lost loss losses climb climbing crown build building built made make making start finish finished never ever forever always remember forget forgot forgive change changed changing leave leaving left stay staying stayed gone wrong strong stronger long belong song throne
truck trucks boots cowboy cowboys saddle dirt road roads porch creek whiskey beer country barn field fields farm horse horses
finna tryna gonna gotta wanna ima gon' lil thang bih fam slime slatt cap bussin bussing lit flex flexing flexed clout goated bougie boujee baddie baddies jiggy vibe vibes vibing bruh yo skrrt woo huh`;

/** The ones among them that anybody says about anything. Hearing one of these says nothing about whether it's a song. */
const PLAIN_ONES = `
gone long wrong strong stronger belong song songs leave leaving left stay staying stayed make making made start starting started finish finished never ever forever always remember forget forgot change changed changing give back run running ran jump win lose lost loss
call calling day night nights morning light lights time real true feel feeling feelings fall falling miss missing missed wish hold holding cold sold told old home house body somebody nobody everybody probably keep keeping sleep deep mark road field water fire hot cool
good bad new man men people family father mother son day days talk talking walk walking sound sounds show shows deal deals sign signed park parking parked grown building build built paid pay price page work working worked check heathen heathens`;

let theirs;
/** Whether a word is one that songs are made of, and not one that anybody says about anything. */
export function songWord(word) {
  theirs ??= new Set(songWords().filter((w) => !PLAIN_ONES.split(/\s+/).includes(w)));
  const w = plain(word);
  return theirs.has(w) || (w.endsWith('in') && theirs.has(`${w}g`));
}

/** All of them, each of them once: for whoever can be told what to listen for. */
export const songWords = () => [...new Set(SONGS.split(/\s+/).filter(Boolean))];

/** How a few of them are said that no dictionary has, or that songs say another way. */
const SAID_SO = {
  nigga: 'nig^', niggas: 'nig^z', finna: 'fin^', tryna: 'trYn^', "gon'": 'gOn', ima: 'Ym^', "i'ma": 'Ym^', imma: 'Ym^', homie: 'hOmI', homies: 'hOmIz', opp: 'ap', opps: 'aps', choppa: 'cap^', blicky: 'blikI',
  lambo: 'l@mbO', rari: 'rarI', maybach: 'mAbak', wraith: 'rAT', bimmer: 'bimE', trackhawk: 'tr@khok', hellcat: 'helk@t', hemi: 'hemI', guap: 'gwap', hunnid: 'h^nid', hunnids: 'h^nidz', rollie: 'rOlI', patek: 'p^tek', bling: 'bliN',
  balenciaga: 'b^lensIag^', margiela: 'marjel^', drippy: 'dripI', swag: 'sw@g', saucy: 'sosI', codeine: 'kOdIn', perc: 'pErk', percs: 'pErks', perky: 'pErkI', xan: 'z@n', xans: 'z@nz', henny: 'henI', chiraq: 'SYr@k',
  thot: 'Tat', thots: 'Tats', shorties: 'SortIz', shawty: 'SotI', bae: 'bA', wifey: 'wYfI', twerk: 'twErk', twerking: 'twErkiN', slime: 'slYm', slatt: 'sl@t', shotty: 'SatI', steppers: 'stepEz', snitches: 'sniciz', glocks: 'glaks',
  heathens: 'hID^nz', bih: 'bi', fam: 'f@m', bussin: 'b^sin', bussing: 'b^siN', goated: 'gOtid', bougie: 'bUZI', boujee: 'bUZI', baddie: 'b@dI', baddies: 'b@dIz', jiggy: 'jigI', wavy: 'wAvI', bruh: 'br^', skrrt: 'skErt', remix: 'rImiks',
  tatted: 't@tid', bros: 'brOz', bentleys: 'bentlIz', ferraris: 'f^rarIz', mixtape: 'mikstAp', rockstar: 'rakstar', showtime: 'SOtYm', gangsters: 'g@NstEz', cuz: 'k^z',
};

/** Words that are in every line. Swapping one of them for another is somebody else's job. */
const LITTLE = new Set("a an the and or but so if of to in on at by up out off for from with as is am are was were be been i i'm im i'ma me my mine you your you're yours u he he's him his she she's her we we're us our they they're them their it it's its that that's this these those there here not no don't do does did done have has had get got can can't will won't would just like what who how when where why all any some more".split(' '));

/** A word that started a sentence for whoever wrote it down and doesn't start a line here: "boy. You swear" is one thing. */
export const midLine = (word) => (/^[A-Z][a-z']*$/.test(word) && !/^I('|$)/.test(word) && LITTLE.has(plain(word)) ? word.toLowerCase() : word);

/** The first letter of a line, big. */
export const startLine = (text) => text.replace(/^([^\p{L}]*)(\p{Ll})/u, (_, before, letter) => before + letter.toUpperCase());

// ---------- How they're said ----------

let said;
/** How a word in the dictionary is said, one letter a sound. The dictionary's opened the first time somebody asks. */
function inTheBook(word) {
  if (!said) {
    said = new Map(readFileSync(new URL('../models/said.txt', import.meta.url), 'utf8').split('\n').map((l) => l.split(' ')));
    for (const [w, s] of Object.entries(SAID_SO)) said.set(w, s);
  }
  return said.get(word);
}

const LETTERS = [['tion', 'S^n'], ['ight', 'Yt'], ['eigh', 'A'], ['igh', 'Y'], ['ing', 'iN'], ['ee', 'I'], ['ea', 'I'], ['ie', 'I'], ['oo', 'U'], ['ou', 'W'], ['ow', 'O'], ['ai', 'A'], ['ay', 'A'], ['oi', '9'], ['oy', '9'], ['au', 'o'], ['aw', 'o'], ['ch', 'c'], ['sh', 'S'], ['th', 'T'], ['ph', 'f'], ['ck', 'k'], ['ng', 'N'], ['qu', 'kw'], ['wh', 'w'], ['er', 'E'], ['ir', 'E'], ['ur', 'E'], ['a', '@'], ['c', 'k'], ['i', 'i'], ['u', '^'], ['x', 'ks'], ['y', 'I']];

/** How a word nobody has in a book would be said, going by how it's written: a name, mostly. */
function byTheLetters(word) {
  let left = word.replace(/([^aeiou])\1/g, '$1').replace(/([aeiou][^aeiou])e$/, '$1');
  let out = '';
  while (left) {
    const [letters, sound] = LETTERS.find(([l]) => left.startsWith(l)) ?? [left[0], left[0]];
    out += sound;
    left = left.slice(letters.length);
  }
  return out;
}

const plain = (word) => word.toLowerCase().replace(/[’`]/g, "'").replace(/[^a-z']/g, '').replace(/^'+(?!bout|cause)|'+$/g, '');

/** A word as sounds, a letter each. "Sparkin'" is said like "sparking". */
export function saidLike(word) {
  const w = plain(word);
  return inTheBook(w) ?? (w.endsWith('in') ? inTheBook(`${w}g`) : undefined) ?? inTheBook(w.replace(/'s$/, '')) ?? byTheLetters(w.replace(/'/g, ''));
}

// ---------- How far apart they are ----------

/** Where in the mouth each vowel is: how open, and how far back. */
const VOWEL = { a: [3, 2.2], '@': [2.7, 0.4], '^': [2, 1.5], o: [2.5, 2.8], W: [2.6, 1.8], Y: [2.6, 1.2], e: [1.8, 0.5], E: [1.6, 1.5], A: [1.2, 0.3], i: [0.6, 0.6], I: [0, 0], O: [1.5, 2.9], 9: [1.6, 2.2], u: [0.7, 2.4], U: [0, 2.8] };
/** How far apart two consonants are, where that's less than all the way. */
const CLOSE = new Map(
  'pb3 td3 kg3 sz3 fv3 TD3 SZ3 cj3 nN3 Tf3 Dd3 Tt4 cS4 jZ4 mn4 Dv4 sS4 zZ4 yI4 wU4 tc5 dj5 mN5 lr5 lw5 rw5 rE5 Ts5 Dz5 bv5 pf5 wv5 pt6 tk6 pk6 bd6 dg6 bg6 bm6 dn6 gN6 hf6 hk6 kc6 ln6 wm6 Df5 Tv5'
    .split(' ')
    .flatMap(([a, b, n]) => [[a + b, n / 10], [b + a, n / 10]]),
);
/** What it takes to miss a sound, or hear one that wasn't said. The ends of words go first. */
const MISSED = { t: 0.35, d: 0.35, h: 0.3, y: 0.3, '^': 0.4, r: 0.4, w: 0.4, D: 0.4, v: 0.45, l: 0.5, n: 0.5, N: 0.5, i: 0.5, z: 0.5, s: 0.55 };
const missed = (s) => MISSED[s] ?? 0.7;

function apart(a, b) {
  if (a === b) return 0;
  const close = CLOSE.get(a + b);
  if (close) return close;
  const [p, q] = [VOWEL[a], VOWEL[b]];
  return p && q ? Math.min(1, 0.2 + 0.28 * Math.hypot(p[0] - q[0], p[1] - q[1])) : p || q ? 1.6 : 1;
}

/** How different two words sound: nothing for the same one, about 1 when they have nothing in common. */
export function soundsApart(a, b) {
  // The "ing" on the end of a word is the first thing that gets put there, or left off.
  const short = /i[nN]$/.test(a) && a.length > 4 ? stepsApart(a.slice(0, -2), b) + 0.5 : Infinity;
  return Math.min(stepsApart(a, b), short) / Math.max(3, a.length);
}

function stepsApart(a, b) {
  let row = [0];
  for (let j = 1; j <= b.length; j++) row.push(row[j - 1] + missed(b[j - 1]));
  for (const x of a) {
    const next = [row[0] + missed(x)];
    for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j - 1] + apart(x, b[j - 1]), row[j] + missed(x), next[j - 1] + missed(b[j - 1])));
    row = next;
  }
  return row.at(-1);
}

// ---------- What it could be ----------

/** Further apart than this, nobody hears one for the other. A title gets said more than anything, so it gets more room. */
const TOO_FAR = 0.38;
const TITLE_FAR = 0.5;
let songs;

/** Words songs are made of that sound like this one, the closest first. `also`: the title's, which come before them. */
export function soundsLike(word, most = 6, also = []) {
  songs ??= songWords().map((w) => [w, saidLike(w)]);
  const mine = saidLike(word);
  if (!mine) return [];
  // Said the same is the same word: sparkin' and sparking, or another way to write a name.
  const near = (words, far) =>
    words
      .map(([w, s]) => [w, soundsApart(mine, s)])
      .filter(([w, by]) => by > 0.02 && by <= far && plain(w) !== plain(word))
      .sort((a, b) => a[1] - b[1])
      .map(([w]) => w);
  return [...near(also.map((w) => [w, saidLike(w)]), TITLE_FAR), ...near(songs, TOO_FAR)].slice(0, most);
}

/**
 * For whoever settles a song's words: under every line, the words in it that could be another one, and which. Nothing
 * when there's none.
 * @param {{ text: string }[]} lines
 */
export function alikeBrief(lines, name) {
  const title = name ? name.split(' ').filter((w) => plain(w).length > 3) : [];
  const under = lines.flatMap((l, i) => {
    const words = [...new Set(l.text.split(' ').filter((w) => plain(w).length > 2 && !LITTLE.has(plain(w))))];
    const could = words.map((w) => [plain(w), soundsLike(w, 6, title)]).filter(([, like]) => like.length);
    return could.length ? [`${i + 1}. ${could.map(([w, like]) => `${w}: ${like.join(', ')}`).join(' | ')}`] : [];
  });
  return under.length ? `Words out of songs that sound like one in the line, for when that's what's really said:\n${under.join('\n')}` : undefined;
}

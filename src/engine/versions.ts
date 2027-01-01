import { lookKey } from './broll';
import { editFileName } from './edits';
import { FX_PACKS } from './fx';
import { needsUpscale } from './pricing';
import { scenesOf } from './production';
import type { Format, Project, Version, VersionRecipe } from './types';
import { videoLines } from './words';

// Every export is a version: v1, v2, v3, in order, each named for what it is (snippet or full song)
// and for what changed since the one before. Files never overwrite each other, so the artist can
// always go back to any version they posted.

let counter = 0;
function uid(): string {
  counter += 1;
  return `ver-${Date.now().toString(36)}${counter.toString(36)}`;
}

/** The video covers (nearly) the whole song. */
export function isFullSong(p: Project): boolean {
  const song = p.song;
  if (!song) return false;
  const r = p.range ?? { start: 0, end: song.durationSec };
  return r.end - r.start >= song.durationSec * 0.9 - 0.05;
}

export function latestVersion(p: Project): Version | undefined {
  const all = p.versions ?? [];
  return all[all.length - 1];
}

/** They've finished one of their own. The samples come finished, so they don't count. */
export function hasSaved(projects: Project[]): boolean {
  return projects.some((p) => !p.isSample && !!p.versions?.length);
}

/** What's written on it, boiled down to a few letters: the words, and on a hook the title that signs it off. */
function wordsMark(p: Project): string {
  let mark = 0;
  for (const ch of [p.hook ? p.title : '', ...videoLines(p).map((l) => l.text)].join('\n')) mark = (mark * 31 + ch.charCodeAt(0)) | 0;
  return (mark >>> 0).toString(36);
}

/** What a version is made from, to tell what the next one changed. */
export function recipeOf(p: Project): VersionRecipe {
  const range = p.range ?? { start: 0, end: p.song?.durationSec ?? 0 };
  const looks: Record<string, string> = {};
  for (const scene of scenesOf(p)) looks[scene.section.id] = lookKey(p, scene.section.id);
  return {
    range: { start: range.start, end: range.end },
    takeIds: p.takes.map((t) => t.id),
    looks,
    broll: p.broll.ideas.filter((i) => i.status === 'approved' && i.keep).map((i) => ({ id: i.id, shot: i.shot })),
    fx: JSON.stringify([p.fx.pack, p.fx.intensity, p.fx.effects, p.fx.copied ? 1 : 0, p.cameraLook ?? '', ...(p.fx.spotlight ? ['light'] : []), ...(p.fx.white ? ['white'] : [])]),
    cutSeed: p.cut.seed,
    ...(p.handSwitches?.length ? { byHand: p.handSwitches.map((h) => h.mediaId) } : {}),
    ...(p.exportState.rawFirst ? { rawFirst: true as const } : {}),
    ...(p.fx.effects.kineticLyrics && !p.anime ? { words: wordsMark(p) } : {}),
    ...(p.anime ? { drawn: p.anime.shots.map((s) => s.clip?.mediaId ?? s.art?.mediaId ?? '') } : {}),
    ...(p.anime?.style === 'game' && p.anime.hud !== false ? { radio: `${p.anime.radio?.song ?? ''}|${p.anime.radio?.artist ?? ''}` } : {}),
  };
}

function words(text: string, n: number): string {
  const all = text.trim().split(/\s+/);
  return all.length > n ? `${all.slice(0, n).join(' ')}...` : all.join(' ');
}

function sceneWord(n: number): string {
  return `scene ${n}`;
}

function list(items: string[]): string {
  return items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** What changed between two versions, in plain words, most important first. */
export function describeChanges(p: Project, before: Version | undefined, now: VersionRecipe, formats: Format[], resolution: string): string[] {
  if (!before) return [];
  const prev = before.recipe;
  const out: string[] = [];
  const scenes = scenesOf(p);
  const sceneOf = (sectionId: string) => scenes.findIndex((s) => s.section.id === sectionId) + 1;

  const longer = now.range.end - now.range.start > prev.range.end - prev.range.start + 1;
  if (longer) out.push(isFullSong(p) ? 'Now the full song' : 'Longer: more of the song');
  else if (Math.abs(now.range.start - prev.range.start) > 0.5 || Math.abs(now.range.end - prev.range.end) > 0.5) out.push('A different part of the song');

  const newTakes = p.takes.filter((t) => !prev.takeIds.includes(t.id));
  const oldScenes = new Set(Object.keys(prev.looks));
  const reshot = [...new Set(newTakes.map((t) => (t.scene !== undefined ? scenes[t.scene]?.section.id : undefined)).filter((id): id is string => !!id && oldScenes.has(id)))];
  if (reshot.length) out.push(`Reshot ${list(reshot.map(sceneOf).sort((a, b) => a - b).map(sceneWord))}`);
  else if (newTakes.length && !longer) out.push(newTakes.length === 1 ? 'A new take' : `${newTakes.length} new takes`);

  const restyled = Object.keys(now.looks).filter((id) => prev.looks[id] !== undefined && prev.looks[id] !== now.looks[id]);
  if (restyled.length) out.push(`New background in ${list(restyled.map(sceneOf).sort((a, b) => a - b).map(sceneWord))}`);

  const swapped = (now.byHand ?? []).filter((id) => !prev.byHand?.includes(id)).length;
  if (swapped) out.push(swapped === 1 ? 'A switched piece in' : `${swapped} switched pieces in`);
  else if ((prev.byHand?.length ?? 0) > (now.byHand?.length ?? 0)) out.push('Back to the take as shot');

  const added = now.broll.filter((b) => !prev.broll.some((x) => x.id === b.id));
  const removed = prev.broll.filter((b) => !now.broll.some((x) => x.id === b.id));
  if (added.length === 1) out.push(`New b-roll: ${words(added[0].shot, 6)}`);
  else if (added.length > 1) out.push(`${added.length} new b-roll clips`);
  if (removed.length === 1) out.push(`Took out b-roll: ${words(removed[0].shot, 6)}`);
  else if (removed.length > 1) out.push(`Took out ${removed.length} b-roll clips`);

  const redrawn = (now.drawn ?? []).flatMap((id, i) => (prev.drawn && prev.drawn[i] !== id ? [i + 1] : []));
  if (redrawn.length) out.push(redrawn.length === now.drawn!.length ? (p.anime?.style === 'game' ? 'Built again' : 'Drawn again') : `New ${redrawn.length === 1 ? 'shot' : 'shots'} ${list(redrawn.map(String))}`);

  if (now.radio === undefined !== (prev.radio === undefined)) out.push(now.radio === undefined ? 'No game screen' : 'Game screen on');
  else if (now.radio !== prev.radio) out.push('New names on the radio');
  if (now.fx !== prev.fx && p.anime) out.push(p.fx.effects.kineticLyrics ? 'Words on screen' : 'No words on screen');
  else if (now.fx !== prev.fx) {
    const pack = FX_PACKS.find((x) => x.id === p.fx.pack)?.title;
    out.push(p.fx.pack === 'copied' ? 'Effects copied from your video' : pack ? `New effects: ${pack}, ${p.fx.intensity}` : 'New effects');
  }
  if (now.cutSeed !== prev.cutSeed) out.push('A new cut');
  // Nothing to compare with on a version from before they were counted, or when it's another part of the song.
  if (now.words && prev.words && now.words !== prev.words && !longer && Math.abs(now.range.start - prev.range.start) <= 0.5) out.push('The words fixed');
  if (!!now.rawFirst !== !!prev.rawFirst && p.hook) out.push(now.rawFirst ? 'Opens on the raw take' : 'Opens on the finished picture');

  if (out.length === 0) {
    const sizes = resolution !== before.resolution ? `in ${resolution}` : formats.join(',') !== before.formats.join(',') ? 'in new sizes' : 'again';
    out.push(`Same video, exported ${sizes}`);
  }
  return out;
}

/** Records the export that just finished as the next version. */
export function recordVersion(p: Project, now = Date.now()): Project {
  const before = latestVersion(p);
  const recipe = recipeOf(p);
  const range = p.range ?? { start: 0, end: p.song?.durationSec ?? 0 };
  const n = (before?.n ?? 0) + 1;
  const version: Version = {
    id: uid(),
    n,
    // An anime snippet came with a name of its own.
    ...(p.anime?.title ? { title: n === 1 ? p.anime.title : `${p.anime.title} ${n}` } : {}),
    part: isFullSong(p) ? 'full' : 'snippet',
    range: { start: range.start, end: range.end },
    at: now,
    onPhone: false,
    changes: describeChanges(p, before, recipe, p.exportState.formats, p.exportState.resolution),
    formats: p.exportState.formats,
    resolution: p.exportState.resolution,
    ...(needsUpscale(p.exportState.resolution) ? { upscaler: p.exportState.upscaler ?? 'clean' } : {}),
    files: p.exportState.files,
    recipe,
  };
  return { ...p, versions: [...(p.versions ?? []), version] };
}

export function partTitle(v: Pick<Version, 'part'>): string {
  return v.part === 'full' ? 'Full song' : 'Snippet';
}

/** What the artist called it, or "v2 · Full song". */
export function versionTitle(v: Version): string {
  return v.title ?? `v${v.n} · ${partTitle(v)}`;
}

/** "Keef, v2, full song": how the version reads anywhere outside the app. */
export function versionName(p: Project, v: Version): string {
  return `${p.title}, v${v.n}, ${partTitle(v).toLowerCase()}`;
}

/** The start of every file name in a version: "keef-v2-full-song", or "keef-the-one-for-ig" once it has a title. */
export function versionSlug(title: string, v: Pick<Version, 'n' | 'part' | 'title'>): string {
  return editFileName({ title }, v.title ?? `v${v.n} ${v.part === 'full' ? 'full song' : 'snippet'}`, '').replace(/\.$/, '');
}

/** That version is on their phone now. */
export const putOnPhone = (p: Project, versionId: string): Project =>
  p.versions?.some((v) => v.id === versionId && !v.onPhone) ? { ...p, versions: p.versions.map((v) => (v.id === versionId ? { ...v, onPhone: true } : v)) } : p;

/** The newest one is only in this browser, where clearing it would lose it. */
export const onlyHere = (p: Project): boolean => p.exportState.done && latestVersion(p)?.onPhone === false && !!latestVersion(p)?.files?.length;

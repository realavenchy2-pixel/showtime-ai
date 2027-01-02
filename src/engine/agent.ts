import {
  addBrollIdea,
  addDirectorMessage,
  addIdea,
  addUserMessage,
  approveAllShots,
  approveBroll,
  brollToMake,
  approveCleanShots,
  approvePlan,
  buildEdit,
  choosePart,
  finishShooting,
  generateBroll,
  lockCut,
  lockEdit,
  partOpen,
  redoShot,
  reshuffleCut,
  revisit,
  setAutonomy,
  setFxIntensity,
  setFxPack,
  setLook,
  setLookEverywhere,
  setLookPlace,
  setLookPrompt,
  settle,
  skipStage,
  snippetRange,
  startSwitch,
  toggleEffect,
  videoLength,
  videoRange,
} from './actions';
import { animeStarted, rethinkAnime, setAnimeSetup } from './anime';
import { buildShots } from './broll';
import { setFilming } from './crew';
import { formatTime, nextActions, STAGE_WORD } from './director';
import { FX_EFFECTS, FX_PACKS } from './fx';
import { routeIdea } from './ideas';
import { isRealScene, isSceneLocked, scenesOf, setCameraLook, setSceneShot, setShootFormat, switchOpens } from './production';
import { FRAMING_NAME } from './shots';
import { PRICE, usd } from './pricing';
import { plainWords } from './whitelabel';
import { locationTitle, LOCATIONS } from './samples';
import { currentStage, stageDef, stageStatus } from './stages';
import { BROLL_CREDITS_PER_SEC, REFERENCE_CREDITS, switchCredits } from './switchx';
import { addFix, canFix, fixesUp } from './fixes';
import { canTouchUp, makeFullSong, newBackground, remakeBroll, reshootScene, touchUpBroll, touchUpEdit } from './touchup';
import { cameraLook } from './cameraLooks';
import type { Autonomy, CameraLookId, Format, Framing, FxEffectId, FxIntensity, FxPackId, LocationKind, Project, SectionKind, ShotAngle, StageId } from './types';

// The agent: what the director does on its own, and what it does when the artist talks to it.

/**
 * One step the director takes without being asked, or null when the next move is the artist's.
 * It stops at three places: the plan, shots that came back with a note, and the finished edit.
 */
export function agentAct(p: Project): Project | null {
  if (p.autonomy !== 'auto' || p.job) return null;
  const stage = currentStage(p);
  if (!stage) return null;
  const moved = (next: Project) => (next === p ? null : next);
  switch (stage.id) {
    case 'cut':
      return p.cut.segments.length ? moved(lockCut(p)) : null;
    case 'switch': {
      if (p.shots.length === 0) return moved(startSwitch(p));
      const back = p.shots.every((s) => s.status !== 'queued' && s.status !== 'rendering');
      if (!back) return null;
      return moved(approveCleanShots(p));
    }
    case 'broll': {
      // What they said they'd change on screen comes before anything goes over it.
      if (p.owes || p.brollOpen || fixesUp(p)) return null;
      if (p.broll.ideas.some((i) => i.status === 'clip')) return moved(approveBroll(p));
      if (brollToMake(p) || p.broll.ideas.some((i) => i.keep && i.clipId && i.status === 'idea')) return moved(generateBroll(p));
      return moved(skipStage(p, 'broll'));
    }
    case 'edit':
      if (p.final.builds === 0) return moved(buildEdit(p));
      // A hook that was only waiting on its b-roll is a post now.
      return p.hook && p.thenPost ? moved(lockEdit(p)) : null;
    default:
      return null;
  }
}

/** Keeps taking automatic steps until the director needs the artist or starts a job. */
export function runAgent(p: Project, maxSteps = 12): Project {
  // Nothing to shoot, cut or switch: it's drawn, and it has a page of its own.
  if (p.anime) return p;
  let next = p;
  for (let i = 0; i < maxSteps; i++) {
    const step = agentAct(next);
    if (!step) break;
    next = step;
  }
  return next;
}

/** Runs simulated jobs and the director's automatic steps until the artist is needed. Tests and samples use it. */
export function settleAuto(p: Project, maxRounds = 40): Project {
  let next = p;
  for (let i = 0; i < maxRounds; i++) {
    const before = next;
    next = runAgent(settle(next));
    if (next === before) break;
  }
  return next;
}

// ---------- Commands ----------

/** Everything the artist can ask the director to change. Claude emits the same commands as tool calls. */
export type AgentCommand =
  | { type: 'setLook'; section: string; location: LocationKind | 'custom'; prompt?: string; real?: boolean; spot?: string; stage?: string }
  | { type: 'setFxPack'; pack: FxPackId }
  | { type: 'setFxIntensity'; intensity: FxIntensity }
  | { type: 'toggleEffect'; effect: FxEffectId; on: boolean }
  | { type: 'redoShot'; n: number }
  | { type: 'approveShots' }
  | { type: 'reshuffle' }
  | { type: 'addBroll'; shot: string }
  | { type: 'skipBroll' }
  | { type: 'addFix'; what: string }
  | { type: 'run' }
  | { type: 'wrapShoot' }
  | { type: 'lockEdit' }
  | { type: 'setAutonomy'; autonomy: Autonomy }
  | { type: 'goBack'; stage: StageId }
  | { type: 'idea'; stage: StageId; text: string }
  | { type: 'reshootScene'; scene: number }
  | { type: 'newBackground'; scene: number; note?: string }
  | { type: 'makeFull' }
  | { type: 'setPart'; from?: number; seconds?: number }
  | { type: 'setShape'; shape: Format }
  | { type: 'setCamera'; camera: CameraLookId }
  | { type: 'setGame'; idea?: string; ride?: string; wearing?: string }
  | { type: 'remakeBroll'; n: number }
  | { type: 'setShot'; scene: number; framing: Framing; angle?: ShotAngle; why?: string }
  | { type: 'setCrew'; friend: boolean; name?: string; follows?: boolean };

export interface CommandResult {
  project: Project;
  ok: boolean;
  /** What happened, in the director's words. */
  note: string;
}

const INTENSITIES: FxIntensity[] = ['Clean', 'Hype', 'Unhinged'];

function sectionIds(p: Project, section: string): string[] {
  const sections = p.song?.sections ?? [];
  const key = section.toLowerCase().trim();
  if (key === 'all') return sections.map((s) => s.id);
  const byId = sections.filter((s) => s.id === section);
  if (byId.length) return byId.map((s) => s.id);
  const byLabel = sections.filter((s) => s.label.toLowerCase() === key);
  if (byLabel.length) return byLabel.map((s) => s.id);
  return sections.filter((s) => s.kind === (key.replace(/s$/, '') as SectionKind)).map((s) => s.id);
}

function sectionWord(p: Project, section: string): string {
  const sections = p.song?.sections ?? [];
  const ids = sectionIds(p, section);
  if (ids.length === sections.length) return 'the whole song';
  if (ids.length === 1) return sections.find((s) => s.id === ids[0])!.label;
  const kind = sections.find((s) => s.id === ids[0])?.kind ?? section.toLowerCase().trim().replace(/s$/, '');
  return `the ${kind}s`;
}

export function applyCommand(p: Project, cmd: AgentCommand): CommandResult {
  if (p.anime && cmd.type === 'setGame') {
    if (animeStarted(p.anime) || p.anime.writing) return { project: p, ok: false, note: p.anime.writing ? "I'm writing the story right now. Change it once it's up." : "It's made already. Tap any shot to change just that one." };
    // Written already: it goes back to the setup, and gets written again with this in it.
    const open = rethinkAnime(p);
    const next = setAnimeSetup(open, { ...(cmd.idea ? { idea: cmd.idea } : {}), ...(cmd.ride ? { ride: cmd.ride } : {}), ...(cmd.wearing ? { asked: cmd.wearing } : {}) });
    return { project: next, ok: true, note: "It's in there. Tap Write the storyboard when it's right." };
  }
  if (p.anime) return { project: p, ok: false, note: "That one's drawn, not shot. Change it on its own page." };
  const result = (project: Project, done: string, blocked: string): CommandResult =>
    project === p ? { project: p, ok: false, note: blocked } : { project, ok: true, note: done };
  // Touch-ups post their own line; it becomes the note, so the chat gets it once.
  const touched = (project: Project, blocked: string): CommandResult => {
    if (project === p) return { project: p, ok: false, note: blocked };
    const last = project.messages[project.messages.length - 1];
    if (last?.from !== 'director') return { project, ok: true, note: '' };
    return { project: { ...project, messages: project.messages.slice(0, -1) }, ok: true, note: last.text };
  };
  const sceneCount = scenesOf(p).length;

  switch (cmd.type) {
    case 'addFix': {
      if (!canFix(p)) return { project: p, ok: false, note: "I can't change part of the picture on this one." };
      const next = addFix(p, cmd.what);
      return { project: next, ok: true, note: next === p ? '' : p.cut.segments.length ? "It's on the list. I can open it so you can show me where." : "It's on the list for after we shoot." };
    }
    case 'setCamera':
      return result(setCameraLook(p, cmd.camera), `Shooting it on the ${cameraLook(cmd.camera).name} look.`, 'The edit is locked. Tap Edit on the slate to reopen it.');
    case 'setShape': {
      if (p.takes.length) return { project: p, ok: false, note: "It's shot already. On the save page it can come out in any size: I crop it in around you." };
      const next = setShootFormat(p, cmd.shape);
      const held = cmd.shape === '16:9' ? 'Wide, for YouTube. Turn the phone sideways when we shoot.' : cmd.shape === '9:16' ? 'Tall, for TikTok and Reels. Keep the phone upright.' : cmd.shape === '1:1' ? 'Square it is.' : 'Four by five, for the Instagram feed.';
      return next === p ? { project: p, ok: true, note: '' } : { project: next, ok: true, note: held };
    }
    case 'setGame':
      return { project: p, ok: false, note: "This one's shot on camera, so there's no game to change." };
    case 'setLook': {
      const ids = sectionIds(p, cmd.section);
      if (ids.length === 0) return { project: p, ok: false, note: `I don't see a section called "${cmd.section}" in this song.` };
      const opens = switchOpens(p);
      // A place that isn't theirs needs the switch.
      if (opens && cmd.location !== 'custom') return { project: p, ok: false, note: `Putting you somewhere new opens in ${opens}. Until then this one is shot where you are.` };
      const all = ids.length === (p.song?.sections.length ?? 0);
      const location = cmd.location;
      let next = all && location !== 'custom' ? setLookEverywhere(p, location) : ids.reduce((acc, id) => setLook(acc, id, location), p);
      // A prompt is the world in the director's words: the preset's scene, or a place the presets don't have.
      const prompt = cmd.prompt?.trim();
      if (prompt && next !== p) next = ids.reduce((acc, id) => setLookPrompt(acc, id, prompt), next);
      // Where it's filmed, and whether it stays as shot (no switch). A video shot where you are keeps every scene.
      if (next !== p && (cmd.real !== undefined || cmd.spot !== undefined || cmd.stage !== undefined)) {
        next = ids.reduce((acc, id) => setLookPlace(acc, id, { real: cmd.real, spot: cmd.spot, stage: cmd.stage }), next);
      }
      const kept = cmd.real && p.backgrounds !== 'real';
      const done = kept
        ? `${sectionWord(p, cmd.section)} stays the way you shoot it${cmd.spot?.trim() ? `, ${cmd.spot.trim()}` : ''}. No switch there.`
        : `${locationTitle(cmd.location)} for ${sectionWord(p, cmd.section)}.`;
      return result(next, done, 'Looks are locked once the switch starts. Tap Plan on the slate to go back and change them.');
    }
    case 'setFxPack': {
      const title = FX_PACKS.find((x) => x.id === cmd.pack)?.title ?? cmd.pack;
      return result(setFxPack(p, cmd.pack), `Effects pack is ${title} now.`, 'The edit is locked. Tap Edit on the slate to reopen it.');
    }
    case 'setFxIntensity':
      return result(setFxIntensity(p, cmd.intensity), `Effects set to ${cmd.intensity}.`, p.fx.intensity === cmd.intensity ? `Effects are already at ${cmd.intensity}.` : 'The edit is locked. Tap Edit on the slate to reopen it.');
    case 'toggleEffect': {
      const title = FX_EFFECTS.find((x) => x.id === cmd.effect)?.title.toLowerCase() ?? cmd.effect;
      if (p.fx.effects[cmd.effect] === cmd.on) return { project: p, ok: false, note: `${title[0].toUpperCase()}${title.slice(1)} is already ${cmd.on ? 'on' : 'off'}.` };
      return result(toggleEffect(p, cmd.effect, cmd.on), cmd.on ? `Added ${title}.` : `Took out the ${title}.`, 'The edit is locked. Tap Edit on the slate to reopen it.');
    }
    case 'redoShot': {
      const shot = p.shots.find((s) => s.n === cmd.n);
      if (!shot) return { project: p, ok: false, note: p.shots.length ? `There is no shot ${cmd.n}. This cut has ${p.shots.length}.` : 'Nothing has been through the switch yet.' };
      return result(redoShot(p, shot.id), `Redoing shot ${cmd.n}.`, `Shot ${cmd.n} is still rendering.`);
    }
    case 'approveShots':
      return result(approveAllShots(p), 'Approved. Moving on.', p.job ? 'Shots are still rendering.' : 'No shots are waiting on you.');
    case 'reshuffle':
      return result(reshuffleCut(p), 'Shuffled the cut.', p.cut.segments.length ? 'The cut is locked in now. Tap Cut on the slate to go back.' : "There's no cut to shuffle yet. Wrap the shoot first.");
    case 'addBroll': {
      // Asked for after it's wrapped or skipped, the b-roll opens again for it: on a list nobody's making, it'd never show up.
      const shut = p.broll.approved || p.skipped.includes('broll');
      const open = shut && canTouchUp(p) ? touchUpBroll(p) : p;
      const added = addBrollIdea(open, cmd.shot);
      // Said out loud, it's asked for: nobody has to go and press a button too.
      const next = added === open ? open : { ...added, brollOpen: undefined };
      if (added === open) return { project: p, ok: false, note: p.job ? "Something's rendering. Ask me again when it's back." : 'B-roll is already wrapped. Tap B-roll on the slate to reopen it.' };
      const idea = next.broll.ideas.find((i) => i.shot === cmd.shot);
      if (!idea?.keep) return { project: next, ok: true, note: "It's on the list, but there's no room for it in this one yet. Turn another one off and it goes in." };
      return { project: next, ok: true, note: shut ? 'Opened the b-roll and put it in.' : 'Added to the b-roll list.' };
    }
    case 'skipBroll': {
      if (currentStage(p)?.id === 'broll') return result(skipStage(p, 'broll'), 'No b-roll. Straight to the edit.', 'B-roll is rendering right now.');
      const cleared: Project = p.broll.approved ? p : { ...p, broll: { ...p.broll, ideas: p.broll.ideas.map((i) => ({ ...i, keep: false })) } };
      return result(p.broll.ideas.some((i) => i.keep) ? cleared : p, 'Took the b-roll out of the plan.', 'There is no b-roll in the plan.');
    }
    case 'run': {
      if (!p.planApproved && currentStage(p)?.id === 'looks') return result(approvePlan(p), "Plan's locked.", 'Pick a look for every part first.');
      if (currentStage(p)?.id === 'switch' && p.shots.length === 0) return result(startSwitch(p), 'Starting the switch.', 'The switch is already running.');
      return { project: p, ok: false, note: p.planApproved ? 'The plan is locked. The director runs the rest after the shoot.' : 'Bring the song in first; I pitch the plan right after.' };
    }
    case 'wrapShoot':
      return result(finishShooting(p), "That's a wrap on the shoot.", p.takes.length === 0 ? 'Record or upload at least one take first.' : 'The shoot is already wrapped.');
    case 'lockEdit':
      return result(lockEdit(p), 'Locked.', p.final.locked ? 'The edit is already locked.' : "The edit isn't built yet.");
    case 'setAutonomy':
      return result(setAutonomy(p, cmd.autonomy), cmd.autonomy === 'auto' ? "I'll keep it moving." : "I'll check with you before each step.", `Autopilot is already ${cmd.autonomy === 'auto' ? 'on' : 'off'}.`);
    case 'goBack': {
      const status = stageStatus(p, cmd.stage);
      if (status !== 'done' && status !== 'skipped') return { project: p, ok: false, note: `We haven't finished ${STAGE_WORD[cmd.stage]} yet.` };
      // The edit and the b-roll reopen as touch-ups: nothing finished gets thrown away.
      if (cmd.stage === 'edit') return touched(touchUpEdit(p), `Back to ${STAGE_WORD.edit}.`);
      if (cmd.stage === 'broll') return touched(touchUpBroll(p), `Back to ${STAGE_WORD.broll}.`);
      return { project: revisit(p, cmd.stage), ok: true, note: `Back to ${STAGE_WORD[cmd.stage]}.` };
    }
    case 'reshootScene':
      if (cmd.scene < 1 || (sceneCount && cmd.scene > sceneCount)) return { project: p, ok: false, note: `There is no scene ${cmd.scene}. This video has ${sceneCount}.` };
      return touched(reshootScene(p, cmd.scene - 1), p.job ? 'Something is rendering. Ask me again when it is back.' : 'Finish the shoot once, then any scene can be shot again.');
    case 'newBackground':
      if (switchOpens(p)) return { project: p, ok: false, note: `New backgrounds open in ${switchOpens(p)}. This one is shot where you are.` };
      if (cmd.scene < 1 || (sceneCount && cmd.scene > sceneCount)) return { project: p, ok: false, note: `There is no scene ${cmd.scene}. This video has ${sceneCount}.` };
      if (isRealScene(p, cmd.scene - 1)) return { project: p, ok: false, note: `Scene ${cmd.scene} stays the way you shot it, so it has no background to change. Reshoot it somewhere else, or keep it.` };
      return touched(newBackground(p, cmd.scene - 1, cmd.note), p.job ? 'Something is rendering. Ask me again when it is back.' : "That scene hasn't been switched yet, so change its background in the plan.");
    case 'setPart': {
      if (!partOpen(p)) return { project: p, ok: false, note: p.takes.length ? "You shot this part already. Another part is a new video." : "Bring the song in first." };
      const now = videoRange(p);
      const seconds = Math.max(5, Math.min(p.song!.durationSec, cmd.seconds ?? (videoLength(p) === 'full' ? 15 : now.end - now.start)));
      const next = choosePart(p, 'snippet', snippetRange(p.song!, cmd.from ?? now.start, seconds));
      const r = videoRange(next);
      return { project: next, ok: true, note: next === p ? '' : `It's ${formatTime(r.start)} to ${formatTime(r.end)} now.` };
    }
    case 'makeFull':
      return touched(makeFullSong(p), p.planApproved ? 'It already covers the whole song.' : 'Lock the plan first; you can pick the full song there.');
    case 'remakeBroll': {
      const placed = p.broll.ideas.filter((i) => i.keep && i.at !== undefined).sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
      const idea = placed[cmd.n - 1];
      if (!idea) return { project: p, ok: false, note: placed.length ? `There is no b-roll ${cmd.n}. This video has ${placed.length}.` : 'There is no b-roll in this video.' };
      const open = p.broll.approved ? touched(touchUpBroll(p), '') : { project: p, ok: true, note: '' };
      const next = remakeBroll(open.project, idea.id);
      if (next === open.project) return { project: p, ok: false, note: idea.clipId ? "That one is your own clip, so there's nothing to remake." : "That clip hasn't been made yet." };
      return { project: next, ok: true, note: [open.note, `Making b-roll ${cmd.n} again.`].filter(Boolean).join(' ') };
    }
    case 'setShot': {
      if (cmd.scene < 1 || (sceneCount && cmd.scene > sceneCount)) return { project: p, ok: false, note: `There is no scene ${cmd.scene}. This video has ${sceneCount}.` };
      const i = cmd.scene - 1;
      // With a reason, it's the director's call; without one, the director is doing what the artist asked.
      const next = setSceneShot(p, i, cmd.framing, { by: cmd.why ? 'director' : 'artist', angle: cmd.angle, why: cmd.why });
      // The video they're following called it already, and there's nothing to say about that.
      if (next === p && cmd.why && p.follow) return { project: p, ok: true, note: '' };
      const name = FRAMING_NAME[cmd.framing].toLowerCase();
      const blocked = p.shootLocked
        ? `The shoot is wrapped. Reshoot scene ${cmd.scene} to change its shot.`
        : isSceneLocked(p, i)
          ? `Scene ${cmd.scene} is locked. Unlock it to change the shot.`
          : `Scene ${cmd.scene} is already a ${name}.`;
      return result(next, `Scene ${cmd.scene} is a ${name} now. The set guide moved with it.`, blocked);
    }
    case 'setCrew': {
      const next = setFilming(p, cmd.friend ? 'friend' : cmd.follows ? 'follows' : 'stand', cmd.name);
      // Said twice, it's still true: nothing to report.
      if (next === p) return { project: p, ok: true, note: '' };
      const who = next.crew?.name ?? 'your friend';
      return { project: next, ok: true, note: cmd.friend ? `Got it, ${who} is on the camera. The setup for each scene is for the two of you now.` : cmd.follows ? "Got it, your stand turns with you. It can't come closer, so you do the walking. Every scene's set up for that now." : 'Got it, just you. The phone goes on a stand.' };
    }
    case 'idea': {
      const status = stageStatus(p, cmd.stage);
      const next = addIdea(p, cmd.text, cmd.stage);
      if (status === 'done' || status === 'skipped') {
        return { project: next, ok: true, note: `Saved to your idea inbox. ${stageDef(cmd.stage).title} is already wrapped, so tap it on the slate if you want to go back and use it.` };
      }
      if (cmd.stage === 'switch') return { project: next, ok: true, note: "Filed for the switch. Add it to a look's prompt or drop in a reference image and the switch builds it in." };
      return { project: next, ok: true, note: `Filed under ${STAGE_WORD[cmd.stage]}. I'll bring it back when we get there.` };
    }
  }
}

const LOCATION_WORDS: [RegExp, LocationKind][] = [
  [/\bbeach\b/, 'beach'],
  [/\balley\b/, 'alley'],
  [/\bwhite (room|void|studio)\b/, 'whiteVoid'],
  [/\b(dark|black) (room|void)\b/, 'darkVoid'],
  [/\bhanging mic\b/, 'hangingMic'],
];

const SECTION_WORDS: [RegExp, string][] = [
  [/\b(whole|entire) (song|video|thing)\b|\beverything\b|\ball of it\b|\bevery section\b/, 'all'],
  [/\bverse (one|1)\b/, 'Verse 1'],
  [/\bverse (two|2)\b/, 'Verse 2'],
  [/\bhooks?\b|\bchorus(es)?\b/, 'hook'],
  [/\bverses?\b/, 'verse'],
  [/\bintro\b/, 'intro'],
  [/\boutro\b/, 'outro'],
  [/\bbridge\b/, 'bridge'],
];

const FRAMING_WORDS: [RegExp, Framing][] = [
  [/\b(close[- ]?ups?|closeups?|get closer|tighter)\b/, 'close'],
  [/\b(wide shot|go wide|wider|full body|head to toe)\b|\bwide\b(?! (open|awake))/, 'wide'],
  [/\b(medium( shot)?|waist[- ]up|mid shot)\b/, 'medium'],
];

const EFFECT_WORDS: [RegExp, FxEffectId][] = [
  [/\b(shake|shakes|shaking)\b/, 'shake'],
  [/\b(flash|flashes|strobe|strobes)\b/, 'flash'],
  [/\b(glitch|glitches)\b/, 'glitch'],
  [/\b(vhs|grain)\b/, 'vhs'],
  [/\brgb\b|\bchromatic\b/, 'rgbSplit'],
  [/\b(zoom|zooms|punch-?ins?)\b/, 'punchIn'],
  [/\b(stutter|stutters|freeze|hold)\b/, 'stutter'],
  [/\b(lyrics|captions|words on screen)\b/, 'kineticLyrics'],
];

const PACK_WORDS: [RegExp, FxPackId][] = [
  [/\bdrill\b/, 'drill'],
  [/\btrap\b/, 'trapHype'],
  [/\bmelodic\b/, 'melodic'],
  [/\bboom ?bap\b/, 'boomBap'],
  [/\bdark\b/, 'dark'],
];

/** Reads what the artist typed into commands. Rule-based; Claude does the same job when the server is connected. */
export function parseCommands(input: string, p: Project): AgentCommand[] {
  const text = ` ${input.toLowerCase().replace(/[^a-z0-9\s'-]/g, ' ').replace(/\s+/g, ' ')} `;
  const stage = currentStage(p)?.id;
  const out: AgentCommand[] = [];

  if (/\b(shuffle|re-?roll|different cut|another cut|recut)\b/.test(text)) out.push({ type: 'reshuffle' });

  // Touch-ups: "reshoot scene 2", "new background for scene 3", "make it the full song", "remake b-roll 2".
  const reshoot = text.match(/\b(re-?shoot|shoot again|redo|re-?do|re-?record|record again)\b[^.]*?\bscene (\d+)\b|\bscene (\d+)\b[^.]*?\b(re-?shoot|again|over)\b/);
  const background = text.match(/\b(new|different|another|change|swap)\b[^.]*?\b(background|location|place|set|world)\b[^.]*?\bscene (\d+)\b|\bscene (\d+)\b[^.]*?\b(new|different|another|change|swap)\b[^.]*?\b(background|location|place|set|world)\b/);
  if (background) out.push({ type: 'newBackground', scene: Number(background[3] ?? background[4]) });
  else if (reshoot) out.push({ type: 'reshootScene', scene: Number(reshoot[2] ?? reshoot[3]) });
  if (/\b(full|whole|entire|rest of the) (song|track)\b/.test(text) && /\b(make|turn|do|go|extend|want|shoot|let'?s|finish)\b/.test(text) && !LOCATION_WORDS.some(([re]) => re.test(text))) out.push({ type: 'makeFull' });
  const remake = text.match(/\b(remake|redo|re-?do|swap|another|new)\b[^.]*?\bb-?roll (\d+)\b|\bb-?roll (\d+)\b[^.]*?\b(again|remake|swap|over)\b/);
  if (remake) out.push({ type: 'remakeBroll', n: Number(remake[2] ?? remake[3]) });

  // Shots: "make scene 2 a close-up", "go wide on scene 3", "low angle for scene 1".
  const shotScene = text.match(/\bscene (\d+)\b/);
  const framing = FRAMING_WORDS.find(([re]) => re.test(text))?.[1];
  const angle: ShotAngle | undefined = /\blow angle\b|\bfrom below\b/.test(text) ? 'low' : /\bhigh angle\b|\bfrom above\b/.test(text) ? 'high' : undefined;
  if (shotScene && !background && (framing || angle)) {
    const n = Number(shotScene[1]);
    const current = p.guides?.[n - 1]?.framing ?? p.shotCalls?.[scenesOf(p)[n - 1]?.section.id ?? '']?.framing ?? 'medium';
    out.push({ type: 'setShot', scene: n, framing: framing ?? current, ...(angle ? { angle } : {}) });
  }

  const redo = text.match(/\b(redo|rerun|re-?do|again)\b.*?\bshot (\d+)\b|\bshot (\d+)\b.*?\b(redo|again|over)\b/);
  if (redo) out.push({ type: 'redoShot', n: Number(redo[2] ?? redo[3]) });

  if (stage === 'switch' && /\b(approve|keep) (all|them|everything|the shots)\b|\bthey('re| are) good\b|\blooks? good\b/.test(text)) out.push({ type: 'approveShots' });

  if (/\bautopilot off\b|\bask me (first|before)\b|\bstop (and|to) ask\b/.test(text)) out.push({ type: 'setAutonomy', autonomy: 'ask' });
  else if (/\bautopilot( back)? on\b|\bstop asking\b|\bjust (do|run) it all\b|\bhandle it\b/.test(text)) out.push({ type: 'setAutonomy', autonomy: 'auto' });

  if (/\b(no|skip|drop|without|kill) (the )?b-?roll\b/.test(text)) out.push({ type: 'skipBroll' });

  // Looks: "beach for the hook", "put the verses in the alley".
  const location = LOCATION_WORDS.find(([re]) => re.test(text));
  if (location && !/\bb-?roll\b|\bshot of\b|\bcutaway\b/.test(text)) {
    const section = SECTION_WORDS.find(([re]) => re.test(text));
    out.push({ type: 'setLook', section: section ? section[1] : 'all', location: location[1] });
  }

  // Effects: intensity, single effects, packs.
  if (/\b(unhinged|go crazy|crazier|way more|max(ed)? out)\b/.test(text)) out.push({ type: 'setFxIntensity', intensity: 'Unhinged' });
  else if (/\b(more|harder|heavier|turn (it )?up)\b.*\b(effects?|fx|vfx|hits?)\b|\b(more|harder) (effects?|fx|vfx)\b/.test(text)) {
    out.push({ type: 'setFxIntensity', intensity: INTENSITIES[Math.min(2, INTENSITIES.indexOf(p.fx.intensity) + 1)] });
  } else if (/\b(clean(er)?|less|fewer|tone (it )?down|calm(er)?|subtle)\b.*\b(effects?|fx|vfx|hits?|it)\b|\bkeep it clean\b/.test(text)) {
    out.push({ type: 'setFxIntensity', intensity: INTENSITIES[Math.max(0, INTENSITIES.indexOf(p.fx.intensity) - 1)] });
  }
  for (const [re, effect] of EFFECT_WORDS) {
    if (!re.test(text)) continue;
    const off = new RegExp(`\\b(no|remove|kill|drop|lose|without|turn off|take out|less)\\b[^.]*${re.source}`).test(text);
    const on = new RegExp(`\\b(add|more|turn on|with|give me|put)\\b[^.]*${re.source}`).test(text);
    if (off) out.push({ type: 'toggleEffect', effect, on: false });
    else if (on) out.push({ type: 'toggleEffect', effect, on: true });
  }
  const pack = PACK_WORDS.find(([re]) => re.test(text));
  if (pack && /\b(pack|effects?|fx|vfx|style|vibe|grade)\b/.test(text)) out.push({ type: 'setFxPack', pack: pack[1] });

  if (stage === 'shoot' && /\b(that'?s a wrap|done (recording|shooting)|cut it|wrap it)\b/.test(text)) out.push({ type: 'wrapShoot' });
  if (stage === 'edit' && /\b(lock it|lock the edit|ship it|it'?s done|that'?s it)\b/.test(text)) out.push({ type: 'lockEdit' });
  if (stage === 'looks' && !p.planApproved && out.length === 0 && /\b(run it|send it|let'?s go|do it|go ahead|looks? good|bet|start)\b/.test(text)) out.push({ type: 'run' });

  // "My cousin Dre is filming", "it's just me".
  const films = text.match(/\b(?:my )?(?:friend|homie|homeboy|homegirl|cousin|brother|sister|bro|boy|girl|girlfriend|boyfriend|wife|husband|mom|dad|buddy|manager)(?: [a-z]+)?(?: is|'s| will| gonna| going to| can)?(?: be)? (?:filming|recording me|holding the (?:phone|camera)|on (?:the )?camera|shooting (?:me|it|this))\b/);
  if (films) out.push({ type: 'setCrew', friend: true });
  // "It's on my gimbal", "the stand tracks my face".
  else if (/\b(?:gimbal|face[- ]?track\w*|(?:track|follow|turn)(?:s|ing)? (?:with )?(?:me|my face)|(?:stand|tripod) that (?:tracks|follows|turns))\b/.test(text)) out.push({ type: 'setCrew', friend: false, follows: true });
  else if (/\b(?:filming (?:it )?(?:myself|alone|by myself)|it'?s just me|just me (?:today|here|on this)|phone(?:'s| is)? on a (?:stand|tripod))\b/.test(text)) out.push({ type: 'setCrew', friend: false });

  if (out.length === 0) {
    const idea = routeIdea(input);
    if (idea === 'broll' && !p.broll.approved) out.push({ type: 'idea', stage: 'broll', text: input.trim() });
    else if (idea) out.push({ type: 'idea', stage: idea, text: input.trim() });
  }
  return out;
}

/** Answers questions that are not commands: time, cost, what's next. */
function smallTalk(p: Project, input: string): string {
  const text = input.toLowerCase();
  if (/(how long|how much time|when.*done|eta)/.test(text)) {
    if (p.job) return `${p.job.label}. About ${Math.max(1, Math.round((1 - p.job.progress) * 100))}% to go.`;
    return 'Nothing is rendering right now.';
  }
  if (/(cost|credit|price|pay|how much)/.test(text)) {
    // What it costs the studio to render stays behind the scenes; the artist hears their own price.
    const opens = switchOpens(p);
    return `Your first hook's free. After that it's ${usd(PRICE.hook)} for a hook and ${usd(PRICE.video)} for a whole video shot where you are, paid when you save it. A game or an anime is ${usd(PRICE.anime)} for 15 seconds and ${usd(PRICE.anime30)} for 30. ${opens ? '' : `Somewhere new is ${usd(PRICE.minute)} a minute. `}1440p and 4K add ${usd(PRICE.size)} for each half minute. Touch-ups are free, and nothing renews.`;
  }
  if (/\b(what'?s next|what now|next step|where are we)\b/.test(text)) {
    const next = nextActions(p).primary?.label;
    return next ? `Next: ${next}.` : p.job ? `${p.job.label}. I'll keep going when it's back.` : "We're wrapped.";
  }
  const next = nextActions(p).primary?.label;
  return next ? `Heard. When you're ready: ${next}.` : "Heard. I'm on it.";
}

/** Demo-mode chat: the artist's message, whatever it changed, and the director's reply. */
export function respond(p: Project, input: string): Project {
  const text = input.trim();
  if (!text) return p;
  return replyLocally(addUserMessage(p, text), text);
}

/** The built-in director's answer to a line that is already in the chat. */
export function replyLocally(p: Project, text: string): Project {
  let next = p;
  const commands = parseCommands(text, next);
  if (commands.length === 0) return addDirectorMessage(next, smallTalk(next, text));
  const notes: string[] = [];
  for (const cmd of commands) {
    const res = applyCommand(next, cmd);
    next = res.project;
    notes.push(res.note);
  }
  const said = notes.filter(Boolean).join(' ');
  return said ? addDirectorMessage(next, said) : next;
}

/** Applies commands that came back from Claude, then posts its reply with any notes about what could not change. */
export function applyReply(p: Project, reply: string, commands: AgentCommand[]): Project {
  let next = p;
  const blocked: string[] = [];
  const opened: string[] = [];
  for (const cmd of commands) {
    const res = applyCommand(next, cmd);
    next = res.project;
    if (!res.ok) blocked.push(res.note);
    // A touch-up says exactly what it opened and what stays; Claude's reply stays short.
    else if (TOUCH_UPS.has(cmd.type) && res.note) opened.push(res.note);
  }
  // White label backstop: the reply never names a model or company, even if Claude slips.
  return addDirectorMessage(next, plainWords([reply.trim(), ...opened, ...blocked].filter(Boolean).join(' ')));
}

/**
 * One turn of a call with the director: what the artist said, what the director said back, and the
 * changes that came with it. Both lines were said out loud already, so they're marked and never read
 * again. Anything the app has to add (what a touch-up opened, what couldn't change) is a line of its
 * own, after the change, for the director to pass on.
 */
export function applyCallTurn(p: Project, turn: { said?: string; reply?: string; commands?: AgentCommand[] }): Project {
  let next = p;
  const said = turn.said?.trim();
  const reply = turn.reply?.trim();
  if (said) next = addUserMessage(next, said, { call: true });
  if (reply) next = addDirectorMessage(next, plainWords(reply), { call: true });
  const notes: string[] = [];
  for (const cmd of turn.commands ?? []) {
    const res = applyCommand(next, cmd);
    next = res.project;
    if (!res.ok || (TOUCH_UPS.has(cmd.type) && res.note)) notes.push(res.note);
  }
  const added = plainWords(notes.filter(Boolean).join(' '));
  return added ? addDirectorMessage(next, added) : next;
}

const TOUCH_UPS = new Set<AgentCommand['type']>(['reshootScene', 'newBackground', 'makeFull']);

// ---------- Budget ----------

export interface Budget {
  /** Frames that go through the switch, handles included. */
  switchFrames: number;
  switchCredits: number;
  referenceCredits: number;
  brollSeconds: number;
  brollCredits: number;
  totalCredits: number;
}

/**
 * What the plan costs to render in Beeble credits, at the project's switch resolution. Renders kept
 * from an earlier version and b-roll clips already made cost nothing again, so they don't count.
 */
export function estimateBudget(p: Project): Budget {
  const shots = (p.shots.length ? p.shots : buildShots(p)).filter((s) => !s.reused);
  let switchFrames = 0;
  let credits = 0;
  // Before the switch these are the shots it would send, which skip the seconds under planned cutaways.
  for (const s of shots) {
    switchFrames += s.frames;
    credits += switchCredits(s.frames, p.switchSettings.resolution);
  }
  const looks = new Set(Object.values(p.looks).map((l) => `${l.location}:${l.prompt}`));
  const referenceCredits = looks.size * REFERENCE_CREDITS;
  const kept = p.broll.ideas.filter((i) => i.keep && i.at !== undefined && !i.clipId && (i.status === 'idea' || !p.versions?.length));
  const brollSeconds = kept.reduce((sum, i) => sum + Math.ceil(i.durationSec), 0);
  const brollCredits = kept.reduce((sum, i) => sum + Math.ceil(i.durationSec) * BROLL_CREDITS_PER_SEC[i.model], 0);
  return { switchFrames, switchCredits: credits, referenceCredits, brollSeconds, brollCredits, totalCredits: credits + referenceCredits + brollCredits };
}

export { LOCATIONS };

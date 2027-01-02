import { coverage, partOpen, videoLength, videoRange } from './actions';
import { estimateBudget } from './agent';
import { animeStep } from './anime';
import { crewFor } from './crew';
import { formatTime, nextActions } from './director';
import { formatSummary } from './formats';
import { onSetFor } from './onSet';
import { planNotesFor } from './planTalk';
import { canFix, fixesUp, fixState, noBroll } from './fixes';
import { isRealLook, isSceneLocked, readScene, scenesOf, switchOpens } from './production';
import { shownFor } from './shown';
import { currentStage, stageStatus } from './stages';
import type { Project } from './types';

/**
 * The project as the director (Claude) sees it: everything it needs to answer and act, nothing it doesn't.
 * Kept small on purpose; it is sent with every chat message.
 */
export function summarize(p: Project): Record<string, unknown> {
  // Drawn, not shot: none of the stages, takes or scenes mean anything here.
  if (p.anime) {
    const { style, seconds, idea, title, world, shots, ride, hero } = p.anime;
    return { title: p.title, kind: 'anime snippet: no camera, made on its own page', anime: { step: animeStep(p.anime), style, seconds, idea, ride, hero: hero.who === 'me' ? 'the artist, from their photo' : hero.picked ? 'made up' : 'not picked yet: that comes first', wearing: hero.asked, title, world, shots: shots.map((s) => s.beat).filter(Boolean) }, song: p.song ? { title: p.song.title, bpm: p.song.bpm } : undefined };
  }
  const stage = currentStage(p);
  const sections = p.song?.sections ?? [];
  const label = (id: string) => sections.find((s) => s.id === id)?.label ?? id;
  const shots = p.shots;
  const budget = estimateBudget(p);
  return {
    title: p.title,
    vibe: p.vibe,
    formats: p.formats,
    video: p.song ? { length: videoLength(p), from: Math.round(videoRange(p).start), to: Math.round(videoRange(p).end), placed: p.takes.length > 0 || !p.length } : undefined,
    brief: p.brief,
    autonomy: p.autonomy,
    pipeline: p.pipeline,
    stage: stage ? { id: stage.id, status: stageStatus(p, stage.id), next: nextActions(p).primary?.label } : { id: 'wrapped' },
    job: p.job ? { stage: p.job.stage, label: p.job.label, percent: Math.round(p.job.progress * 100) } : undefined,
    song: p.song
      ? {
          title: p.song.title,
          bpm: p.song.bpm,
          seconds: Math.round(p.song.durationSec),
          hasLyrics: p.song.lyrics.length > 0,
          // Its words, while the video's still being talked about, and whether it's still being listened to.
          // Until something's shot the part can move, and they name it by its words.
          words: !p.planApproved || p.hook || partOpen(p) ? wordsOf(p) : undefined,
          listening: p.songReadState === 'reading' || undefined,
          // Scenes are the plan's units; "Before" and "After" are song outside the video.
          sections: sections.map((s) => ({ id: s.id, label: s.label, kind: s.scene ? 'scene' : s.kind, start: Math.round(s.start), end: Math.round(s.end) })),
        }
      : undefined,
    takes: p.takes.map((t) => ({
      n: t.n,
      label: t.label,
      angle: t.angle,
      from: Math.round(t.start),
      to: Math.round(t.end),
      source: t.source,
      linedUpBy: t.sync,
      note: t.flag,
      scene: t.scene === undefined ? undefined : t.scene + 1,
      // What the director said when it watched the take.
      review: t.review ? { verdict: t.review.verdict, note: t.review.note.slice(0, 160) } : undefined,
    })),
    songCovered: `${Math.round(coverage(p) * 100)}%`,
    ownClips: p.clips.length,
    cut: { shots: p.cut.segments.length, uncovered: p.cut.segments.filter((s) => !s.takeId).length, locked: p.cut.locked },
    looks: Object.fromEntries(
      Object.entries(p.looks).map(([id, look]) => [
        label(id),
        {
          location: look.location,
          prompt: look.prompt.slice(0, 140),
          references: look.refs.length,
          // Kept as shot: no switch for this scene.
          real: isRealLook(p, look) || undefined,
          spot: look.spot,
          stage: look.stage?.slice(0, 160),
        },
      ]),
    ),
    planApproved: p.planApproved,
    // While it's being planned: what they've said, what's still to ask, and whether it's ready to lock.
    plan: planNotesFor(p),
    // A video they showed the director, what it saw in it, and what they want from it.
    shown: p.planApproved ? undefined : shownFor(p),
    wants: p.wants,
    // Set when a friend is holding the phone: the director is talking to two people.
    crew: crewFor(p),
    // What they hold in place of the real thing, and what gets changed on screen once it's shot.
    props: p.standIns,
    canFix: canFix(p) || undefined,
    fixes: p.fixes?.map((f) => ({ what: f.what, state: fixState(p, f) })),
    fixesNow: fixesUp(p) || undefined,
    noBroll: noBroll(p) || undefined,
    // While it's being shot: the scene that's up, which step it's on, and how it's set up.
    onSet: onSetFor(p),
    // The fast one: a single take of the part that hits, shot where they are, finished when they keep it.
    hook: p.hook || undefined,
    // Said the way it's on their screen, so the director names the same seconds.
    hookPart: p.hook ? { from: formatTime(videoRange(p).start), to: formatTime(videoRange(p).end) } : undefined,
    // They've shot one before: same spot, and the one thing to do better this time.
    lastTime: p.lastTime,
    switch: {
      model: p.switchSettings.model,
      maxFrames: p.switchSettings.maxFrames,
      resolution: p.switchSettings.resolution,
      shots: shots.length,
      rendering: shots.filter((s) => s.status === 'queued' || s.status === 'rendering').length,
      back: shots.filter((s) => s.status === 'ready').length,
      approved: shots.filter((s) => s.status === 'approved').length,
      failed: shots.filter((s) => s.status === 'failed').map((s) => ({ n: s.n, error: s.error })),
      notes: shots.filter((s) => s.flag).map((s) => ({ n: s.n, note: s.flag })),
    },
    broll: p.broll.ideas.map((i) => ({
      shot: i.shot,
      at: i.at === undefined ? undefined : Math.round(i.at),
      seconds: Math.round(i.durationSec * 10) / 10,
      status: i.status,
      keep: i.keep,
      by: i.clipId ? 'artist clip' : i.mine || i.fromInbox ? 'artist' : 'director',
      coversGap: i.cover || undefined,
      noRoom: i.bumped || undefined,
      model: i.model,
    })),
    effects: { pack: p.fx.pack, intensity: p.fx.intensity, on: Object.entries(p.fx.effects).filter(([, on]) => on).map(([id]) => id) },
    edit: { built: p.final.builds > 0, locked: p.final.locked },
    exported: p.exportState.done,
    ideas: p.ideas.map((i) => ({ stage: i.stage, text: i.text })),
    // 'real': the artist shoots where they are. No backgrounds, no switch.
    backgrounds: p.backgrounds ?? 'new',
    // Set while scenes can't be switched into new places: when that opens.
    switchOpens: switchOpens(p),
    // What they're making: a pro music video, a live performance or a snippet, and its setup.
    format: formatSummary(p),
    // The walkaround: the artist's real spots as the director saw them.
    scout: p.scout ? { spots: p.scout.spots, pitch: p.scout.pitch.slice(0, 400), said: p.scout.said?.slice(0, 300) } : undefined,
    // How the song reads, and songs it sounds like with what their videos do: inspiration only.
    songRead: p.songRead
      ? {
          // Really listened to, not only measured on the phone.
          heard: p.songRead.source === 'live' || undefined,
          genres: p.songRead.genres,
          moods: p.songRead.moods.map((m) => m.name),
          energy: p.songRead.energyLevel,
          voice: p.songRead.voice,
          themes: p.songRead.themes,
          // What's loud in the beat, as the players it would take.
          band: p.songRead.band,
          songs: p.songRead.similar.map((r) => ({ title: r.title, artist: r.artist, match: r.match ?? 'sound', why: r.why, sample: r.sample || undefined, video: r.sample ? undefined : r.takeaways })),
        }
      : undefined,
    about: p.songAbout?.trim() ? p.songAbout.trim().slice(0, 240) : undefined,
    scenes: scenesOf(p).map((sc) => {
      // What the director reads to call each scene's shot: its words and how hard the song hits there.
      const read = readScene(p, sc);
      const guide = p.guides?.[sc.index];
      const call = p.shotCalls?.[sc.section.id];
      return {
        n: sc.index + 1,
        from: Math.round(sc.section.start),
        to: Math.round(sc.section.end),
        takes: p.takes.filter((t) => t.scene === sc.index).length,
        shot: isSceneLocked(p, sc.index),
        background: isRealLook(p, sc.look) ? 'kept as shot' : sc.look?.locationLocked ? 'locked' : 'open',
        switched: !isRealLook(p, sc.look),
        spot: sc.look?.spot,
        framing: guide?.framing ?? call?.framing,
        angle: guide ? guide.angle : call?.angle,
        framedBy: guide?.by ?? call?.by,
        lyrics: read.words ? read.words.slice(0, 200) : undefined,
        energy: read.energy,
      };
    }),
    versions: (p.versions ?? []).map((v) => ({ n: v.n, part: v.part, changes: v.changes })),
    keptRenders: p.renders?.length ?? 0,
    // How much there is to make, never what it costs: the price is the export's own (live/prices.ts).
    toRender: { switchSeconds: Math.round(budget.switchFrames / 30), brollSeconds: budget.brollSeconds },
  };
}

/** The song's words with the second each line lands: all of it for a plan, the part itself for a hook. */
function wordsOf(p: Project): { at: number; line: string }[] | undefined {
  const { start, end } = videoRange(p);
  const lines = (p.song?.lyrics ?? [])
    .filter((l) => l.words.length && (!p.hook || (l.words[0].t >= start - 1 && l.words[0].t < end)))
    .map((l) => ({ at: Math.round(l.words[0].t), line: l.words.map((w) => w.text).join(' ').slice(0, 120) }))
    .slice(0, 70);
  return lines.length ? lines : undefined;
}

/** The last few chat lines, for the director's memory of the conversation. */
export function recentChat(p: Project, n = 10): { from: 'user' | 'director'; text: string }[] {
  return p.messages
    .filter((m) => m.from !== 'system')
    .slice(-n)
    .map((m) => ({ from: m.from as 'user' | 'director', text: m.text.slice(0, 400) }));
}

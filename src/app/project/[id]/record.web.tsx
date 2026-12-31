import { useLocalSearchParams } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { Button } from '@/components/Button';
import { DirectorAvatar } from '@/components/director/DirectorAvatar';
import { Reveal } from '@/components/director/Reveal';
import { TakeVerdict } from '@/components/director/TakeVerdict';
import { BitCard, BitSetUp, ShoesLine } from '@/components/record/BitCard';
import { useProCamera } from '@/components/record/proCamera';
import { RecorderChrome, type RecorderPhase } from '@/components/record/RecorderChrome';
import { useLight } from '@/components/record/useLight';
import { goBack } from '@/components/Screen';
import { T } from '@/components/T';
import { showToast } from '@/components/Toast';
import { friendFilms, moveLine } from '@/engine/crew';
import { cssFilter } from '@/engine/cameraLooks';
import { bitsOf, bitUp } from '@/engine/bits';
import { hookCall } from '@/engine/hook';
import { recordLabel, setCameraLook, takesFor } from '@/engine/production';
import { useApp, useProject } from '@/engine/store';
import type { CameraLookId, Song } from '@/engine/types';
import { hasSaved } from '@/engine/versions';
import { cameraAllowed, howToAllow, sayWhy, WHY } from '@/lib/allowCamera';
import { stayAwake } from '@/lib/awake';
import { addRecorded } from '@/lib/footage';
import { haptic } from '@/lib/haptics';
import { aimTake } from '@/lib/aim';
import { hearPart } from '@/lib/hear';
import { cutHookNow, nextStep } from '@/lib/runSet';
import { pauseCall, resumeCall } from '@/live/call';
import { directorCanSee, reviewTake } from '@/live/session';
import { useTakeRange } from '@/lib/takeRange';
import { audioContext, outputLag, playPrimed, primeElement, scheduleClick, songUrl, songWave } from '@/media/audio.web';
import { readyToCut, restCuts, roomOf } from '@/media/cutouts';
import { facesFrom, glance, glanceEvery, readyToLook, type Glance } from '@/media/faces.web';
import { dropParts, markRolling, rollingTake, savePart } from '@/media/library.web';
import { cameraSupported, CameraSession, grabStill, recordingMime, type Facing } from '@/media/recorder.web';
import { holdTakePlayer } from '@/media/takeAudio.web';
import { saveRecording } from '@/media/takes.web';
import { isUnsaved } from '@/media/unsaved';
import { color, radius, space } from '@/theme/tokens';

const NO_CAMERA = {
  title: "The camera can't open here",
  body: 'Open the app in Chrome or Safari and allow the camera. You can also upload clips you already shot from the Shoot stage.',
};
/** They said no, or it was off already. One line for how to turn it on, and a button that asks again. */
const denied = () => ({
  title: "Your camera's off for this site",
  body: howToAllow(navigator.userAgent),
  onRetry: () => {
    // Once it's been told no, a page has to be opened again before the browser asks again. Everything's saved. A take
    // that was going to start by itself waits for the button this time.
    const url = new URL(window.location.href);
    url.searchParams.delete('roll');
    window.location.replace(url.href);
  },
});

/** Started without a tap, the artist's on their mark already: at least this long before the count. */
const GET_SET_SEC = 2.4;
/** How long the camera keeps rolling after the song gets to the end of the take. Under a second, so it never reaches the next shot. */
const TAIL_MS = 700;
/** The longest a take waits for its close-ups before it plays back. */
const FACES_MS = 900;

/** How far behind a clock on the wall the sound's clock can fall before the count goes on without it. */
const CLOCK_MS = 1000;

/**
 * Waits for moments on the sound's clock, so the clicks and the song are on one. A phone can stop that clock (a call, Siri,
 * the camera taking the mic), and then they'd never come: the count goes by the wall instead, a second late and in time.
 */
function countOn(ac: AudioContext): (at: number, cancelled: () => boolean) => Promise<void> {
  const [sound, wall] = [ac.currentTime, performance.now()];
  return (at, cancelled) => {
    const latest = wall + (at - sound) * 1000 + CLOCK_MS;
    return new Promise((resolve) => {
      const tick = () => (cancelled() || ac.currentTime >= at || performance.now() >= latest ? resolve() : setTimeout(tick, 6));
      tick();
    });
  };
}

function median(values: number[]): number | undefined {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * The recorder: the song plays, the camera rolls, and every take lands lined up with the track.
 * `roll=1` is the director (or the artist) calling it from the call: the take starts on its own, stops at
 * the end of the scene and goes straight back, so nobody has to touch the phone.
 */
export default function RecordScreen() {
  const { id, scene: sceneParam, roll, cam } = useLocalSearchParams<{ id: string; scene?: string; roll?: string; cam?: string }>();
  const sceneIndex = sceneParam !== undefined && sceneParam !== '' ? Number(sceneParam) : undefined;
  const hands = roll === '1';
  const lens: Facing = cam === 'back' ? 'environment' : 'user';
  const project = useProject(id);
  const apply = useApp((s) => s.apply);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const sessionRef = useRef<CameraSession | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  /** Bumped to cancel a count-in or a take that is still starting. */
  const runRef = useRef(0);
  const takeRef = useRef<{ startedPerf: number; samples: number[]; glances: Glance[]; from: number } | null>(null);
  const [phase, setPhase] = useState<RecorderPhase>(() => (cameraSupported() ? 'opening' : 'blocked'));
  const [blocked, setBlocked] = useState<{ title: string; body: string; onRetry?: () => void } | undefined>(() => (cameraSupported() ? undefined : NO_CAMERA));
  /** The browser's about to ask for the camera. */
  const [asking, setAsking] = useState(false);
  const [beat, setBeat] = useState(4);
  const [songTime, setSongTime] = useState(0);
  const [facing, setFacing] = useState<Facing>(lens);
  const [songReady, setSongReady] = useState(false);
  const [peaks, setPeaks] = useState<number[] | undefined>(project?.song?.peaks);
  const [listening, setListening] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  /** The take the director is looking at, with what they thought of it on screen. */
  const [watched, setWatched] = useState<{ takeId: string; watching: boolean }>();
  /** The take that's playing itself back, raw and then finished. The camera's off for it: a phone plays the song properly again. */
  const [revealing, setRevealing] = useState<string>();
  /** The camera going by on the dial. */
  const [passing, setPassing] = useState<CameraLookId>();

  const window = useWindowDimensions();
  const song = project?.song;
  const take = useTakeRange(project, sceneIndex, (fn) => project && apply(project.id, fn));
  const { from, to } = take;
  const songEnd = song?.durationSec ?? 0;
  const n = project?.takes.length ?? 0;
  const hook = !!project?.hook;
  const light = useLight(videoRef, hook && phase === 'idle' && !revealing);
  // Their first one: the picture, one line and the red button. The camera's own controls come once they've made one.
  const firstEver = useApp((s) => !hasSaved(Object.values(s.projects)));
  // Shot in a few bits, there's something to set up first, and the next bit's up as soon as one's kept.
  const bit = project && bitUp(project);
  const inBits = !!project && bitsOf(project).length > 0;
  const bare = hook && firstEver && !inBits;
  const [setUp, setSetUp] = useState(() => inBits && !project?.takes.length);
  /** Sliding it to another part of the song, which is only up for changing before the first one's in. */
  const [sliding, setSliding] = useState(false);
  const moving = sliding && !project?.takes.length;
  const pro = useProCamera({
    videoRef,
    stream,
    mirrored: facing === 'user',
    formats: project?.formats ?? [],
    recording: phase === 'recording',
    elapsedSec: Math.max(0, songTime - from),
    hidden: phase === 'opening' || phase === 'blocked',
  });

  // What finds their face, and what cuts them out of the room, are small files: here before they roll.
  useEffect(() => {
    void readyToLook();
    readyToCut();
  }, []);
  // While it rolls, the camera gets the whole phone.
  const rolling = phase === 'countin' || phase === 'recording';
  useEffect(() => {
    restCuts(rolling);
    return () => restCuts(false);
  }, [rolling]);
  // A phone that locks itself mid-take loses the take.
  useEffect(() => stayAwake('record'), []);

  // The director's call steps aside while the camera rolls (the recorder needs the mic and the song
  // plays), and comes back after, saying whatever it noticed about the takes.
  useEffect(() => {
    pauseCall();
    return () => resumeCall();
  }, []);

  // Camera: open while there's something to shoot, close on the way out and while a take plays back.
  const off = !!revealing;
  useEffect(() => {
    let live = true;
    if (off || !cameraSupported()) return;
    const attach = (next: MediaStream) => {
      setStream(next);
      const el = videoRef.current;
      if (!el) return;
      el.srcObject = next;
      void el.play().catch(() => {});
    };
    const open = async () => {
      await sayWhy(() => live && setAsking(true));
      if (!live) return undefined;
      return CameraSession.open(lens);
    };
    open().then(
      (session) => {
        if (!session) return;
        cameraAllowed();
        if (!live) return session.close();
        setAsking(false);
        sessionRef.current = session;
        session.onStream = attach;
        attach(session.stream);
        setPhase('idle');
      },
      (err: DOMException) => {
        if (!live) return;
        setAsking(false);
        setBlocked(err?.name === 'NotAllowedError' || err?.name === 'SecurityError' ? denied() : NO_CAMERA);
        setPhase('blocked');
      },
    );
    return () => {
      live = false;
      runRef.current += 1;
      sessionRef.current?.close();
      sessionRef.current = null;
    };
  }, [lens, off]);

  // The song, loaded and ready before the first take. Keyed on the audio, so placing the video doesn't reload it.
  const audioId = song?.audioId;
  const source = song?.source;
  useEffect(() => {
    if (!audioId || !source) return;
    const track = { audioId, source } as Song;
    let live = true;
    const hold = holdTakePlayer();
    const audio = hold.el;
    audioRef.current = audio;
    void songUrl(track).then((url) => {
      if (!live || !url) return;
      audio.src = url;
      setSongReady(true);
    });
    // The rough waveform shows right away; the close-up one takes over once the song is decoded.
    void songWave(track)
      .then((p) => live && p.length && setPeaks(p))
      .catch(() => {});
    return () => {
      live = false;
      hold.release();
      audioRef.current = null;
    };
  }, [audioId, source]);

  /** The take that's being kept on disk while it rolls. */
  const rollingKey = useRef<string>(undefined);
  const settled = () => {
    const kept = rollingTake();
    rollingKey.current = undefined;
    markRolling(undefined);
    if (kept) void dropParts(kept.key, kept.parts);
  };

  const stop = async () => {
    const session = sessionRef.current;
    const audio = audioRef.current;
    const take = takeRef.current;
    if (!session || !audio || !take || !project || !song || !session.recording) return;
    takeRef.current = null;
    setPhase('saving');
    const still = videoRef.current ? grabStill(videoRef.current) : {};
    audio.pause();
    // While it's being saved: where their face was all through it, for the close-ups.
    const faces = facesFrom(take.glances);
    try {
      const raw = await session.stop();
      // Where the song was when the first frame was written, by the recorder's clock.
      const clockStart = median(take.samples) ?? take.from;
      const rec = await saveRecording(raw, song, clockStart, still, outputLag());
      roomOf(rec.mediaId, take.glances);
      apply(project.id, (p) => addRecorded(p, rec, take.from, false, sceneIndex));
      // They slid it to another part of the song: that part's words get heard now, while they watch the take.
      if (hook) hearPart(project.id);
      settled();
      haptic.success();
      // The director watches it and says keep it or run it back.
      const latest = useApp.getState().projects[project.id];
      const saved = latest?.takes.at(-1);
      const seen = !!saved && directorCanSee(latest);
      if (saved) void aimTake(project.id, saved.id, faces);
      if (saved && seen) {
        setWatched({ takeId: saved.id, watching: true });
        void reviewTake(project.id, saved.id).finally(() => setWatched((w) => (w?.takeId === saved.id ? { ...w, watching: false } : w)));
      }
      // Long enough to be something: it plays back by itself, straight from the camera and then finished. Rolling
      // by voice through a whole shoot, that's for the first one: after it the director wants the next scene.
      if (saved && saved.end - saved.start >= 4 && (!hands || hook || latest.takes.length === 1)) {
        // The finished half of it has close-ups in it. They're nearly always found by now.
        await Promise.race([faces, new Promise((r) => setTimeout(r, FACES_MS))]);
        setPhase('opening');
        setRevealing(saved.id);
        return;
      }
      if (hands) {
        // Back to the director, who's watching it as the call comes back on.
        goBack(`/project/${project.id}`);
        return;
      }
      if (!seen) showToast(isUnsaved(rec.mediaId) ? `Got take ${n + 1}, but your browser couldn't store it. Save the original from the video's page before you close it.` : `Take ${n + 1} saved and lined up with the song`);
    } catch {
      showToast('That take could not be saved. Try again.');
    }
    setPhase('idle');
  };
  /** Since when the song has been stopped mid-take (a call came in, headphones came out). */
  const quietSince = useRef(0);
  /** Since when the take has been past its end. */
  const overSince = useRef(0);
  const onTick = useEffectEvent(() => {
    const audio = audioRef.current;
    const take = takeRef.current;
    if (!audio || !take) return;
    const t = audio.currentTime;
    setSongTime(t);
    if (audio.paused && !audio.ended) {
      quietSince.current ||= performance.now();
      // Try once to pick it back up; if the phone keeps the song stopped, save what we have.
      if (performance.now() - quietSince.current > 900) return void stop();
      void audio.play().catch(() => {});
    } else {
      quietSince.current = 0;
    }
    const rolledFor = (performance.now() - take.startedPerf) / 1000;
    if (take.samples.length < 12 && !audio.paused && t > take.from) take.samples.push(t - rolledFor);
    if (videoRef.current && rolledFor >= (take.glances.at(-1)?.t ?? 0) + glanceEvery(to - take.from)) {
      const seen = glance(videoRef.current, rolledFor);
      if (seen) take.glances.push(seen);
    }
    // The camera rolls a moment past the end: the artist hears the song a little late (more so on
    // Bluetooth), so the last bar is still being performed when the song gets there.
    if (t >= to - 0.03 || audio.ended) {
      overSince.current ||= performance.now();
      if (performance.now() - overSince.current >= TAIL_MS) void stop();
    }
  });

  useEffect(() => {
    if (phase !== 'recording') return;
    const timer = setInterval(onTick, 80);
    return () => clearInterval(timer);
  }, [phase]);

  // Listening: the song plays from where the take starts, so the artist hears the spot.
  const onListenTick = useEffectEvent(() => {
    const audio = audioRef.current;
    if (!audio) return;
    setSongTime(audio.currentTime);
    if (audio.paused || audio.currentTime >= songEnd - 0.03) {
      audio.pause();
      setListening(false);
    }
  });
  useEffect(() => {
    if (!listening) return;
    const timer = setInterval(onListenTick, 80);
    return () => clearInterval(timer);
  }, [listening]);
  const stopListening = () => {
    if (!listening) return;
    audioRef.current?.pause();
    setListening(false);
  };
  // Sliding along the song: it plays from under the finger, seamlessly, and keeps playing after.
  const lastSeek = useRef(0);
  const scrub = (t: number) => {
    const audio = audioRef.current;
    if (!audio || phase !== 'idle') return;
    const at = Math.max(0, Math.min(songEnd - 0.5, t));
    setSongTime(at);
    const now = performance.now();
    if (now - lastSeek.current > 45) {
      lastSeek.current = now;
      audio.currentTime = at;
    }
    if (audio.paused) {
      void audio.play().then(
        () => setListening(true),
        () => {},
      );
    }
  };

  const listen = () => {
    const audio = audioRef.current;
    if (!audio || phase !== 'idle') return;
    if (listening) return stopListening();
    audio.currentTime = from;
    setSongTime(from);
    void audio.play().then(
      () => setListening(true),
      () => showToast('The song could not play. Check that this tab is allowed to play sound.'),
    );
  };

  const record = async () => {
    const session = sessionRef.current;
    const audio = audioRef.current;
    if (!session || !audio || !song || phase !== 'idle') return;
    setListening(false);
    setWatched(undefined);
    const run = (runRef.current += 1);
    const cancelled = () => runRef.current !== run;
    const ac = audioContext();
    const beatSec = 60 / song.bpm;
    audio.pause();
    audio.currentTime = from;
    // Inside the tap, so the phone lets the song start on its own after the count-in.
    primeElement(audio);
    setSongTime(from);
    // Rolled by voice, there's a bar or two to get set before the count.
    const lead = hands ? 4 * Math.ceil(GET_SET_SEC / (4 * beatSec)) : 0;
    setBeat(lead ? 5 : 4);
    setPhase('countin');
    haptic.beat();

    // Four clicks on the audio clock, then the song lands on the next beat.
    const first = ac.currentTime + 0.15 + lead * beatSec;
    for (let k = 0; k < 4; k++) scheduleClick(first + k * beatSec, k === 0);
    const downbeat = first + 4 * beatSec;
    const until = countOn(ac);
    for (let k = lead ? 0 : 1; k < 4; k++) {
      void until(first + k * beatSec, cancelled).then(() => {
        if (cancelled()) return;
        setBeat(4 - k);
        haptic.beat();
      });
    }

    // Each second goes to disk as it's written: a tab that dies mid-take still has it when they're back.
    const key = Date.now().toString(36);
    const { width, height, fps } = session.settings();
    session.onPart = (blob, part) => {
      const now = takeRef.current;
      const songAt = (now && median(now.samples)) ?? from - 0.3;
      void savePart(key, part, blob).then((ok) => {
        // Saved for good, or called off, before this got here.
        if (!ok || rollingKey.current !== key) return;
        markRolling({ key, projectId: project!.id, scene: sceneIndex, type: blob.type || recordingMime() || 'video/webm', width, height, fps, songAt, parts: part + 1 });
      });
    };
    rollingKey.current = key;

    // The camera rolls just before the downbeat so the first frame is never late.
    await until(downbeat - 0.3, cancelled);
    if (cancelled()) return;
    try {
      await session.start(to - from);
    } catch {
      showToast('The camera could not start recording.');
      setPhase('idle');
      return;
    }
    takeRef.current = { startedPerf: performance.now(), samples: [], glances: [], from };
    audio.pause();
    audio.currentTime = from;
    await until(downbeat - 0.02, cancelled);
    if (cancelled()) return;
    try {
      await playPrimed(audio);
    } catch {
      // A take with no song can't be lined up, so nothing is kept.
      takeRef.current = null;
      await session.stop().catch(() => undefined);
      settled();
      showToast('The song could not start. Check that this tab is allowed to play sound, then record again.');
      setPhase('idle');
      return;
    }
    quietSince.current = 0;
    overSince.current = 0;
    haptic.confirm();
    setPhase('recording');
  };

  // Rolled from the call: it goes as soon as the camera's open and the song is in. Once: a take called off
  // is called off, and the button's there for the next one.
  const rolled = useRef(false);
  const rollNow = useEffectEvent(() => void record());
  useEffect(() => {
    if (!hands || rolled.current || phase !== 'idle' || !songReady) return;
    rolled.current = true;
    rollNow();
  }, [hands, phase, songReady]);

  if (!project || !song) {
    return (
      <View style={{ flex: 1, backgroundColor: color.stage, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
        <T v="body" c="smoke">
          Pick a song first.
        </T>
        <Button label="Back" variant="quiet" onPress={() => goBack()} />
      </View>
    );
  }

  /** Called off during the count-in: nothing was recorded. */
  const cancel = () => {
    if (phase !== 'countin') return;
    runRef.current += 1;
    takeRef.current = null;
    audioRef.current?.pause();
    if (sessionRef.current?.recording) void sessionRef.current.stop().catch(() => undefined);
    settled();
    haptic.select();
    setPhase('idle');
  };

  const flip = async () => {
    const session = sessionRef.current;
    if (!session || phase !== 'idle') return;
    try {
      await session.flip();
      setFacing(session.facing);
    } catch {
      showToast("The other camera didn't open, so you're still on this one.");
    }
  };

  // Held the wrong way, the sides of the picture get cropped off to fit: say so before the take.
  const tall = project.formats[0] === '9:16' || project.formats[0] === '4:5';
  const handheld = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  const turn =
    handheld && window.width !== window.height && tall !== window.height > window.width
      ? tall
        ? "Turn your phone upright. This one's vertical."
        : "Turn your phone sideways. This one's wide. If the picture doesn't turn with it, switch off your phone's rotation lock."
      : undefined;
  const played = revealing ? project.takes.find((t) => t.id === revealing) : undefined;
  if (played) {
    const again = () => {
      setWatched(undefined);
      setRevealing(undefined);
      // Called by voice, the next one goes by itself too, as soon as the camera's back.
      rolled.current = false;
    };
    return (
      <Reveal
        project={project}
        take={played}
        watching={watched?.takeId === played.id && watched.watching}
        onAgain={again}
        onKeep={() => {
          // A hook's one take is the whole video. A scene's is locked on its page, or on the call.
          if (hook || inBits) nextStep(project.id, played.id);
          else goBack(`/project/${project.id}`);
          // There's another bit to shoot: the camera's right back on.
          const after = useApp.getState().projects[project.id];
          if (inBits && after && bitUp(after) && !after.shootLocked) again();
        }}
        // Called by voice, nobody's near the phone: the director comes back on and asks. A hook stays up: it's the
        // whole video, and it's theirs to say yes to.
        onOver={hands && !hook ? () => goBack(`/project/${project.id}`) : undefined}
      />
    );
  }
  /** What's in is enough. A scene of a planned video gets locked on its page. */
  const enough = () => (hook ? cutHookNow(project.id) : goBack(`/project/${project.id}`));
  const seen = watched && phase === 'idle' ? project.takes.find((t) => t.id === watched.takeId) : undefined;
  const seenN = seen ? (sceneIndex === undefined ? seen.n : project.takes.filter((t) => t.scene === seen.scene).findIndex((t) => t.id === seen.id) + 1) : 0;

  return (
    <View style={{ flex: 1 }}>
      <RecorderChrome
        phase={phase}
        beat={beat}
        song={song}
        songTime={songTime}
        from={from}
        to={to}
        takes={project.takes}
        planned={project.takePlan[n]}
        first={take.first}
        latest={take.latest}
        endOf={take.endOf}
        scenes={take.scenes}
        presets={take.presets}
        note={take.note}
        turn={turn}
        peaks={peaks}
        blocked={blocked}
        listening={listening}
        onListen={phase === 'blocked' ? undefined : listen}
        onSlide={scrub}
        onStartAt={(t) => {
          const at = take.startFrom(t);
          // The song keeps playing from the exact spot the take starts, so you hear it.
          const audio = audioRef.current;
          if (audio && !audio.paused) audio.currentTime = at;
          setSongTime(at);
          haptic.select();
          return at;
        }}
        onPreset={(t) => {
          take.startExact(t);
          const audio = audioRef.current;
          if (audio && !audio.paused) audio.currentTime = t;
          setSongTime(t);
          haptic.select();
        }}
        onTrimStart={(t) => {
          take.trimStart(t);
          haptic.select();
        }}
        onTrimEnd={(t) => {
          take.trimEnd(t);
          haptic.select();
        }}
        onStartHere={() => {
          const t = audioRef.current?.currentTime ?? songTime;
          stopListening();
          take.startHere(t);
          haptic.select();
        }}
        onCancel={cancel}
        onRecord={() => void record()}
        onStop={() => void stop()}
        onFlip={phase === 'blocked' ? undefined : () => void flip()}
        onClose={() => goBack(`/project/${project.id}`)}
        sceneLabel={sceneIndex !== undefined && !hook ? recordLabel(project, sceneIndex) : undefined}
        cue={friendFilms(project) && sceneIndex !== undefined && project.guides?.[sceneIndex] ? moveLine(project.guides[sceneIndex]) : undefined}
        takeNumber={sceneIndex !== undefined ? takesFor(project, sceneIndex).length + 1 : undefined}
        camera={
          bare
            ? undefined
            : {
                value: project.cameraLook,
                // The viewfinder turns with the dial; the project gets the one it stops on.
                onPass: setPassing,
                onPick: (id) => apply(project.id, (p) => setCameraLook(p, id)),
              }
        }
        viewfinder={bare || inBits ? undefined : pro.viewfinder}
        status={bare ? undefined : pro.status}
        tools={bare || inBits ? undefined : pro.tools}
        readout={bare ? undefined : pro.readout}
        simple={hook || inBits}
        clear={inBits && !moving}
        bare={bare}
        why={asking ? WHY : undefined}
        says={
          inBits ? (
            <BitCard project={project} light={light} moving={moving} onMove={() => setSliding((on) => !on)} onShow={() => setSetUp(true)} onEnough={enough} />
          ) : hook ? (
            <View style={[styles.says, bare && styles.saysBare]}>
              <DirectorAvatar size={bare ? 48 : 40} />
              <T v={bare ? 'heading' : 'callout'} style={styles.flex} accessibilityLiveRegion="polite">
                {hookCall(project, light)}
              </T>
            </View>
          ) : undefined
        }>
        <video
          ref={videoRef}
          muted
          playsInline
          autoPlay
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            // Pro mode shows the whole recorded frame, the way a camera monitor does.
            objectFit: pro.fit,
            background: '#000',
            // A selfie preview reads like a mirror; the saved take is not flipped.
            transform: facing === 'user' ? 'scaleX(-1)' : undefined,
            // The camera look, live. The take itself is saved ungraded.
            filter: cssFilter(passing ?? project.cameraLook),
          }}
        />
        {bit && phase === 'idle' && !moving && bit.doing !== 'headDown' ? <ShoesLine /> : null}
      </RecorderChrome>
      {setUp && inBits && phase !== 'countin' && phase !== 'recording' ? <BitSetUp project={project} scene={sceneIndex ?? 0} onClose={() => setSetUp(false)} /> : null}
      {seen ? <TakeVerdict take={seen} n={seenN} watching={!!watched?.watching} onUse={() => goBack(`/project/${project.id}`)} onAgain={() => setWatched(undefined)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  says: { flexDirection: 'row', alignItems: 'center', gap: space.m, width: '100%', maxWidth: 420, padding: space.m, borderRadius: radius.m, backgroundColor: 'rgba(7,7,10,0.72)', borderWidth: 1, borderColor: color.hairlineStrong },
  saysBare: { alignSelf: 'center', marginBottom: space.s },
  flex: { flex: 1, minWidth: 0 },
});

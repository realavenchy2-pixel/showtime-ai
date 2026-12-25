import { useState } from 'react';

import { moveVideo, videoRange } from '@/engine/actions';
import { scenesOf } from '@/engine/production';
import { endFor, homePart, latestStart, partNote, settleEnd, settleStart, startPresets, startsVideo } from '@/engine/takePart';
import type { Project } from '@/engine/types';

/**
 * Where the next take starts and stops. It opens on what the take is for; the artist can slide the
 * song, drag either bar or tap a preset, and record from anywhere. Before the first take the start is
 * also where the whole video starts, so sliding it moves the video (`move` applies that).
 */
export function useTakeRange(p: Project | undefined, sceneIndex: number | undefined, move: (fn: (p: Project) => Project) => void) {
  const [startAt, setStartAt] = useState<number | undefined>();
  const [endAt, setEndAt] = useState<number | undefined>();
  const home = p?.song ? homePart(p, sceneIndex) : { start: 0, end: 0 };
  // Where the plan had the video when the recorder opened, to come back to.
  const [opened] = useState(home.start);
  const first = !!p && startsVideo(p, sceneIndex);
  const from = first ? home.start : (startAt ?? home.start);
  const to = p?.song ? endFor(p, sceneIndex, from, endAt) : 0;

  /** Starts the take at exactly `at`. A first take takes the video with it, and an end the artist set comes along. */
  const place = (at: number): number => {
    if (!p) return at;
    if (first) {
      if (Math.abs(at - from) > 0.01) {
        move((x) => moveVideo(x, at));
        if (endAt !== undefined) setEndAt(endAt + (at - from));
      }
    } else {
      setStartAt(at);
    }
    return at;
  };

  return {
    /** True until the first take of the video: where it starts is where the video starts. */
    first,
    from,
    to,
    latest: p ? latestStart(p, sceneIndex) : 0,
    /** The part of the song that ends up in the video. */
    video: p ? videoRange(p) : { start: 0, end: 0 },
    scenes: p ? scenesOf(p).filter((s) => s.section.scene).map((s) => ({ label: `Scene ${s.index + 1}`, start: s.section.start, end: s.section.end, on: s.index === (sceneIndex ?? -1) })) : [],
    presets: p ? startPresets(p, sceneIndex, opened) : [],
    /** What the take covers when that isn't simply its scene. */
    note: p ? partNote(p, sceneIndex, { start: from, end: to }) : undefined,
    /** Where it would stop if it started at `t`, for the end bar while the song slides. */
    endOf: (t: number) => (!p ? t : first ? t + (to - from) : endFor(p, sceneIndex, t, endAt)),
    /** Start at song time `t`, on the beat. Returns the start as used. */
    startFrom: (t: number) => (p ? place(settleStart(p, sceneIndex, t)) : t),
    /** A preset: exactly where it says. */
    startExact: place,
    /** The start bar, dragged on its own: the end stays where it is. */
    trimStart: (t: number) => {
      if (!p) return;
      const at = settleStart(p, sceneIndex, t);
      if (first) {
        move((x) => moveVideo(x, at));
        setEndAt(to);
      } else {
        setStartAt(at);
        setEndAt(to);
      }
    },
    trimEnd: (t: number) => p && setEndAt(settleEnd(p, from, t)),
    /** "Start here" while the song plays. A tap lands a moment after the spot the artist heard, so it backs off first. */
    startHere: (t: number) => (p ? place(settleStart(p, sceneIndex, t - 0.25)) : t),
  };
}

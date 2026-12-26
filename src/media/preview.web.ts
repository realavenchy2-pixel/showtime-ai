import { useEffect, useRef, useState } from 'react';

import type { Song } from '@/engine/types';
import { useCall } from '@/live/callState';

import { songUrl } from './audio';

export interface SongPreview {
  playing: boolean;
  /** Song time in seconds. */
  time: number;
  ready: boolean;
  play: (from?: number) => void;
  pause: () => void;
  seek: (t: number) => void;
}

/** Plays a song so the artist can hear where things are. One player per screen. */
export function useSongPreview(song: Song | undefined, opts: { stopAt?: number } = {}): SongPreview {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [readyFor, setReadyFor] = useState<string | undefined>();
  const stopAt = useRef<number | undefined>(undefined);
  useEffect(() => {
    stopAt.current = opts.stopAt;
  });

  // The director's talking: the song makes room, and doesn't play into the mic they're listening on.
  const talking = useCall((s) => s.talking);
  useEffect(() => {
    if (talking) audioRef.current?.pause();
  }, [talking]);

  const audioId = song?.audioId;
  const source = song?.source;
  const key = audioId && source ? `${source}:${audioId}` : undefined;
  const ready = !!key && readyFor === key;
  useEffect(() => {
    if (!audioId || !source) return;
    let live = true;
    let raf = 0;
    const audio = new Audio();
    audio.preload = 'auto';
    audioRef.current = audio;
    const onReady = () => live && setReadyFor(`${source}:${audioId}`);
    void songUrl({ audioId, source } as Song).then((url) => {
      if (!live || !url) return;
      audio.src = url;
      // iPhone Safari loads nothing until the first tap on play, so it never says it can play
      // before then. The file is on hand, so play is ready as soon as it has an address.
      onReady();
    });
    const onPlay = () => live && setPlaying(true);
    const onPause = () => live && setPlaying(false);
    audio.addEventListener('canplay', onReady);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('ended', onPause);
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (audio.paused) return;
      const t = audio.currentTime;
      if (stopAt.current !== undefined && t >= stopAt.current) audio.pause();
      setTime(t);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      live = false;
      cancelAnimationFrame(raf);
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      audioRef.current = null;
    };
  }, [audioId, source]);

  return {
    playing: ready && playing,
    time: ready ? time : 0,
    ready,
    play: (from) => {
      const audio = audioRef.current;
      if (!audio) return;
      if (from !== undefined) {
        audio.currentTime = from;
        setTime(from);
      }
      // Called straight from the tap, which is what iPhone Safari needs to make sound.
      void audio.play().catch(() => {});
    },
    pause: () => audioRef.current?.pause(),
    seek: (t) => {
      const audio = audioRef.current;
      if (!audio) return;
      const to = Math.max(0, Number.isFinite(audio.duration) ? Math.min(t, audio.duration) : t);
      audio.currentTime = to;
      setTime(to);
    },
  };
}

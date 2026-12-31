import { router } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { ChevronDown, ChevronUp, Copy, Download, RefreshCcw, Share2 } from '@/components/icons';
import { bringBack, dropBack, finishByHand, handLook, handLooks, handPieces, handSteps, heldOf, oneClip, pickHandTake, placeWords, roomShot, setHeld, shotTakes, switchWords, wentOut, type Piece } from '@/engine/byHand';
import { formatTime } from '@/engine/director';
import { editFileName } from '@/engine/edits';
import { modeOf } from '@/engine/formats';
import { takesFor } from '@/engine/production';
import { useApp } from '@/engine/store';
import type { Held, Project } from '@/engine/types';
import { makeHandLook, makeRoom, takeVoiceOut } from '@/lib/byHand';
import { haptic } from '@/lib/haptics';
import { copyLink } from '@/lib/insideApp';
import { canSplit, useServer } from '@/live/session';
import { mediaBlob, mediaUrl, removeMedia, saveAllToDevice, saveToDevice } from '@/media/library';
import { makePiece, pickPiece } from '@/media/pieces';
import type { RawTake } from '@/media/types';
import { color, radius, space } from '@/theme/tokens';

import { Button } from '../Button';
import { Chips } from '../Chips';
import { ClipPlayer } from '../director/ClipPlayer';
import { Frame } from '../Frame';
import { MediaImage } from '../MediaImage';
import { Press } from '../Press';
import { Header, Screen } from '../Screen';
import { StageGlyph } from '../StageGlyph';
import { T } from '../T';
import { showToast } from '../Toast';
import { HandPlace } from './HandPlace';
import { stageStyles } from './StageChrome';

/** What a picture costs the studio, in cents, about. Taking the voice out of a hook is under one. */
const PICTURE_CENTS = 12;
/** How far off the clip that comes back can run and still be this one. */
const CLOSE_SEC = 0.3;

type Part = 'room' | 'look' | 'clip';

const saying = (how: 'shared' | 'downloaded') => (how === 'shared' ? 'Sent' : 'Saved to your downloads');

const isBand = (p: Project) => modeOf(p) === 'band';
/** What it's called wherever it's a button. */
export const kitName = (p: Project): string => (isBand(p) ? 'Put the band behind you' : 'Switch it by hand');

/**
 * The owner's, until new places open for everybody: one take, from the camera to the switch and back, on one page with
 * one button. Pick the take, everything it needs gets made at once, it goes out, and what comes back becomes the video.
 */
export function HandKit({ project }: { project: Project }) {
  const apply = useApp((s) => s.apply);
  const splits = useServer(canSplit);
  const [doing, setDoing] = useState<Part[]>([]);
  const [wrong, setWrong] = useState<Partial<Record<Part, string>>>({});
  const [part, setPart] = useState(0);
  const [clip, setClip] = useState<{ key: string; file: RawTake }>();
  const [again, setAgain] = useState(false);
  const [placing, setPlacing] = useState(false);
  const stop = useRef<AbortController>(undefined);
  useEffect(() => () => stop.current?.abort(), []);

  const take = shotTakes(project)[0];
  const piece = handPieces(project)[0] as Piece | undefined;
  const look = take && handLook(project, take.id);
  const room = roomShot(project);
  const needsRoom = isBand(project) && !!placeWords(project);
  const key = piece ? `${piece.takeId}:${piece.start.toFixed(2)}:${piece.end.toFixed(2)}` : '';
  const file = clip?.key === key ? clip.file : undefined;
  const out = !!project.byHand?.out;
  /** The project as it is this second: a button can land before the screen catches up. */
  const now = () => useApp.getState().projects[project.id] ?? project;

  const change = (fn: (p: Project) => Project) => {
    const had = handLooks(now());
    apply(project.id, fn);
    const kept = handLooks(now());
    for (const id of had) if (!kept.includes(id)) void removeMedia(id);
  };

  /** One thing getting made, with its own line and its own second try. */
  const run = async (which: Part, work: () => Promise<void>): Promise<boolean> => {
    setWrong((w) => ({ ...w, [which]: undefined }));
    setDoing((d) => [...d.filter((x) => x !== which), which]);
    const trouble = await work().then(
      () => undefined,
      (err: Error) => err?.message || "That one didn't come out.",
    );
    setDoing((d) => d.filter((x) => x !== which));
    if (trouble) setWrong((w) => ({ ...w, [which]: trouble }));
    return !trouble;
  };

  const makeClip = () =>
    run('clip', async () => {
      const mine = (stop.current = new AbortController());
      setPart(0);
      // The beat goes out with it, not their voice: whoever gets put behind them would start saying the words too.
      if (splits && !(await takeVoiceOut(project.id))) throw new Error("The vocals didn't come out this time.");
      const x = handPieces(now())[0];
      if (!x || mine.signal.aborted) return;
      const made = await makePiece(now(), x, { signal: mine.signal, onProgress: (f) => !mine.signal.aborted && setPart(f) });
      if (!mine.signal.aborted) setClip({ key: `${x.takeId}:${x.start.toFixed(2)}:${x.end.toFixed(2)}`, file: made });
    });
  const makeLook = () => run('look', () => makeHandLook(project.id, shotTakes(now())[0]));
  const makeTheRoom = () => run('room', () => makeRoom(project.id));

  /** The clip gets its beat while the pictures get made: the room first, and then them in it. */
  const getReady = async () => {
    if (!take) return;
    setAgain(false);
    apply(project.id, (p) => pickHandTake(p, take.id));
    const pictures = async () => {
      if (needsRoom && !roomShot(now()) && !(await makeTheRoom())) return;
      if (!handLook(now(), take.id)) await makeLook();
    };
    await Promise.all([pictures(), file ? undefined : makeClip()]);
    if (handLook(now(), take.id)) haptic.success();
  };

  // Back from the switch, or the phone let go of the page: the pictures are kept, and the clip gets made again by itself.
  const wantsClip = !!look && !file && !piece?.back && !doing.includes('clip') && !wrong.clip;
  const redo = useRef(makeClip);
  useEffect(() => {
    redo.current = makeClip;
  });
  useEffect(() => {
    if (wantsClip) void redo.current();
  }, [wantsClip, key]);

  // Read ahead, so the share sheet opens right on the tap.
  const lookId = look?.mediaId;
  const roomId = room?.mediaId;
  const [pictures, setPictures] = useState<{ look?: Blob; room?: Blob; of?: string }>({});
  useEffect(() => {
    let live = true;
    void Promise.all([lookId ? mediaBlob(lookId) : undefined, roomId ? mediaBlob(roomId) : undefined]).then(([a, b]) => live && setPictures({ look: a, room: b, of: `${lookId}:${roomId}` }));
    return () => {
      live = false;
    };
  }, [lookId, roomId]);

  if (!take || !piece || !oneClip(project)) {
    return (
      <Screen header={<Header title={kitName(project)} fallback={`/project/${project.id}`} />}>
        <T v="body" c="smoke">
          Shoot a take first. It shows up here.
        </T>
      </Screen>
    );
  }

  const end = (blob: Blob) => (/png/.test(blob.type) ? 'png' : 'jpg');
  const items = [
    file && { blob: file.blob, filename: editFileName(project, '1 clip, just the beat', file.extension) },
    pictures.look && { blob: pictures.look, filename: editFileName(project, '2 finished frame', end(pictures.look)) },
    needsRoom && pictures.room && { blob: pictures.room, filename: editFileName(project, '3 the room', end(pictures.room)) },
  ].filter((x): x is { blob: Blob; filename: string } => !!x);
  const of = needsRoom ? 3 : 2;
  const ready = items.length === of && !doing.length && pictures.of === `${lookId}:${roomId}`;

  const saveAll = async () => {
    const how = await saveAllToDevice(items);
    if (how === 'cancelled') return;
    haptic.success();
    apply(project.id, wentOut);
    showToast(saying(how));
  };
  const saveOne = async (item: { blob: Blob; filename: string } | undefined | false) => {
    if (!item) return;
    const how = await saveToDevice(item.blob, item.filename);
    if (how !== 'cancelled') showToast(saying(how));
  };
  const copy = () => {
    haptic.select();
    void copyLink(switchWords(now())).then((ok) => showToast(ok ? 'Words copied' : "Couldn't copy it. Try it in Safari or Chrome."));
  };
  const bring = async () => {
    try {
      const got = await pickPiece();
      if (!got) return;
      const long = piece.end - piece.start;
      if (Math.abs(got.durationSec - long) > CLOSE_SEC) {
        void removeMedia(got.mediaId);
        showToast(`That one runs ${got.durationSec.toFixed(1)} seconds and yours is ${long.toFixed(1)}. Pick the one that came back from the switch.`);
        return;
      }
      apply(project.id, (p) => bringBack(p, piece, got.mediaId));
      haptic.success();
    } catch (err) {
      showToast((err as Error)?.message || 'That file could not be opened.');
    }
  };
  const takeOut = () => {
    haptic.select();
    const id = piece.back!.id;
    const gone = piece.back!.mediaId;
    apply(project.id, (p) => dropBack(p, id));
    if (!now().handSwitches?.some((h) => h.id === id)) void removeMedia(gone);
  };
  const finish = () => {
    haptic.confirm();
    // The rest runs by itself: the cut, the words, the color and the export.
    apply(project.id, finishByHand);
    router.replace(`/project/${project.id}`);
  };

  const view = piece.back ? 'back' : again || !(look || doing.length || Object.values(wrong).some(Boolean)) ? 'pick' : 'out';
  const cents = (needsRoom && !room ? PICTURE_CENTS : 0) + (look ? 0 : PICTURE_CENTS);
  const mine = takesFor(project, take.scene ?? 0).filter((t) => t.mediaId);
  const long = piece.end - piece.start;

  return (
    <Screen
      header={<Header kicker={project.title} title={kitName(project)} fallback={`/project/${project.id}/shoot`} />}
      footer={
        view === 'back' ? (
          <>
            <Button label="Finish the video" onPress={finish} disabled={!!project.job} />
            <Button label="Take it out and try another one" variant="quiet" onPress={takeOut} disabled={!!project.job} />
          </>
        ) : view === 'pick' ? (
          <Button label={cents ? `Use this take, about ${cents + 1} cents` : 'Use this take'} onPress={() => void getReady()} />
        ) : out ? (
          <>
            <Button label="Bring it back" onPress={() => void bring()} disabled={!!project.job} />
            <Button label={ready ? `Save all ${of} again` : 'Getting your clip ready again'} variant="quiet" onPress={() => void saveAll()} disabled={!ready} />
          </>
        ) : (
          <Button label={ready ? `Save all ${of}` : doing.length ? 'Getting it ready' : `${items.length} of ${of} ready`} icon={ready ? Share2 : undefined} busy={doing.length > 0} onPress={() => void saveAll()} disabled={!ready} />
        )
      }>
      {view === 'pick' ? (
        <>
          <T v="body" c="smoke">
            Pick the one. Only you see this page.
          </T>
          <Watch mediaId={take.mediaId!} small />
          {mine.length > 1 ? (
            <Chips<string> label="Which take" value={take.id} onChange={(id) => change((p) => pickHandTake(p, id))} options={mine.map((t) => ({ value: t.id, label: `Take ${takesFor(project, take.scene ?? 0).indexOf(t) + 1}` }))} />
          ) : null}
          <View style={stageStyles.block}>
            <T v="callout">{"What's in your hand?"}</T>
            <Chips<Held>
              label="In your hand"
              value={heldOf(project)}
              onChange={(next) => change((p) => setHeld(p, next))}
              options={[
                { value: 'mic', label: 'A real mic' },
                { value: 'standIn', label: 'A stand-in' },
                { value: 'nothing', label: 'Nothing' },
              ]}
            />
          </View>
          <Press onPress={() => setPlacing((v) => !v)} style={styles.toggle} accessibilityRole="button" accessibilityState={{ expanded: placing }}>
            <T v="callout">Change the place</T>
            {placing ? <ChevronUp size={18} color={color.smoke} /> : <ChevronDown size={18} color={color.smoke} />}
          </Press>
          {placing ? <HandPlace project={project} onChange={change} /> : null}
        </>
      ) : view === 'out' ? (
        <>
          {out ? null : (
            <T v="body" c="smoke">
              {ready ? "That's everything. Tap the pictures to see them big. Not right? Make another one before you save." : 'About two minutes. Keep this page open.'}
            </T>
          )}
          <Thing
            title="1. Your clip"
            detail={doing.includes('clip') ? (part > 0.02 ? `${Math.round(part * 100)}%` : splits ? 'Taking your vocals out' : 'Getting it ready') : `${long.toFixed(1)} seconds, ${splits ? 'just the beat' : 'your song on it'}`}
            wrong={wrong.clip}
            busy={doing.includes('clip')}
            ready={!!file}
            onAgain={wrong.clip ? () => void makeClip() : undefined}
            onSave={() => void saveOne(items.find((x) => x.blob === file?.blob))}>
            <Frame kind="room" thumb={take.thumb} relit={false} rounded={false} fill />
          </Thing>
          <Thing
            title="2. Finished frame"
            detail={doing.includes('look') ? 'Making it, about a minute' : look ? 'You, already in there. The switch matches this.' : needsRoom && !room ? 'Right after the room' : 'Not made yet'}
            wrong={wrong.look}
            busy={doing.includes('look')}
            ready={!!look}
            onAgain={doing.length || (needsRoom && !room) ? undefined : () => void makeLook()}
            onSave={() => void saveOne(items.find((x) => x.blob === pictures.look))}>
            {look ? <MediaImage mediaId={look.mediaId} style={StyleSheet.absoluteFill} label="You, already in the room" /> : null}
          </Thing>
          {needsRoom ? (
            <Thing
              title="3. The room"
              detail={doing.includes('room') ? 'Making it, about a minute' : room ? 'Your band, before you step in' : 'Not made yet'}
              wrong={wrong.room}
              busy={doing.includes('room')}
              ready={!!room}
              onAgain={doing.length ? undefined : () => void makeTheRoom().then((ok) => (ok ? makeLook() : undefined))}
              onSave={() => void saveOne(items.find((x) => x.blob === pictures.room))}>
              {room ? <MediaImage mediaId={room.mediaId} style={StyleSheet.absoluteFill} label="The room with the band in it" /> : null}
            </Thing>
          ) : null}
          {ready || out ? (
            <View style={stageStyles.block}>
              <T v="heading">At the switch</T>
              {handSteps(project, splits).map((line, i) => (
                <View key={line} style={styles.line}>
                  <T v="label" c="smoke" style={styles.n}>
                    {String(i + 1)}
                  </T>
                  <T v="body" style={stageStyles.flex}>
                    {line}
                  </T>
                </View>
              ))}
              <Button label="Copy the switch words" icon={Copy} variant="secondary" onPress={copy} />
            </View>
          ) : null}
          {doing.length ? null : <Button label="Pick another take" variant="quiet" onPress={() => setAgain(true)} />}
        </>
      ) : (
        <>
          <T v="body" c="smoke">
            {`It's in, ${formatTime(piece.start)} to ${formatTime(piece.end)}. Your song, your words and the color go on next.`}
          </T>
          <Watch mediaId={piece.back!.mediaId} />
        </>
      )}
    </Screen>
  );
}

/** A clip off this phone, to watch before anything's done with it. */
function Watch({ mediaId, small }: { mediaId: string; small?: boolean }) {
  const [url, setUrl] = useState<{ id: string; url?: string }>();
  useEffect(() => {
    let live = true;
    void mediaUrl(mediaId).then((u) => live && setUrl({ id: mediaId, url: u }));
    return () => {
      live = false;
    };
  }, [mediaId]);
  return <View style={small && styles.small}>{url?.id === mediaId && url.url ? <ClipPlayer url={url.url} /> : null}</View>;
}

/** One of the things that go out: what it looks like, how far along it is, another go at it, and saving just that one. */
function Thing({ title, detail, wrong, busy, ready, onAgain, onSave, children }: { title: string; detail: string; wrong?: string; busy: boolean; ready: boolean; onAgain?: () => void; onSave: () => void; children: ReactNode }) {
  const [big, setBig] = useState(false);
  return (
    <View style={styles.thing}>
      <View style={styles.row}>
        <Press onPress={() => setBig((v) => !v)} disabled={!ready} style={styles.thumb} accessibilityLabel={big ? `${title}, smaller` : `${title}, bigger`}>
          {children}
        </Press>
        <View style={stageStyles.flex}>
          <T v="callout">{title}</T>
          <T v="caption" c={wrong ? 'accentText' : 'smoke'}>
            {wrong ?? detail}
          </T>
        </View>
        {busy ? <StageGlyph status="working" size={20} /> : null}
        {onAgain && !busy ? (
          <Press onPress={onAgain} style={styles.act} accessibilityLabel={`${title}: make another one`}>
            <RefreshCcw size={18} color={color.smoke} />
          </Press>
        ) : null}
        {ready && !busy ? (
          <Press onPress={onSave} style={styles.act} accessibilityLabel={`${title}: save it`}>
            <Download size={18} color={color.smoke} />
          </Press>
        ) : null}
      </View>
      {big ? <View style={styles.big}>{children}</View> : null}
    </View>
  );
}

/** The way in: under the takes, and on the finished video. */
export function HandDoor({ project }: { project: Project }) {
  const piece = handPieces(project)[0];
  const started = shotTakes(project)[0] && handLook(project, shotTakes(project)[0].id);
  return (
    <View style={styles.door}>
      <T v="callout">{kitName(project)}</T>
      <T v="caption" c="smoke">
        {piece?.back ? "It's in the video. Change your mind here." : started ? 'Your pictures are made. Pick up where you left off.' : "Got the one? Pick it and I'll get it ready for the switch. Only you see this."}
      </T>
      <Button label={piece?.back || started ? 'Open it' : 'Pick the take'} variant="secondary" onPress={() => router.push(`/project/${project.id}/byhand` as never)} />
    </View>
  );
}

const styles = StyleSheet.create({
  // Small enough that the takes and what's in their hand are on the screen with it.
  small: { width: 214, minHeight: 380, alignSelf: 'center' },
  toggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
  thing: { gap: space.m, padding: space.m, borderRadius: radius.m, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  thumb: { width: 54, height: 78, borderRadius: radius.s, overflow: 'hidden', backgroundColor: color.flat },
  big: { width: '100%', maxWidth: 270, aspectRatio: 9 / 16, alignSelf: 'center', borderRadius: radius.m, overflow: 'hidden', backgroundColor: color.flat },
  act: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  line: { flexDirection: 'row', gap: space.m },
  n: { width: 18 },
  door: { gap: space.m, padding: space.l, borderRadius: radius.m, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
});

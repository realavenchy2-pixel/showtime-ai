import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { Check, Copy, Download, RefreshCcw, WandSparkles } from '@/components/icons';
import { bringBack, dropBack, handLook, handLooks, handPieces, handSteps, heldOf, MIC_WORDS, placeWords, roomOf, roomsFor, setHandRoom, setHandWords, setHeld, shotTakes, switchWords, type Piece } from '@/engine/byHand';
import { formatTime } from '@/engine/director';
import { editFileName } from '@/engine/edits';
import { useApp } from '@/engine/store';
import { modeOf } from '@/engine/formats';
import type { Held, Project, Take } from '@/engine/types';
import { hasParts, partsOver } from '@/engine/parts';
import { beatFile, makeHandLook, takeVoiceOut } from '@/lib/byHand';
import { haptic } from '@/lib/haptics';
import { copyLink } from '@/lib/insideApp';
import { pool } from '@/live/runner';
import { canSplit, useServer } from '@/live/session';
import { mediaBlob, removeMedia, saveToDevice } from '@/media/library';
import { makePiece, pickPiece } from '@/media/pieces';
import type { RawTake } from '@/media/types';
import { color, radius, space, type } from '@/theme/tokens';

import { Button } from '../Button';
import { Chips } from '../Chips';
import { MediaImage } from '../MediaImage';
import { Press } from '../Press';
import { SectionTitle } from '../Screen';
import { T } from '../T';
import { showToast } from '../Toast';
import { RoomShot } from './RoomShot';
import { stageStyles } from './StageChrome';
import { WhatChanges } from './WhatChanges';

/** What one finished frame costs the studio, in cents, about. */
const FRAME_CENTS = 12;
/** Frames made at the same time. */
const AT_ONCE = 2;

/** How far off a piece that comes back can run and still be that piece. */
const CLOSE_SEC = 0.3;

const saying = (how: 'shared' | 'downloaded') => (how === 'shared' ? 'Sent' : 'Saved to your downloads');

/**
 * For the owner, until new places open for everybody. Any take, in any room: the take goes out in pieces the
 * switch can hold, each one gets switched to look like the same finished frame, and comes back to where it was shot.
 */
export function SwitchByHand({ project }: { project: Project }) {
  const apply = useApp((s) => s.apply);
  const takes = useMemo(() => shotTakes(project), [project]);
  const [made, setMade] = useState<{ key: string; file: RawTake }>();
  const [making, setMaking] = useState<{ key: string; part: number }>();
  /** The takes a finished frame's being made of right now. */
  const [looking, setLooking] = useState<string[]>([]);
  const [picked, setPicked] = useState<string>();
  const [beating, setBeating] = useState(false);
  const splits = useServer(canSplit);
  const stop = useRef<AbortController>(undefined);
  useEffect(() => () => stop.current?.abort(), []);
  if (project.isSample || project.anime || !takes.length) return null;

  const held = heldOf(project);
  const rooms = roomsFor(project);
  const place = placeWords(project);
  const take = takes.find((t) => t.id === picked) ?? takes[0];
  const look = handLook(project, take.id);
  const missing = takes.filter((t) => !handLook(project, t.id));
  // More than one take, or a band: they all have to be the same room, so there's a picture of it first.
  const roomFirst = takes.length > 1 || modeOf(project) === 'band';
  const wide = takes[0].width > takes[0].height;
  const pieces = handPieces(project);
  const back = pieces.filter((x) => x.back).length;
  const keyOf = (x: Piece) => `${x.takeId}:${x.start.toFixed(2)}`;
  /** Typing in the words ends as the button's tapped, so it reads what's there now. */
  const now = () => useApp.getState().projects[project.id] ?? project;

  /** Something about the frames changed: the ones that no longer fit go, files and all. */
  const change = (fn: (p: Project) => Project) => {
    const had = handLooks(now());
    apply(project.id, fn);
    const kept = handLooks(now());
    for (const id of had) if (!kept.includes(id)) void removeMedia(id);
  };

  const makeLook = async (which: Take[]) => {
    haptic.select();
    setLooking(which.map((t) => t.id));
    let trouble: string | undefined;
    await pool(which, AT_ONCE, async (t) => {
      await makeHandLook(project.id, t).catch((err: Error) => void (trouble ??= err?.message || "That one didn't come out. Try it again."));
      setLooking((all) => all.filter((id) => id !== t.id));
    });
    if (trouble) showToast(trouble);
    else haptic.success();
  };

  const saveLook = async () => {
    const blob = look && (await mediaBlob(look.mediaId));
    if (!blob) return showToast("That picture isn't on this device anymore. Make another one.");
    const how = await saveToDevice(blob, editFileName(project, takes.length > 1 ? `finished frame ${takes.indexOf(take) + 1} of ${takes.length}` : 'finished frame', /png/.test(blob.type) ? 'png' : 'jpg'));
    if (how !== 'cancelled') showToast(saying(how));
  };

  const make = async (x: Piece) => {
    const key = keyOf(x);
    const mine = (stop.current = new AbortController());
    setMaking({ key, part: 0 });
    // One at a time stays in memory: a whole song of them is more than a phone holds.
    setMade(undefined);
    try {
      // The beat goes out with it, not their voice: whoever gets put behind them would start saying the words too.
      await takeVoiceOut(project.id);
      if (mine.signal.aborted) return;
      const file = await makePiece(now(), x, { signal: mine.signal, onProgress: (part) => !mine.signal.aborted && setMaking({ key, part }) });
      if (!mine.signal.aborted) setMade({ key, file });
    } catch (err) {
      if (!mine.signal.aborted) showToast((err as Error)?.message || "That piece didn't come out. Try it again.");
    }
    if (!mine.signal.aborted) setMaking(undefined);
  };

  const save = async (x: Piece, file: RawTake) => {
    const how = await saveToDevice(file.blob, editFileName(project, `piece ${x.n} of ${pieces.length}`, file.extension));
    if (how === 'cancelled') return;
    haptic.success();
    showToast(saying(how));
  };

  const saveBeat = async () => {
    haptic.select();
    setBeating(true);
    const blob = await beatFile(project.id).catch(() => undefined);
    setBeating(false);
    if (!blob) return showToast("It didn't come apart this time. Try it again.");
    const how = await saveToDevice(blob, editFileName(project, 'beat, no vocals', 'wav'));
    if (how !== 'cancelled') showToast(saying(how));
  };

  const bring = async (x: Piece) => {
    try {
      const file = await pickPiece();
      if (!file) return;
      const long = x.end - x.start;
      if (Math.abs(file.durationSec - long) > CLOSE_SEC) {
        void removeMedia(file.mediaId);
        showToast(`That one runs ${file.durationSec.toFixed(1)} seconds and piece ${x.n} is ${long.toFixed(1)}. Pick the one made from piece ${x.n}.`);
        return;
      }
      apply(project.id, (p) => bringBack(p, x, file.mediaId));
      haptic.success();
      showToast(`Piece ${x.n} is in the video`);
    } catch (err) {
      showToast((err as Error)?.message || 'That file could not be opened.');
    }
  };

  /** Back to the take as it was shot. They still have the file it came from. */
  const takeOut = (x: Piece) => {
    haptic.select();
    apply(project.id, (p) => dropBack(p, x.back!.id));
    if (!now().handSwitches?.some((h) => h.id === x.back!.id)) void removeMedia(x.back!.mediaId);
  };

  const copy = (text: string, what: string) => {
    haptic.select();
    void copyLink(text).then((ok) => showToast(ok ? `${what} copied` : "Couldn't copy it. Try it in Safari or Chrome."));
  };

  return (
    <View style={stageStyles.block}>
      <SectionTitle detail="Only you see this. Any take, any room: it goes out in pieces, you switch each one, and it comes back to right where you shot it.">Switch it by hand</SectionTitle>
      <WhatChanges project={project} byHand />

      <Step n={1} title="What's in your hand?">
        <Chips<Held>
          label="In your hand"
          value={held}
          onChange={(next) => change((p) => setHeld(p, next))}
          options={[
            { value: 'mic', label: 'A real mic', detail: 'It stays' },
            { value: 'standIn', label: 'A stand-in', detail: 'It turns into a mic' },
            { value: 'nothing', label: 'Nothing', detail: 'Just your hands' },
          ]}
        />
      </Step>

      <Step n={2} title="Where does it go?" detail="Same take, any of these. Change the words to change the place.">
        <Chips<string> label="The room" value={roomOf(project)?.id} onChange={(id) => change((p) => setHandRoom(p, id))} options={rooms.map((r) => ({ value: r.id, label: r.title }))} />
        <TextInput
          key={`${roomOf(project)?.id ?? 'own'}:${project.byHand?.words ? 'theirs' : 'ours'}`}
          defaultValue={place}
          onEndEditing={(e) => apply(project.id, (p) => setHandWords(p, e.nativeEvent.text))}
          onBlur={(e) => {
            const text = (e.nativeEvent as { text?: string }).text ?? (e.target as unknown as { value?: string })?.value;
            if (text !== undefined) apply(project.id, (p) => setHandWords(p, text));
          }}
          multiline
          maxLength={1200}
          placeholder="A church basement at night, wood panels, one bulb, the band in a circle."
          placeholderTextColor={color.ash}
          style={styles.words}
          accessibilityLabel="The place, in your words"
        />
        {roomFirst && place ? <RoomShot project={project} /> : null}
      </Step>

      <Step
        n={3}
        title={takes.length > 1 ? 'Make a finished frame for each take' : 'Make the finished frame'}
        detail={
          !place
            ? 'Pick where it goes first.'
            : looking.length
              ? 'Making it now. About a minute each.'
              : look
                ? 'You in the new place. Not right? Make another one before you switch anything.'
                : `One picture of you, from ${takes.length > 1 ? 'each take' : 'this take'}, already in there. It goes with every piece${takes.length > 1 ? ' of that take' : ''}, so the room and the band never change. About ${FRAME_CENTS} cents${takes.length > 1 ? ' each' : ''} of your studio's balance.`
        }>
        {takes.length > 1 ? (
          <Chips<string>
            label="Which take"
            value={take.id}
            onChange={setPicked}
            options={takes.map((t, i) => ({ value: t.id, label: `Take ${i + 1}`, detail: looking.includes(t.id) ? 'Making it' : handLook(project, t.id) ? 'Made' : 'Not made yet' }))}
          />
        ) : null}
        {missing.length > 1 && !looking.length ? <Button label={`Make all ${missing.length}, about ${missing.length * FRAME_CENTS} cents`} icon={WandSparkles} variant="secondary" disabled={!place} onPress={() => void makeLook(missing)} /> : null}
        <View style={styles.look}>
          {look ? (
            <View style={[styles.picture, { aspectRatio: wide ? 16 / 9 : 9 / 16 }, wide ? styles.pictureWide : styles.pictureTall]}>
              <MediaImage mediaId={look.mediaId} style={StyleSheet.absoluteFill} label="The finished frame" />
            </View>
          ) : null}
          <View style={[stageStyles.flex, styles.lookSide]}>
            {look ? <Button label="Save the frame" icon={Download} variant="secondary" disabled={looking.includes(take.id)} onPress={() => void saveLook()} /> : null}
            {looking.includes(take.id) || look || missing.length < 2 ? (
              <Button
                label={looking.includes(take.id) ? 'Making it' : look ? 'Make another one' : 'Make the frame'}
                icon={looking.includes(take.id) ? undefined : look ? RefreshCcw : WandSparkles}
                busy={looking.includes(take.id)}
                disabled={!place || looking.length > 0}
                variant={look ? 'quiet' : 'secondary'}
                onPress={() => void makeLook([take])}
              />
            ) : null}
          </View>
        </View>
      </Step>

      <Step n={4} title={back ? `${back} of ${pieces.length} pieces switched` : pieces.length === 1 ? 'Switch it' : `Switch all ${pieces.length} pieces`}>
        {handSteps(project, splits).map((line) => (
          <View key={line} style={styles.line}>
            <View style={styles.dot} />
            <T v="caption" c="smoke" style={stageStyles.flex}>
              {line}
            </T>
          </View>
        ))}
        {splits ? (
          <Button
            label={beating ? 'Taking your voice out' : hasParts(project.song, partsOver(project)) ? 'Save the beat, no vocals' : 'Get the beat with no vocals'}
            icon={beating ? undefined : Download}
            busy={beating}
            variant="quiet"
            onPress={() => void saveBeat()}
          />
        ) : null}
        <Button label="Copy the switch words" icon={Copy} variant="secondary" onPress={() => copy(switchWords(now()), 'Switch words')} />
        {pieces.map((x) => {
          const key = keyOf(x);
          const ready = made?.key === key ? made.file : undefined;
          const mine = making?.key === key;
          return (
            <View key={key} style={styles.piece}>
              <View style={styles.pieceTop}>
                <T v="callout">{`Piece ${x.n}${takes.length > 1 ? `, ${takes.find((t) => t.id === x.takeId)?.label.toLowerCase()}` : ''}`}</T>
                <T v="caption" c="smoke" style={styles.tabular}>{`${formatTime(x.start)} to ${formatTime(x.end)}`}</T>
              </View>
              {x.words ? (
                <T v="caption" c="ash" numberOfLines={1}>
                  {`"${x.words}"`}
                </T>
              ) : null}
              <View style={styles.acts}>
                {x.back ? (
                  <>
                    <View style={[styles.act, styles.on]}>
                      <Check size={14} color={color.stage} strokeWidth={3} />
                      <T v="micro" c="stage">
                        Switched
                      </T>
                    </View>
                    <Press onPress={() => takeOut(x)} disabled={!!project.job} style={styles.act} accessibilityLabel={`Take piece ${x.n} out and go back to the take`}>
                      <T v="micro">Take it out</T>
                    </Press>
                  </>
                ) : (
                  <>
                    <Press onPress={() => void (ready ? save(x, ready) : make(x))} disabled={!!making} style={[styles.act, ready && styles.on]} accessibilityLabel={ready ? `Save piece ${x.n}` : `Get piece ${x.n} ready`}>
                      <T v="micro" c={ready ? 'stage' : 'chalk'}>
                        {mine ? `${Math.round(making.part * 100)}%` : ready ? 'Save it' : 'Get it ready'}
                      </T>
                    </Press>
                    <Press onPress={() => void bring(x)} disabled={!!making || !!project.job} style={styles.act} accessibilityLabel={`Bring piece ${x.n} back`}>
                      <T v="micro">Bring it back</T>
                    </Press>
                  </>
                )}
              </View>
            </View>
          );
        })}
      </Step>

      {held === 'nothing' ? null : (
        <Step n={5} title="Mic still looks off?" detail="Run that piece through the fill before you bring it back: paint over just the mic and paste these.">
          <Button label="Copy the mic words" icon={Copy} variant="secondary" onPress={() => copy(MIC_WORDS, 'Mic words')} />
        </Step>
      )}
    </View>
  );
}

function Step({ n, title, detail, children }: { n: number; title: string; detail?: string; children: ReactNode }) {
  return (
    <View style={styles.step}>
      <View style={styles.stepTop}>
        <View style={styles.n}>
          <T v="micro">{n}</T>
        </View>
        <View style={[stageStyles.flex, styles.stepWords]}>
          <T v="callout">{title}</T>
          {detail ? (
            <T v="caption" c="smoke">
              {detail}
            </T>
          ) : null}
        </View>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  step: { gap: space.m, paddingTop: space.m },
  stepTop: { flexDirection: 'row', gap: space.m },
  stepWords: { gap: 2, paddingTop: 1 },
  n: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairline },
  // 16, or a phone zooms in on it.
  words: { ...type.body, fontSize: 16, color: color.chalk, minHeight: 132, padding: space.m, borderRadius: radius.m, backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairline, textAlignVertical: 'top' },
  look: { flexDirection: 'row', gap: space.l },
  picture: { borderRadius: radius.s, overflow: 'hidden', backgroundColor: color.flat },
  pictureTall: { width: 118 },
  pictureWide: { width: 170 },
  lookSide: { gap: space.s, justifyContent: 'center' },
  line: { flexDirection: 'row', gap: space.m },
  dot: { width: 4, height: 4, borderRadius: 2, marginTop: 8, backgroundColor: color.ash },
  piece: { gap: space.s, padding: space.l, borderRadius: radius.m, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
  pieceTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.m },
  tabular: { fontVariant: ['tabular-nums'] },
  acts: { flexDirection: 'row', gap: space.s, paddingTop: space.xs },
  act: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 40, paddingHorizontal: space.m, borderRadius: radius.pill, borderWidth: 1, borderColor: color.hairlineStrong },
  on: { backgroundColor: color.chalk, borderColor: color.chalk },
});

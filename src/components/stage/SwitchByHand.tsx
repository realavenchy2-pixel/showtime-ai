import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { Check, Copy, Download, RefreshCcw, WandSparkles } from '@/components/icons';
import { bringBack, dropBack, handPieces, handSteps, heldOf, MIC_WORDS, placeWords, roomOf, roomsFor, setHandRoom, setHandWords, setHeld, shotTakes, switchWords, type Piece } from '@/engine/byHand';
import { formatTime } from '@/engine/director';
import { editFileName } from '@/engine/edits';
import { useApp } from '@/engine/store';
import type { Held, Project } from '@/engine/types';
import { makeHandLook } from '@/lib/byHand';
import { haptic } from '@/lib/haptics';
import { copyLink } from '@/lib/insideApp';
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
import { stageStyles } from './StageChrome';
import { WhatChanges } from './WhatChanges';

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
  const [looking, setLooking] = useState(false);
  const stop = useRef<AbortController>(undefined);
  useEffect(() => () => stop.current?.abort(), []);
  if (project.isSample || project.anime || !takes.length) return null;

  const held = heldOf(project);
  const rooms = roomsFor(project);
  const look = project.byHand?.look;
  const place = placeWords(project);
  const wide = takes[0].width > takes[0].height;
  const pieces = handPieces(project);
  const back = pieces.filter((x) => x.back).length;
  const keyOf = (x: Piece) => `${x.takeId}:${x.start.toFixed(2)}`;
  /** Typing in the words ends as the button's tapped, so it reads what's there now. */
  const now = () => useApp.getState().projects[project.id] ?? project;

  /** Something about the frame changed: one that no longer fits goes, file and all. */
  const change = (fn: (p: Project) => Project) => {
    apply(project.id, fn);
    if (look && now().byHand?.look?.mediaId !== look.mediaId) void removeMedia(look.mediaId);
  };

  const makeLook = async () => {
    haptic.select();
    setLooking(true);
    try {
      await makeHandLook(project.id, takes[0]);
      haptic.success();
    } catch (err) {
      showToast((err as Error)?.message || "That one didn't come out. Try it again.");
    }
    setLooking(false);
  };

  const saveLook = async () => {
    const blob = look && (await mediaBlob(look.mediaId));
    if (!blob) return showToast("That picture isn't on this device anymore. Make another one.");
    const how = await saveToDevice(blob, editFileName(project, 'finished frame', /png/.test(blob.type) ? 'png' : 'jpg'));
    if (how !== 'cancelled') showToast(saying(how));
  };

  const make = async (x: Piece) => {
    const key = keyOf(x);
    const mine = (stop.current = new AbortController());
    setMaking({ key, part: 0 });
    // One at a time stays in memory: a whole song of them is more than a phone holds.
    setMade(undefined);
    try {
      const file = await makePiece(project, x, { signal: mine.signal, onProgress: (part) => !mine.signal.aborted && setMaking({ key, part }) });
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
      </Step>

      <Step n={3} title="Make the finished frame" detail={!place ? 'Pick where it goes first.' : looking ? 'Making it now. About a minute.' : look ? 'You in the new place. Not right? Make another one before you switch anything.' : "One picture of you, from this take, already in there. It goes with every piece, so the room and the band never change. About 15 cents of your studio's balance."}>
        <View style={styles.look}>
          {look ? (
            <View style={[styles.picture, { aspectRatio: wide ? 16 / 9 : 9 / 16 }, wide ? styles.pictureWide : styles.pictureTall]}>
              <MediaImage mediaId={look.mediaId} style={StyleSheet.absoluteFill} label="The finished frame" />
            </View>
          ) : null}
          <View style={[stageStyles.flex, styles.lookSide]}>
            {look ? <Button label="Save the frame" icon={Download} variant="secondary" disabled={looking} onPress={() => void saveLook()} /> : null}
            <Button label={looking ? 'Making it' : look ? 'Make another one' : 'Make the frame'} icon={looking ? undefined : look ? RefreshCcw : WandSparkles} busy={looking} disabled={!place} variant={look ? 'quiet' : 'secondary'} onPress={() => void makeLook()} />
          </View>
        </View>
      </Step>

      <Step n={4} title={back ? `${back} of ${pieces.length} pieces switched` : pieces.length === 1 ? 'Switch it' : `Switch all ${pieces.length} pieces`}>
        {handSteps(project).map((line) => (
          <View key={line} style={styles.line}>
            <View style={styles.dot} />
            <T v="caption" c="smoke" style={stageStyles.flex}>
              {line}
            </T>
          </View>
        ))}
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

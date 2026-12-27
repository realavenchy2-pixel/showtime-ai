import { describe, expect, it } from 'vitest';

import { buildComposition, takeReveal } from '../../media/composition';
import { addTake, approvePlan, createProject, setFormat, settle } from '../actions';
import { bandFigure } from '../../components/bandFigure';
import { BAND, bandNames, bandOf, toggleBand } from '../band';
import { bringBack, dropBack, handPieces, handSteps, MIC_WORDS, PIECE_FPS, piecesOf, placeWords, roomOf, roomsFor, setHandLook, setHandRoom, setHandWords, setHeld, shotTakes, switchWords, whatChanges } from '../byHand';
import { lockPlan } from '../brief';
import { revealPlans } from '../edits';
import { storyboard } from '../storyboard';
import { cutsAngles } from '../angles';
import { isOneTake, placeFor } from '../formats';
import { writePlan } from '../planTalk';
import { formatBrief, scenesOf, setBackgrounds, setLiveSongRead } from '../production';
import { DEMO_TRACKS, songFromDemo } from '../samples';
import { frameWidth } from '../shots';
import type { Project } from '../types';
import { recipeOf } from '../versions';

const fresh = (): Project => settle(createProject({ song: songFromDemo(DEMO_TRACKS[0]), formats: ['9:16'], path: 'ai', approveEachStep: false }));
const heard = (p: Project, band?: { player: string; plays: string }[]) =>
  setLiveSongRead(p, { genres: ['Rap'], moods: [], energyLevel: 'high', energyMoves: false, voice: 'high', similar: [], band });

describe('live band', () => {
  it('puts who is in the song behind them, in one take', () => {
    const p = setFormat(heard(fresh(), [{ player: 'bass', plays: 'The 808, long and heavy' }, { player: 'kazoo', plays: 'No' }, { player: 'strings', plays: 'The melody' }]), { mode: 'band', preset: 'patio' });
    expect(bandOf(p)).toEqual(['bass', 'strings']);
    expect(isOneTake(p)).toBe(true);
    expect(scenesOf(p)).toHaveLength(1);
    expect(placeFor(setBackgrounds(p, 'new'))).toMatch(/brick wall.*electric bass.*violinist/s);
    // For real, the band is whoever shows up: nothing is promised.
    expect(placeFor(setBackgrounds(p, 'real'))).not.toMatch(/violinist/);
    // One wide take still gets its closer angles.
    expect(cutsAngles({ ...p, fx: { ...p.fx, angles: true } })).toBe(true);
  });

  it('starts from the usual three until the song is heard, and keeps what the artist picked after', () => {
    let p = setFormat(fresh(), { mode: 'band', preset: 'bar' });
    expect(bandNames(bandOf(p))).toBe('Drummer, bass and keys');
    p = setFormat(p, { ...p.format!, band: toggleBand(p, 'dj') });
    expect(bandOf(p)).toEqual(['drums', 'bass', 'keys', 'dj']);
    expect(bandOf(heard(p, [{ player: 'horns', plays: 'Stabs' }]))).toEqual(['drums', 'bass', 'keys', 'dj']);
    // Never nobody.
    const alone = setFormat(p, { ...p.format!, band: ['drums'] });
    expect(toggleBand(alone, 'drums')).toEqual(['drums']);
  });

  it('cuts to the hands on the instruments, a bar at a time, when the band is built around them', () => {
    const plan = (p: Project) => lockPlan(p, { brief: '', length: 'full' });
    const full = (p: Project) => ({ ...p, length: 'full' as const });
    const made = plan(full(setBackgrounds(setFormat(fresh(), { mode: 'band', preset: 'bar' }), 'new')));
    const hands = made.broll.ideas.filter((i) => i.id.startsWith('band-'));
    expect(hands.map((i) => i.id)).toEqual(['band-drums', 'band-bass', 'band-keys']);
    expect(hands.every((i) => /close-up/i.test(i.shot) && /no faces/.test(i.shot) && /small old bar/.test(i.shot))).toBe(true);
    const bar = 240 / made.song!.bpm;
    const placed = hands.filter((i) => i.at !== undefined);
    expect(placed.length).toBeGreaterThan(0);
    for (const i of placed) expect(i.durationSec).toBeLessThan(bar * 2);
    // Nothing else of the director's in there.
    expect(made.broll.ideas.filter((i) => !i.id.startsWith('band-') && !i.mine && !i.fromInbox && !i.clipId && !i.cover)).toHaveLength(0);
    // Shot for real, the band is whoever came: they're there to turn on, and off until then.
    const real = plan(full(setBackgrounds(setFormat(fresh(), { mode: 'band', preset: 'bar' }), 'real')));
    expect(real.broll.ideas.filter((i) => i.id.startsWith('band-')).every((i) => !i.keep)).toBe(true);
    const asked = plan(full(setBackgrounds(setFormat(fresh(), { mode: 'band', preset: 'bar', closeUps: true }), 'real')));
    expect(asked.broll.ideas.some((i) => i.id.startsWith('band-') && i.keep)).toBe(true);
  });

  it('leaves room behind the artist for everybody in it, and says so', () => {
    const p = lockPlan(setBackgrounds(setFormat(fresh(), { mode: 'band', preset: 'patio' }), 'new'), { brief: '', length: 'snippet' });
    const guide = p.guides![0];
    expect(guide.band).toEqual(['drums', 'bass', 'keys']);
    expect(guide.backroomM).toBeGreaterThan(2);
    expect(guide.steps[0]).toMatch(/real mic/i);
    // Nobody's told to hold a broom: what's in their hand is up to them.
    expect(guide.props).toHaveLength(0);
    const solo = lockPlan(setBackgrounds(setFormat(fresh(), { mode: 'live', preset: 'stage' }), 'new'), { brief: '', length: 'snippet' });
    expect(solo.guides![0].band).toBeUndefined();
  });

  it('keeps everybody in the picture, upright or sideways', () => {
    for (const format of ['9:16', '16:9'] as const) {
      const p = lockPlan({ ...setBackgrounds(setFormat(fresh(), { mode: 'band', preset: 'patio' }), 'new'), formats: [format] }, { brief: '', length: 'snippet' });
      const guide = p.guides![0];
      expect(!!guide.upright).toBe(format === '9:16');
      for (const { id } of BAND) {
        const all = [bandFigure(id, guide)].flatMap((f) => [f.head, ...f.body.flatMap((s) => s.points), ...f.gear.flatMap((s) => s.points)]);
        const seen = all.filter(([x, , z]) => Math.abs(x) < frameWidth(guide.camera.z - z, guide.lensMm, guide.upright) / 2);
        // The ones at the edges are half in it, on purpose.
        expect(seen.length / all.length, `${id} in ${format}`).toBeGreaterThan(0.3);
      }
    }
  });

  it('is called a live band everywhere it gets said', () => {
    const p = lockPlan(setBackgrounds(setFormat({ ...fresh(), length: 'full' }, { mode: 'band', preset: 'bar' }), 'new'), { brief: '', length: 'full' });
    expect(formatBrief(p)).toMatch(/live band performance, one take: Old bar session\. The band: Drummer, bass and keys\./);
    const board = storyboard(p);
    expect(board).toMatchObject({ title: 'Live band', oneTake: true });
    expect(board.frames.filter((f) => f.kind === 'cutaway').every((f) => /^The (drummer|bass|keys)$/.test(f.title))).toBe(true);
    const said = p.messages.map((m) => m.text).join(' ');
    expect(said).toMatch(/one take, start to finish/);
    expect(said).not.toMatch(/one scene at a time/);
  });

  it('gets written down from the talk', () => {
    const p = writePlan(fresh(), { setup: 'loft', band: ['drums', 'horns'] });
    expect(p.format).toMatchObject({ mode: 'band', preset: 'loft', band: ['drums', 'horns'] });
    expect(writePlan(p, { band: ['dj'] }).format).toMatchObject({ mode: 'band', preset: 'loft', band: ['dj'] });
  });
});

describe('switching by hand', () => {
  const shot = (fps = 24) => {
    const p = approvePlan(setBackgrounds(setFormat(fresh(), { mode: 'band', preset: 'patio' }), 'real'));
    const range = { start: 0, end: 50 };
    const q = addTake({ ...p, range }, { source: 'record', fromSec: 0, durationSec: 60, mediaOffsetSec: 0.4, fps, width: 1080, height: 1920, mediaId: 'raw', sync: 'clock', scene: 0 });
    return { ...q, range, cut: { ...q.cut, segments: [{ id: 'a', sectionId: '', start: 0, end: 50, takeId: q.takes[0].id }] } };
  };

  it('cuts a take into pieces one pass can hold, on the bar, with nothing missing, whatever the phone shot at', () => {
    for (const fps of [24, 30, 60]) {
      const p = shot(fps);
      const [take] = shotTakes(p);
      const pieces = piecesOf(p, take);
      const bar = 240 / p.song!.bpm;
      expect(pieces[0].start).toBe(0);
      expect(pieces.at(-1)!.end).toBe(50);
      // As few as one pass allows, and nothing left over at the end: 50 seconds is four even ones.
      expect(pieces).toHaveLength(4);
      const lengths = pieces.map((x) => x.end - x.start);
      expect(Math.max(...lengths) - Math.min(...lengths)).toBeLessThan(bar * 1.6);
      pieces.forEach((x, i) => {
        expect(Math.round((x.end - x.start) * PIECE_FPS)).toBeLessThanOrEqual(360);
        expect(x.end - x.start).toBeGreaterThan(0.9);
        if (!i) return;
        expect(x.start).toBe(pieces[i - 1].end);
        const beats = (x.start - p.song!.downbeatSec) / bar;
        expect(Math.abs(beats - Math.round(beats)) * bar).toBeLessThan(1 / PIECE_FPS);
        // On the video's own frames, so what comes back is frame for frame what went out.
        expect(Math.abs(x.start * PIECE_FPS - Math.round(x.start * PIECE_FPS))).toBeLessThan(1e-6);
      });
    }
  });

  it('only asks for what the cut shows', () => {
    const p = shot();
    const all = handPieces(p);
    expect(all.map((x) => x.n)).toEqual([1, 2, 3, 4]);
    // The cut goes to another take for the last half: the first take's last pieces are never seen.
    const other = { ...p.takes[0], id: 'close', label: 'Take 2' };
    const cut = { ...p.cut, segments: [{ id: 'a', sectionId: 's', start: 0, end: all[1].end, takeId: p.takes[0].id }, { id: 'b', sectionId: 's', start: all[1].end, end: 50, takeId: 'close' }] };
    const two = handPieces({ ...p, takes: [p.takes[0], other], cut });
    expect(two.map((x) => [x.n, x.takeId === 'close', x.start])).toEqual([[1, false, all[0].start], [2, false, all[1].start], [3, true, all[2].start], [4, true, all[3].start]]);
  });

  it('plays a piece that came back in its place, and leaves the take alone', () => {
    const p = shot();
    const second = piecesOf(p, p.takes[0])[1];
    const q = bringBack(p, second, 'switched');
    expect(q.takes).toBe(p.takes);
    const comp = buildComposition(q)!;
    const hand = comp.segments.filter((s) => s.source?.id.startsWith('hand:'));
    expect(hand[0].start).toBeCloseTo(second.start);
    expect(hand.at(-1)!.end).toBeCloseTo(second.end);
    expect(hand[0].source!.mediaAt).toBeCloseTo(0);
    expect(comp.sources.find((s) => s.id === hand[0].source!.id)?.mediaId).toBe('switched');
    // Before it, still the take, at the right moment.
    expect(comp.segments[0].source).toMatchObject({ id: p.takes[0].id, mediaAt: 0.4 });
    expect(piecesOf(q, q.takes[0])[1].back?.mediaId).toBe('switched');
    expect(recipeOf(q).byHand).toEqual(['switched']);
    // The raw is still the raw: the flash goes from what the phone shot to the switched one.
    const out = { ...q, versions: [{ id: 'v', n: 1 }] as unknown as Project['versions'] };
    const flash = revealPlans(out).one!.raw[0];
    expect(flash.takeId).toBe(p.takes[0].id);
    expect(flash.end).toBeGreaterThanOrEqual(second.start - 0.05);
    expect(flash.end).toBeLessThan(second.end);
    // With one piece switched, it ends in the new place, before the old one comes back.
    expect(revealPlans(out).one!.end).toBeLessThanOrEqual(second.end + 0.05);
    expect(revealPlans(out).one!.end - flash.end).toBeGreaterThan(3);
    // Right after a take, the flash into the look has nothing switched on either side of it.
    expect(takeReveal(q, p.takes[0].id)!.segments.every((s) => s.source?.id === p.takes[0].id)).toBe(true);
    // Another go at the same piece replaces it; dropping it brings the take back.
    const again = bringBack(q, second, 'better');
    expect(again.handSwitches).toHaveLength(1);
    expect(buildComposition(dropBack(again, again.handSwitches![0].id))!.segments.some((s) => s.source?.id.startsWith('hand:'))).toBe(false);
  });

  it('says what stays, what changes, what gets added and what a fill is for', () => {
    const p = shot();
    expect(whatChanges(p).map((x) => x.id)).toEqual(['stays', 'changes', 'added', 'fill']);
    expect(whatChanges({ ...p, format: { mode: 'music' } }).map((x) => x.id)).toEqual(['stays', 'changes', 'fill']);
    expect(switchWords(p)).toMatch(/brick wall.*drummer.*exactly as filmed/s);
    expect(MIC_WORDS).toMatch(/microphone/);
  });

  it('takes the same take to any room, or a place of their own', () => {
    const p = setHandLook(shot(), 'patio-frame');
    expect(roomsFor(p).map((r) => r.id)).toEqual(['patio', 'bar', 'loft']);
    expect(roomOf(p)!.id).toBe('patio');
    const bar = setHandRoom(p, 'bar');
    expect(switchWords(bar)).toMatch(/pressed tin ceiling.*drummer.*exactly as filmed/s);
    // The patio's finished frame doesn't go with the bar.
    expect(bar.byHand!.look).toBeUndefined();
    const own = setHandWords(setHandLook(bar, 'bar-frame'), 'A church basement, wood panels, one bulb');
    expect(placeWords(own)).toBe('A church basement, wood panels, one bulb');
    // What has to hold still is always on the end, whatever they typed.
    expect(switchWords(own)).toMatch(/^A church basement, wood panels, one bulb\. The artist stays exactly as filmed.*microphone in their hand stays/s);
    expect(own.byHand!.look?.mediaId).toBe('bar-frame');
    // What's in their hand is another question, and doesn't undo the words.
    expect(placeWords(setHeld(own, 'standIn'))).toBe('A church basement, wood panels, one bulb');
    // Emptied, or typed back to what it was, it's the room's again.
    expect(setHandWords(own, '  ').byHand).toMatchObject({ room: 'bar' });
    expect(setHandWords(own, '  ').byHand!.words).toBeUndefined();
    expect(setHandWords(bar, placeWords(bar)).byHand!.words).toBeUndefined();
    // Picking a room again starts its words over.
    expect(setHandRoom(own, 'bar').byHand).toEqual({ held: 'mic', room: 'bar' });
    // A hook nobody planned a room for can go to any of them, and the band comes with its rooms.
    const hook = { ...p, format: undefined, byHand: undefined, backgrounds: 'real' as const };
    expect(placeWords(hook)).toBe('');
    expect(roomsFor(hook).map((r) => r.id)).toEqual(['patio', 'bar', 'loft', 'booth', 'lunch', 'block', 'stage']);
    expect(placeWords(setHandRoom(hook, 'bar'))).toMatch(/A live band plays with the artist/);
    expect(placeWords(setHandRoom(hook, 'booth'))).not.toMatch(/live band/);
    // The plan and the takes stay as they were.
    expect(own.format).toBe(p.format);
    expect(own.takes).toBe(p.takes);
  });

  it('goes by what was in their hand', () => {
    const p = shot();
    expect(handSteps(p).join(' ')).toMatch(/tap the mic/);
    expect(switchWords(p)).toMatch(/microphone in their hand stays/);
    const brush = setHeld(setHandLook(p, 'a-look'), 'standIn');
    expect(handSteps(brush).join(' ')).toMatch(/turns into the mic/);
    expect(switchWords(brush)).toMatch(/real handheld wired microphone/);
    // A finished frame made for a real mic doesn't fit a brush.
    expect(brush.byHand).toEqual({ held: 'standIn' });
    expect(setHandLook(setHandLook(p, 'one'), 'two').byHand).toEqual({ held: 'mic', look: { mediaId: 'two', tries: 2 } });
  });
});

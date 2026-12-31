import { Image } from "expo-image";
import { useEffect, useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";

import { Check, ChevronLeft, ImagePlus, Pause, Play, Sparkles, X } from "@/components/icons";
import {
  approvePlan,
  pickPart,
  setFormat,
  snippetRange,
  videoRange,
} from "@/engine/actions";
import { bitsOf } from "@/engine/bits";
import { formatTime } from "@/engine/director";
import { minutesOf, PRICE, usd } from "@/engine/pricing";
import { BAND, bandOf, closeUpsOn, heardBand, player, toggleBand } from "@/engine/band";
import { MODES, presetOf, presetsFor } from "@/engine/formats";
import {
  addPlanRef,
  canChangeFormat,
  removePlanRef,
  setInspiration,
  setBackgrounds,
  setMustHaves,
  setShootFormat,
  setSongAbout,
  smartSnippetStart,
  setCameraLook,
} from "@/engine/production";
import { useApp } from "@/engine/store";
import type { Project, VideoLength, VideoMode } from "@/engine/types";
import { haptic } from "@/lib/haptics";
import { lockPlanNow } from "@/lib/planLock";
import { hearSong } from "@/lib/hear";
import { directorCanSee, useServer } from "@/live/session";
import { useWatches } from "@/live/showing";
import { pickImage } from "@/media/pick";
import { useSongPreview } from "@/media/preview";
import { canCutOut } from "@/media/cutouts";
import { color, radius, space } from "@/theme/tokens";

import { Button } from "./Button";
import { CameraLookPicker } from "./camera/CameraLookPicker";
import { ShownCard } from "./director/ShownCard";
import { FormatPick } from "./FormatPick";
import { Press } from "./Press";
import { RangeBar } from "./RangeBar";
import { ScoutCard } from "./ScoutCard";
import { SongReadCard } from "./SongReadCard";
import { WhoFilms } from "./WhoFilms";
import { useStepBack } from "./StepBack";
import { useSwitchOpens } from "@/live/account";
import { T } from "./T";
import { showToast } from "./Toast";
import { Toggle } from "./Toggle";
import { WhatChanges } from "./stage/WhatChanges";

/** Locks the plan from everything the artist said: the vision or idea, what the song is about, the must-haves. */
export function usePlanLock(project: Project) {
  const thinking = useServer((s) => !!s.thinking[project.id]);
  return { thinking, lock: () => void lockPlanNow(project.id) };
}

type Step = "make" | "where" | "part" | "about" | "musts" | "camera";
const ORDER: Step[] = ["make", "where", "part", "about", "musts", "camera"];
const STEP_NAME: Record<Step, string> = { make: "Make", where: "Where", part: "Part", about: "Song", musts: "Musts", camera: "Camera" };
const SNIPPETS = [15, 30, 45, 60];

/**
 * Lock in the shoot plan, one question at a time, with the way back on every one:
 * 0. The format it's shot in and what we're making. Then where it happens: switched into new backgrounds, or shot where the artist really is. Asked
 *    first because everything after depends on it: backgrounds to pick, the set guide, the switch.
 * 1. Which part of the song: a snippet (smart pick, drag or type it) or the full song with the ends trimmed.
 * 2. What the song is about and its message, in your words. Explicit is fine.
 * 3. Must-haves, your references and, on "Work with my vision", the vision itself.
 * 4. The camera, so the backgrounds get made to match it.
 * Then the director reads all of that (and the lyrics, when the song has them), writes the shot list and calls every scene's shot.
 */
export function PlanBrief({
  project,
  onLocked,
}: {
  project: Project;
  withButton?: boolean;
  onLocked?: () => void;
}) {
  const apply = useApp((s) => s.apply);
  // Live, the director listens to the artist's own song while they answer the questions.
  const audioId = project.song?.audioId;
  const canRead = !!project.live?.songRead;
  useEffect(() => {
    if (canRead && audioId) hearSong(project.id);
  }, [project.id, audioId, canRead]);
  const { thinking, lock } = usePlanLock(project);
  const back = useStepBack(project);
  const opens = useSwitchOpens();
  // The director can look at the artist's spots when the studio is live.
  const canScout = useServer((s) => s.status === "on" && !!s.caps?.director?.eyes) && directorCanSee(project);
  const song = project.song;
  const [step, setStep] = useState<Step>(
    // A part picked under the song is one answer; what they're making is still the first question. A live band
    // starts on its room and who's in it.
    (!project.format && !(project.partPicked && project.backgrounds)) || (project.format?.mode === "band" && !project.partPicked)
      ? "make"
      : !project.backgrounds
      ? "where"
      : project.partPicked
        ? project.songAbout
          ? "musts"
          : "about"
        : "part",
  );
  const [mode, setMode] = useState<VideoLength>(project.length ?? "snippet");
  const [seconds, setSeconds] = useState(30);
  const current = videoRange(project);
  // Starts on what the picked mode means: the whole song for Full song, the smart snippet otherwise.
  const [range, setRange] = useState(() =>
    project.partPicked
      ? current
      : !song
        ? { start: 0, end: 0 }
        : (project.length ?? "snippet") === "full"
          ? { start: 0, end: song.durationSec }
          : snippetRange(song, smartSnippetStart(song, 30), 30),
  );
  // Listen while picking: the part picked, or the whole song.
  const [listening, setListening] = useState<"part" | "full">("part");
  const preview = useSongPreview(song, { stopAt: listening === "part" ? range.end : undefined });
  const playingPart = preview.playing && listening === "part";
  // The takes of a video they showed can need more of the song than was picked here.
  const [laid, setLaid] = useState(project.range);
  if (project.range !== laid) {
    setLaid(project.range);
    if (project.partPicked) setRange(current);
  }
  /** Moves the part; a part that's playing follows it. */
  const movePart = (r: { start: number; end: number }) => {
    if (playingPart && Math.abs(r.start - range.start) > 0.25) preview.seek(r.start);
    setRange(r);
  };
  const listen = (which: "part" | "full") => {
    haptic.select();
    if (preview.playing && listening === which) return preview.pause();
    setListening(which);
    const inPart = preview.time >= range.start && preview.time < range.end - 0.3;
    if (which === "part") preview.play(listening === "part" && inPart ? undefined : range.start);
    else preview.play(listening === "full" && preview.time < song!.durationSec - 0.3 ? undefined : 0);
  };
  const [allModes, setAllModes] = useState(false);
  const [custom, setCustom] = useState(project.format?.custom ?? "");
  const [address, setAddress] = useState(project.format?.address ?? "");
  const [about, setAbout] = useState(project.songAbout ?? "");
  const [message, setMessage] = useState(project.songMessage ?? "");
  const [musts, setMusts] = useState(project.mustHaves ?? "");
  const [vision, setVision] = useState(project.brief ?? "");
  const [link, setLink] = useState(project.inspiration ?? "");
  const { clips: watches } = useWatches();
  if (!song) return null;
  const busy = project.planApproved || !!project.job || thinking;
  const isVision = project.path === "vision";
  // Shooting it like one they showed is a vision too.
  const nothingSaid = isVision && !vision.trim() && !project.follow;
  const real = project.backgrounds === "real";
  // The price of the part picked, said where it's picked.
  const partPrice = (seconds: number) =>
    real ? ` ${usd(PRICE.video)}, paid when you save it.` : ` ${usd(PRICE.minute * minutesOf(seconds))} in new places, ${usd(PRICE.minute)} a minute.`;
  const chooseWhere = (mode: "new" | "real") => {
    haptic.select();
    apply(project.id, (p) => setBackgrounds(p, mode));
    setStep("part");
  };
  const making: VideoMode = project.format?.mode ?? "music";
  const preset = presetOf(project);
  const chooseMake = (m: VideoMode) => {
    haptic.select();
    // Tapped again, what's picked stays picked.
    if (m !== making || !project.format) apply(project.id, (p) => setFormat(p, { mode: m }));
    setAllModes(false);
    if (m === "music") setStep("where");
  };
  const choosePreset = (id: string) => {
    haptic.select();
    apply(project.id, (p) => setFormat(p, { mode: making, preset: id, custom: id === "custom" ? custom : undefined, address, band: p.format?.band, closeUps: p.format?.closeUps }));
    // A snippet setup has its own length: the part step starts on it.
    const latest = useApp.getState().projects[project.id];
    const secs = latest && presetOf(latest)?.seconds;
    if (latest?.range && secs) {
      setMode("snippet");
      setSeconds(secs);
      setRange(latest.range);
    }
  };
  const saveMake = () => {
    apply(project.id, (p) =>
      setFormat(p, { mode: making, preset: p.format?.preset ?? (custom.trim() ? "custom" : undefined), custom, address, band: p.format?.band, closeUps: p.format?.closeUps }),
    );
    // Made on the phone around them, there's one place it's shot: where they are.
    setStep(preset?.behind ? "part" : "where");
  };

  const chooseMode = (m: VideoLength) => {
    haptic.select();
    setMode(m);
    movePart(
      m === "full"
        ? { start: 0, end: song.durationSec }
        : snippetRange(song, smartSnippetStart(song, seconds), seconds),
    );
  };
  const chooseSeconds = (n: number) => {
    haptic.select();
    setSeconds(n);
    movePart(snippetRange(song, range.start, n));
  };
  const savePart = () => {
    preview.pause();
    apply(project.id, (p) => pickPart(p, mode, range));
    setStep("about");
  };
  const saveAbout = () => {
    apply(project.id, (p) => setSongAbout(p, about, message));
    setStep("musts");
  };
  const saveMusts = () => {
    apply(project.id, (p) => {
      let next = setMustHaves(p, musts);
      if (!watches) next = setInspiration(next, link);
      if (isVision) next = { ...next, brief: vision.slice(0, 1200) };
      return next;
    });
    setStep("camera");
  };
  const finish = () => {
    // Read the saved project on the next tick so the lock sees everything picked.
    setTimeout(() => {
      lock();
      onLocked?.();
    }, 0);
  };

  const before = ORDER[ORDER.indexOf(step) - 1];

  return (
    <View style={styles.wrap}>
      <T v="title" accessibilityRole="header">
        {"Let's lock in the shoot plan"}
      </T>
      {back.dialog}
      {/* Came back to look at the plan: the one you had is still good. */}
      {project.guides?.length && !busy ? (
        <View style={styles.kept}>
          <T v="callout">You have a plan already</T>
          <T v="caption" c="smoke">
            Keep it and go back to the shoot, or change anything below and I write a new one.
          </T>
          <Button label="Keep my plan" variant="secondary" onPress={() => apply(project.id, approvePlan)} />
        </View>
      ) : null}
      {/* What the director heard, before anything is asked: it shapes every answer below. */}
      {project.songRead && step !== "camera" ? (
        <SongReadCard read={project.songRead} reading={project.songReadState === "reading"} />
      ) : null}
      <Press
        onPress={() => {
          preview.pause();
          haptic.select();
          if (before) setStep(before);
          else back.ask("song");
        }}
        disabled={busy}
        hitSlop={6}
        style={styles.back}
        accessibilityLabel={before ? `Back to ${STEP_NAME[before].toLowerCase()}` : "Back to the song"}
      >
        <ChevronLeft size={16} color={color.chalk} strokeWidth={2.4} />
        <T v="caption">{before ? "Back" : "Change the song"}</T>
      </Press>
      <Steps
        step={step}
        onStep={(s) =>
          s === "make" ||
          s === "where" ||
          (s === "part" && project.backgrounds) ||
          project.partPicked
            ? setStep(s)
            : undefined
        }
      />

      {step === "make" ? (
        <View style={styles.group}>
          {canChangeFormat(project) ? (
            <FormatPick value={project.formats[0] ?? "9:16"} onChange={(f) => apply(project.id, (p) => setShootFormat(p, f))} />
          ) : null}
          <T v="heading">What are we making?</T>
          {/* Picked already: the rest fold away, so its rooms and setups are what's next on the page. */}
          {MODES.filter((m) => allModes || making === "music" || m.id === making).map((m) => (
            <Mode
              key={m.id}
              title={m.title}
              detail={m.detail}
              on={(project.format?.mode ?? (project.format ? "music" : undefined)) === m.id}
              onPress={() => chooseMake(m.id)}
            />
          ))}
          {!allModes && making !== "music" ? (
            <Button label="Make something else" variant="quiet" onPress={() => setAllModes(true)} />
          ) : null}
          {making !== "music" ? (
            <>
              <T v="heading">
                {making === "snippet" ? "Pick the snippet" : making === "band" ? "Pick the room" : "Pick the setup"}
              </T>
              <T v="caption" c="smoke">
                Each one comes with the shot, the place and a 3D guide for how to stand and where the phone goes.
              </T>
              {presetsFor(making).filter((x) => !x.behind || canCutOut()).map((x) => (
                <Mode
                  key={x.id}
                  title={x.seconds ? `${x.title} · ${x.seconds}s` : x.title}
                  detail={x.pitch}
                  on={project.format?.preset === x.id}
                  onPress={() => choosePreset(x.id)}
                />
              ))}
              <Mode
                title="My own idea"
                detail="Tell me the setup in your words. I work out the shot, the place and how to film it."
                on={project.format?.preset === "custom"}
                onPress={() => choosePreset("custom")}
              />
              {project.format?.preset === "custom" ? (
                <TextInput
                  value={custom}
                  onChangeText={setCustom}
                  multiline
                  maxLength={600}
                  placeholder={
                    making === "band"
                      ? "Church basement, wood panels, the band in a circle around me."
                      : making === "live"
                      ? "Me and the crew on the roof, one mic, the city behind us."
                      : "I jump off the couch onto a mattress right when the beat drops."
                  }
                  placeholderTextColor={color.ash}
                  style={styles.box}
                  accessibilityLabel="Your own setup"
                />
              ) : null}
              {preset?.address || project.format?.preset === "custom" ? (
                <TextInput
                  value={address}
                  onChangeText={setAddress}
                  maxLength={200}
                  placeholder="Where: an address or a corner (79th and Halsted, Chicago)"
                  placeholderTextColor={color.ash}
                  style={[styles.box, styles.boxSmall]}
                  accessibilityLabel="Where it's shot"
                />
              ) : null}
              {preset?.address ? (
                <T v="caption" c="smoke">
                  {project.backgrounds === "real"
                    ? "Shoot it right there and it's the real block. The address goes in the plan so the director knows the spot."
                    : "The address steers the background. For the exact block, snap a photo standing there and use it as that scene's background with Use my own image."}
                </T>
              ) : null}
              {making === "band" ? <Lineup project={project} onChange={(patch) => apply(project.id, (p) => setFormat(p, { ...p.format!, ...patch }))} opens={opens} /> : null}
              <Button
                label="Next"
                disabled={!project.format?.preset || (project.format.preset === "custom" && !custom.trim())}
                onPress={saveMake}
              />
            </>
          ) : null}
        </View>
      ) : null}

      {step === "where" ? (
        <View style={styles.group}>
          <T v="heading">Where does your video happen?</T>
          <T v="caption" c="smoke">
            {opens ? "Pick the spots you have. I make them look like a video." : "You can shoot anywhere either way. This decides if I build new places around you."}
          </T>
          {canScout ? <ScoutCard project={project} /> : null}
          {opens ? null : (
            <Mode
              title="Put me somewhere new"
              detail="Shoot in any room. I switch scenes into their own worlds: rooftops, stages, the moon. Keep any scene as shot if you like it real. You pick and lock each background."
              on={project.backgrounds === "new"}
              onPress={() => chooseWhere("new")}
            />
          )}
          <Mode
            title="Shoot where I am"
            detail={`Your real spots, as they are: the block, your car, the studio. No backgrounds to pick, no switch. Cut and edited on the beat, for ${usd(PRICE.video)}.`}
            on={real}
            onPress={() => chooseWhere("real")}
          />
          {opens ? null : <WhatChanges project={project} />}
        </View>
      ) : null}

      {step === "part" ? (
        <View style={styles.group}>
          <T v="heading">Which part of the song?</T>
          <View style={styles.modes} accessibilityRole="radiogroup">
            <Mode
              title="Snippet"
              detail="Any part, any length"
              half
              on={mode === "snippet"}
              onPress={() => chooseMode("snippet")}
            />
            <Mode
              title="Full song"
              detail="Trim the start or end"
              half
              on={mode === "full"}
              onPress={() => chooseMode("full")}
            />
          </View>
          {mode === "snippet" ? (
            <>
              <View style={styles.chips}>
                {SNIPPETS.map((n) => (
                  <Press
                    key={n}
                    onPress={() => chooseSeconds(n)}
                    style={[styles.chip, seconds === n && styles.chipOn]}
                    accessibilityLabel={`${n} seconds`}
                  >
                    <T
                      v="callout"
                      c="chalk"
                    >{`${n}s`}</T>
                  </Press>
                ))}
                <Press
                  onPress={() => {
                    haptic.select();
                    movePart(
                      snippetRange(
                        song,
                        smartSnippetStart(song, seconds),
                        seconds,
                      ),
                    );
                  }}
                  style={styles.smart}
                  accessibilityLabel="High energy: the loudest stretch of the song"
                >
                  <Sparkles size={14} color={color.accentText} />
                  <T v="callout" c="accentText">
                    High energy
                  </T>
                </Press>
              </View>
              <RangeBar
                song={song}
                range={range}
                mode="window"
                playhead={preview.playing ? preview.time : undefined}
                onChange={(r) => movePart(snippetRange(song, r.start, seconds))}
              />
              <TimeRow
                label="Starts at"
                value={range.start}
                onChange={(t) => movePart(snippetRange(song, t, seconds))}
                trailing={`ends ${formatTime(range.end)}`}
              />
            </>
          ) : (
            <>
              <RangeBar
                song={song}
                range={range}
                mode="trim"
                playhead={preview.playing ? preview.time : undefined}
                onChange={movePart}
              />
              <TimeRow
                label="Start"
                value={range.start}
                onChange={(t) =>
                  movePart({
                    start: Math.min(t, range.end - 5),
                    end: range.end,
                  })
                }
                trailing={`cuts ${formatTime(range.start)} off the top`}
              />
              <TimeRow
                label="End"
                value={range.end}
                onChange={(t) =>
                  movePart({
                    start: range.start,
                    end: Math.max(
                      range.start + 5,
                      Math.min(song.durationSec, t),
                    ),
                  })
                }
                trailing={`cuts ${formatTime(song.durationSec - range.end)} off the end`}
              />
            </>
          )}
          <T
            v="caption"
            c="smoke"
          >{`${formatTime(range.end - range.start)} of video, ${formatTime(range.start)} to ${formatTime(range.end)}.${partPrice(range.end - range.start)}`}</T>
          <View style={styles.listenRow}>
            <ListenButton
              label={mode === "full" ? "Play trimmed song" : "Play this part"}
              on={playingPart}
              disabled={!preview.ready}
              onPress={() => listen("part")}
            />
            <ListenButton
              label="Play full song"
              on={preview.playing && listening === "full"}
              disabled={!preview.ready}
              onPress={() => listen("full")}
            />
            {preview.playing ? (
              <T v="caption" c="smoke" style={styles.tabular}>
                {formatTime(preview.time)}
              </T>
            ) : null}
          </View>
          <Button label="Use this part" disabled={busy} onPress={savePart} />
        </View>
      ) : null}

      {step === "about" ? (
        <View style={styles.group}>
          <T v="heading">What is the song about?</T>
          <T v="caption" c="smoke">
            Say it how it is, explicit is fine. The more you give me, the better
            the shot list.
          </T>
          <TextInput
            value={about}
            onChangeText={setAbout}
            multiline
            maxLength={1500}
            placeholder="Coming up from nothing, the people who doubted me, what I had to do to get here."
            placeholderTextColor={color.ash}
            style={styles.box}
            accessibilityLabel="What the song is about"
          />
          <T v="heading">The overall message</T>
          <TextInput
            value={message}
            onChangeText={setMessage}
            multiline
            maxLength={600}
            placeholder="Never fold. Everything I got, I earned."
            placeholderTextColor={color.ash}
            style={[styles.box, styles.boxSmall]}
            accessibilityLabel="The overall message"
          />
          <Button
            label="Next"
            disabled={busy || !about.trim()}
            onPress={saveAbout}
          />
          {isVision ? null : (
            // Letting the director drive: it can go by the song alone.
            <Button
              label="Skip, you decide"
              variant="quiet"
              disabled={busy}
              onPress={() => setStep("musts")}
            />
          )}
        </View>
      ) : null}

      {step === "musts" ? (
        <View style={styles.group}>
          {isVision ? (
            <>
              <T v="heading">Your vision</T>
              <T v="caption" c="smoke">
                Tell me the video you already see: places, outfits, moments,
                cutaways. I fill in the rest and we agree on the plan.
              </T>
              <TextInput
                value={vision}
                onChangeText={setVision}
                multiline
                maxLength={1200}
                placeholder={
                  real
                    ? "Open in my car at night, then the studio, end on the block with the whole crew."
                    : "Open on a rooftop at night, then the trap house kitchen, end on the block with the whole crew."
                }
                placeholderTextColor={color.ash}
                style={styles.box}
                accessibilityLabel="Your vision"
              />
            </>
          ) : null}
          {isVision ? null : (
            <Button
              label="Skip to the camera"
              variant="quiet"
              disabled={busy}
              onPress={saveMusts}
            />
          )}
          <T v="heading">Any must-haves?</T>
          <T v="caption" c="smoke">
            Anything the video has to have, one per line. Leave it empty and I
            decide everything.
          </T>
          <TextInput
            value={musts}
            onChangeText={setMusts}
            multiline
            maxLength={800}
            placeholder={
              real
                ? "A scene in my car\nMy chain in a close-up"
                : "At least one scene on the moon\nMy chain in a close-up"
            }
            placeholderTextColor={color.ash}
            style={[styles.box, styles.boxSmall]}
            accessibilityLabel="Must-haves"
          />

          <T v="heading">References</T>
          <T v="caption" c="smoke">
            Photos of places, looks or moments you want, and a video
            you love. Optional.
          </T>
          <View style={styles.refs}>
            {(project.planRefs ?? []).map((r) => (
              <View key={r.id} style={styles.ref}>
                {r.uri ? (
                  <Image
                    source={{ uri: r.uri }}
                    style={StyleSheet.absoluteFill}
                    contentFit="cover"
                  />
                ) : null}
                <Press
                  onPress={() =>
                    apply(project.id, (p) => removePlanRef(p, r.id))
                  }
                  style={styles.refX}
                  accessibilityLabel={`Remove ${r.label}`}
                >
                  <X size={12} color={color.chalk} />
                </Press>
              </View>
            ))}
            <Press
              onPress={async () => {
                try {
                  const img = await pickImage();
                  if (img)
                    apply(project.id, (p) =>
                      addPlanRef(p, {
                        label: img.name,
                        uri: img.uri,
                        mediaId: img.mediaId,
                      }),
                    );
                } catch {
                  showToast("That image could not be added.");
                }
              }}
              style={[styles.ref, styles.refAdd]}
              accessibilityLabel="Add a reference image"
            >
              <ImagePlus size={20} color={color.smoke} />
            </Press>
          </View>
          {/* With no studio to watch it on, a link is only kept with the plan. */}
          {watches ? (
            <ShownCard project={project} />
          ) : (
            <TextInput
              value={link}
              onChangeText={setLink}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              placeholder="Link to a video for inspiration"
              placeholderTextColor={color.ash}
              style={[styles.box, styles.linkBox]}
              accessibilityLabel="Link to a video for inspiration"
            />
          )}

          <Button
            label="Next"
            disabled={busy || nothingSaid}
            onPress={saveMusts}
          />
        </View>
      ) : null}

      {step === "camera" ? (
        <View style={styles.group}>
          {/* Shot in bits, the phone stands still and nobody holds it. */}
          {bitsOf(project).length ? null : <WhoFilms project={project} />}
          <T v="heading">Pick your camera</T>
          <T v="caption" c="smoke">
            {real
              ? "Your footage gets this look in the edit: the color, the contrast, the texture. It's saved untouched, so you can change it later."
              : "Your backgrounds get made to match it: the light, the lens, the texture. Your footage is saved untouched, so you can change it later."}
          </T>
          <CameraLookPicker
            value={project.cameraLook}
            onChange={(id) => apply(project.id, (p) => setCameraLook(p, id))}
          />
          <Button
            label={thinking ? "Writing your shot list" : "Make my shot list"}
            busy={thinking}
            disabled={busy || nothingSaid}
            onPress={finish}
          />
          <T v="caption" c="ash" style={styles.center}>
            {`${song?.lyrics.length ? "I read your lyrics and everything you said" : "I go by everything you said and where the song hits hardest"}, then plan every scene and call its shot. ${real ? "Next you get a set guide for each scene." : "Next you'll see the backgrounds and lock each one."}`}
          </T>
        </View>
      ) : null}
    </View>
  );
}

function Steps({ step, onStep }: { step: Step; onStep: (s: Step) => void }) {
  const all = ORDER.map((id) => ({ id, label: STEP_NAME[id] }));
  return (
    <View style={styles.steps}>
      {all.map((s) => (
        <Press
          key={s.id}
          onPress={() => onStep(s.id)}
          style={[styles.step, step === s.id && styles.stepOn]}
          accessibilityLabel={s.label}
        >
          <T v="micro" c={step === s.id ? "chalk" : "ash"}>
            {s.label}
          </T>
        </Press>
      ))}
    </View>
  );
}

function Mode({
  title,
  detail,
  on,
  half,
  onPress,
}: {
  title: string;
  detail: string;
  on: boolean;
  /** Next to another one, sharing the row. */
  half?: boolean;
  onPress: () => void;
}) {
  return (
    <Press
      onPress={onPress}
      scaleTo={0.98}
      style={[styles.mode, half && styles.flex, on && styles.modeOn]}
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
      accessibilityLabel={`${title}. ${detail}`}
    >
      <View style={styles.modeTop}>
        <T v="label" style={styles.flex}>
          {title}
        </T>
        {on ? <Check size={18} color={color.chalk} strokeWidth={3} /> : null}
      </View>
      <T v="caption" c="smoke">
        {detail}
      </T>
    </Press>
  );
}

function ListenButton({ label, on, disabled, onPress }: { label: string; on: boolean; disabled: boolean; onPress: () => void }) {
  return (
    <Press
      onPress={onPress}
      disabled={disabled}
      style={[styles.listen, on && styles.listenOn, disabled && styles.listenOff]}
      accessibilityLabel={on ? `Pause, ${label.toLowerCase()}` : label}
    >
      {on ? <Pause size={14} color={color.chalk} /> : <Play size={14} color={color.chalk} />}
      <T v="callout" c="chalk">
        {label}
      </T>
    </Press>
  );
}

/** Type a time as 1:23 or 83. */
function TimeRow({
  label,
  value,
  onChange,
  trailing,
}: {
  label: string;
  value: number;
  onChange: (t: number) => void;
  trailing?: string;
}) {
  const [text, setText] = useState<string | null>(null);
  const commit = () => {
    if (text === null) return;
    const m = /^(\d+):(\d{1,2})$/.exec(text.trim());
    const t = m ? Number(m[1]) * 60 + Number(m[2]) : Number(text.trim());
    if (Number.isFinite(t) && t >= 0) onChange(t);
    setText(null);
  };
  return (
    <View style={styles.timeRow}>
      <T v="callout" style={styles.timeLabel}>
        {label}
      </T>
      <TextInput
        value={text ?? formatTime(value)}
        onChangeText={setText}
        onBlur={commit}
        onSubmitEditing={commit}
        keyboardType="numbers-and-punctuation"
        style={styles.time}
        accessibilityLabel={`${label}, type a time like 1:05`}
      />
      {trailing ? (
        <T v="caption" c="smoke" style={styles.flex}>
          {trailing}
        </T>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.l },
  group: { gap: space.m },
  flex: { flex: 1 },
  center: { textAlign: "center" },
  // Six steps don't fit one row on a phone: they wrap into two rows of three.
  steps: { flexDirection: "row", flexWrap: "wrap", gap: space.s },
  step: {
    flexGrow: 1,
    flexBasis: "30%",
    paddingVertical: space.s,
    alignItems: "center",
    borderRadius: radius.pill,
    backgroundColor: color.flat,
  },
  stepOn: {
    backgroundColor: color.rig,
    borderWidth: 1,
    borderColor: color.chalk,
  },
  back: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 2, minHeight: 36, paddingLeft: space.s, paddingRight: space.m, borderRadius: radius.pill, borderWidth: 1, borderColor: color.hairlineStrong },
  kept: { gap: space.s, padding: space.l, borderRadius: radius.m, backgroundColor: color.flat, borderWidth: 1, borderColor: color.hairlineStrong },
  modes: { flexDirection: "row", gap: space.m },
  mode: {
    gap: 4,
    padding: space.m,
    borderRadius: radius.m,
    backgroundColor: color.flat,
    borderWidth: 1,
    borderColor: color.hairline,
  },
  // Picked, not pink: pink is the one thing to do now.
  modeOn: { borderColor: color.chalk },
  modeTop: { flexDirection: "row", alignItems: "center", gap: space.s },
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: space.s,
    alignItems: "center",
  },
  chip: {
    minWidth: 52,
    paddingHorizontal: space.m,
    paddingVertical: space.s,
    borderRadius: radius.pill,
    backgroundColor: color.flat,
    alignItems: "center",
  },
  member: { flexDirection: "row", gap: 6 },
  plays: { gap: 2 },
  cutTo: { flexDirection: "row", alignItems: "center", gap: space.m },
  cutToWords: { flex: 1, gap: 2 },
  // A picked length is a selection, not the next thing to do.
  chipOn: { backgroundColor: color.rig, borderWidth: 1, borderColor: color.chalk },
  listenRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.s },
  listen: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: space.m,
    paddingVertical: space.s,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: color.hairlineStrong,
  },
  listenOn: { backgroundColor: color.rig, borderColor: color.chalk },
  listenOff: { opacity: 0.4 },
  tabular: { fontVariant: ["tabular-nums"] },
  smart: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: space.m,
    paddingVertical: space.s,
    borderRadius: radius.pill,
    backgroundColor: color.accentSoft,
  },
  timeRow: { flexDirection: "row", alignItems: "center", gap: space.m },
  timeLabel: { width: 72 },
  time: {
    width: 76,
    minHeight: 40,
    paddingHorizontal: space.m,
    borderRadius: radius.s,
    backgroundColor: color.flat,
    color: color.chalk,
    fontSize: 16,
    textAlign: "center",
  },
  box: {
    minHeight: 96,
    maxHeight: 200,
    padding: space.m,
    borderRadius: radius.m,
    backgroundColor: color.flat,
    borderWidth: 1,
    borderColor: color.hairline,
    color: color.chalk,
    fontSize: 16,
    lineHeight: 22,
    textAlignVertical: "top",
  },
  boxSmall: { minHeight: 64 },
  linkBox: { minHeight: 48, maxHeight: 48 },
  refs: { flexDirection: "row", flexWrap: "wrap", gap: space.s },
  ref: {
    width: 72,
    height: 72,
    borderRadius: radius.s,
    overflow: "hidden",
    backgroundColor: color.flat,
  },
  refAdd: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: color.hairline,
    borderStyle: "dashed",
  },
  refX: {
    position: "absolute",
    top: 4,
    right: 4,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: color.scrim,
    alignItems: "center",
    justifyContent: "center",
  },
});

/** Who's behind them: what the song is made of, and anybody they want in or out. */
function Lineup({ project, onChange, opens }: { project: Project; onChange: (patch: { band?: ReturnType<typeof toggleBand>; closeUps?: boolean }) => void; opens?: string }) {
  const band = bandOf(project);
  const { heard } = heardBand(project.songRead);
  const plays = (id: (typeof BAND)[number]["id"]) => project.songRead?.band?.find((x) => x.player === id)?.plays;
  const listening = project.songReadState === "reading";
  const said = band.filter(plays);
  return (
    <>
      <T v="heading">Your band</T>
      <T v="caption" c="smoke">
        {listening ? "I'm still listening. This is who most songs need, and it changes once I hear yours." : heard ? "This is who's in your song. Add or drop anybody." : "Who most songs need. Add or drop anybody."}
      </T>
      <View style={styles.chips}>
        {BAND.map((x) => {
          const on = band.includes(x.id);
          return (
            <Press
              key={x.id}
              onPress={() => {
                haptic.select();
                onChange({ band: toggleBand(project, x.id) });
              }}
              style={[styles.chip, styles.member, on && styles.chipOn]}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
              accessibilityLabel={x.name}
            >
              {on ? <Check size={14} color={color.chalk} strokeWidth={3} /> : null}
              <T v="callout" c={on ? "chalk" : "smoke"}>{x.name}</T>
            </Press>
          );
        })}
      </View>
      {heard && said.length ? (
        <View style={styles.plays}>
          {said.map((id) => (
            <T key={id} v="caption" c="smoke">{`${player(id).name}: ${plays(id)!.charAt(0).toLowerCase()}${plays(id)!.slice(1)}`}</T>
          ))}
        </View>
      ) : null}
      <View style={styles.cutTo}>
        <View style={styles.cutToWords}>
          <T v="callout">Cut to their hands</T>
          <T v="caption" c="smoke">
            Sticks on the snare, fingers on the bass, a bar at a time. I make those, so nobody has to film them.
          </T>
        </View>
        <Toggle value={closeUpsOn(project)} onChange={(on) => onChange({ closeUps: on })} label="Cut to the band's hands" />
      </View>
      {opens ? (
        <T v="caption" c="smoke">
          Bring your band and shoot it for real, one take.
        </T>
      ) : null}
    </>
  );
}

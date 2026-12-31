import { router } from "expo-router";
import { type ComponentRef, useRef, useState } from "react";
import { type ScrollView, StyleSheet, TextInput, View } from "react-native";

import { ChevronDown, ChevronUp, ImagePlus, X } from "@/components/icons";
import {
  addLookRef,
  removeLookRef,
  setFxIntensity,
  setFxPack,
  setLook,
  setLookEverywhere,
  setLookPrompt,
  videoRange,
} from "@/engine/actions";
import { currentStage } from "@/engine/stages";
import { formatTime } from "@/engine/director";
import { FX_INTENSITIES, FX_PACKS } from "@/engine/fx";
import { LOCATIONS, locationTitle } from "@/engine/samples";
import { useApp } from "@/engine/store";
import type {
  FxIntensity,
  FxPackId,
  LocationKind,
  Look,
  Project,
  Section,
} from "@/engine/types";
import { haptic } from "@/lib/haptics";
import { pickImage } from "@/media/pick";
import { color, radius, space, type } from "@/theme/tokens";

import { Button } from "../Button";
import { Chips } from "../Chips";
import { Frame } from "../Frame";
import { MediaImage } from "../MediaImage";
import { PlanBrief, usePlanLock } from "../PlanBrief";
import { CutawayRow, cutawaySummary, orderedCutaways } from "./Cutaways";
import { SceneSteps } from "../SceneSteps";
import { SectionTitle } from "../Screen";
import { T } from "../T";
import { showToast } from "../Toast";
import { LocationCard } from "./LocationCard";
import { ShootTimeline } from "../ShootTimeline";
import { JobBar, StageScreen, stageStyles } from "./StageChrome";
import {
  allLocationsLocked,
  isRealLook,
  locationRef,
  lockAllLocations,
  lockLocation,
  optionCount,
  scenesOf,
  setCameraLook,
  setLocationCount,
  shotList,
} from "@/engine/production";
import { makeLocations } from "@/live/session";
import { Press } from "../Press";
import { CameraLookPicker } from "../camera/CameraLookPicker";
import { modeOf } from "@/engine/formats";
import { RoomShot } from "./RoomShot";

const LOOK_OPTIONS: { value: LocationKind | "custom"; label: string }[] = [
  ...LOCATIONS.map((l) => ({ value: l.id, label: l.title })),
  { value: "custom", label: "Custom" },
];

/**
 * The plan. First the questions, then where every scene happens, one scene at a time: look at its
 * options, change it by typing, lock it in, and the next one opens. Everything else is one tap away.
 */
export function LooksStage({ project }: { project: Project }) {
  const apply = useApp((s) => s.apply);
  const { thinking } = usePlanLock(project);
  const range = videoRange(project);
  // Before the first take the scenes are counted from the top; times show from the video's start.
  const rel = (t: number) => t - range.start;
  // Only the parts of the song inside the video get a look.
  const sections = (project.song?.sections ?? []).filter(
    (s) => s.end > range.start + 0.01 && s.start < range.end - 0.01,
  );
  const [openId, setOpenId] = useState<string | null>(sections[0]?.id ?? null);
  const [more, setMore] = useState(false);
  const page = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const working = project.job?.stage === "looks";
  // Looks can change until the switch starts.
  const open =
    project.plates === "none" && !project.job && project.shots.length === 0;

  const scenes = scenesOf(project);
  const real = project.backgrounds === "real";
  const settled = (i: number) => {
    const look = scenes[i]?.look;
    return !look?.options?.length || !!look.locationLocked || isRealLook(project, look);
  };
  const toSettle = scenes.filter((s) => !settled(s.index));
  // The scene on screen: the next one without a background, or the one the artist went to look at.
  const [at, setAt] = useState<number | undefined>();
  const index = Math.min(at ?? toSettle[0]?.index ?? 0, Math.max(0, scenes.length - 1));
  const scene = scenes[index];
  const goTo = (i: number | undefined) => {
    setAt(i);
    page.current?.scrollTo({ y: 0, animated: true });
  };
  const shoot = () => router.replace(`/project/${project.id}/shoot`);
  const picked = locationRef(scene?.look);
  const ready = project.pipeline !== "live" || !!(picked?.uri || picked?.mediaId || picked?.remoteUri);
  const switching = project.planApproved && currentStage(project)?.id === "switch" && project.shots.length === 0;

  const lockScene = () => {
    haptic.success();
    apply(project.id, (p) => lockLocation(p, index));
    goTo(undefined);
  };
  /** The picked background for each scene, or option 1 where none was picked. */
  const lockRest = () => {
    apply(project.id, (p) => lockAllLocations(p));
    const latest = useApp.getState().projects[project.id];
    if (latest && allLocationsLocked(latest)) shoot();
    else showToast("Some backgrounds are still being made. They lock as soon as they're in.");
  };
  const locking = project.planApproved && !real && !!scene && !settled(index);

  return (
    <StageScreen
      project={project}
      stage="looks"
      scrollRef={page}
      footer={
        working ? (
          <JobBar project={project} />
        ) : !project.planApproved ? (
          <T v="caption" c="ash" style={styles.center}>
            {thinking
              ? "Writing your shot list."
              : "A few quick questions and your camera, then the director writes your shot list."}
          </T>
        ) : locking ? (
          <>
            <Button
              label={ready ? `Lock in scene ${index + 1}'s background` : `Making scene ${index + 1}'s background`}
              busy={!ready && !picked?.failed}
              disabled={!ready}
              onPress={lockScene}
            />
            {toSettle.length > 1 && !switching ? <Button label="Lock them all and go shoot" variant="quiet" onPress={lockRest} /> : null}
          </>
        ) : switching ? (
          // A touch-up opened a background: lock it and the switch redoes only that scene.
          <Button label="Back to the switch" onPress={() => router.replace(`/project/${project.id}/switch`)} />
        ) : toSettle.length ? (
          <Button label={`On to scene ${toSettle[0].index + 1}`} onPress={() => goTo(toSettle[0].index)} />
        ) : project.shootLocked ? null : (
          <Button label="Go shoot" onPress={shoot} />
        )
      }
    >
      {project.planApproved ? null : <PlanBrief project={project} />}

      {project.planApproved && scene && !real ? (
        <View style={stageStyles.block}>
          <SceneSteps scenes={scenes} index={index} done={settled} onGo={goTo} />
          <LocationCard key={scene.section.id} project={project} scene={scene} lyrics={shotList(project)[index]?.lyrics} />
        </View>
      ) : null}

      {/* The band's close-ups and every finished frame come from it, and it says how to light the real room. */}
      {project.planApproved && project.live?.room && modeOf(project) === "band" ? (
        <View style={stageStyles.block}>
          <SectionTitle detail="Only you see this. It's where you end up once each take is switched by hand.">Your room and your band</SectionTitle>
          <RoomShot project={project} />
        </View>
      ) : null}

      {project.planApproved && real ? <ShootTimeline project={project} /> : null}

      {project.planApproved ? (
        <Press onPress={() => setMore((v) => !v)} style={styles.more} accessibilityRole="button" accessibilityState={{ expanded: more }}>
          <View style={styles.flex}>
            <T v="callout">{more ? "Hide the rest of the plan" : "The rest of the plan"}</T>
            <T v="caption" c="smoke">
              {real ? "Your camera, b-roll and effects" : "Every scene, your camera, b-roll and effects"}
            </T>
          </View>
          {more ? <ChevronUp size={20} color={color.smoke} /> : <ChevronDown size={20} color={color.smoke} />}
        </Press>
      ) : null}

      {project.planApproved && more ? (
        <>
          {project.brief ? (
            <View style={stageStyles.block}>
              <SectionTitle>What you asked for</SectionTitle>
              <T v="body" c="smoke">
                {project.brief}
              </T>
            </View>
          ) : null}
          {real ? null : (
            <View style={stageStyles.block}>
              <SectionTitle detail="Every scene in order. Switch puts you somewhere new; As shot keeps the scene where you film it, no switch. Tap a tag to flip it.">
                Your shoot
              </SectionTitle>
              <ShootTimeline project={project} />
              <View style={styles.countRow}>
                <T v="callout" style={styles.flex}>
                  Options per scene
                </T>
                {[1, 2, 3, 4].map((n) => (
                  <Press
                    key={n}
                    onPress={() => {
                      apply(project.id, (p) => setLocationCount(p, n));
                      makeLocations(project.id);
                    }}
                    style={[
                      styles.count,
                      optionCount(project) === n && styles.countOn,
                    ]}
                    accessibilityLabel={`${n} ${n === 1 ? "option" : "options"} per scene`}
                  >
                    <T v="callout" c="chalk">
                      {String(n)}
                    </T>
                  </Press>
                ))}
              </View>
              <Button
                label="See every image in the library"
                variant="quiet"
                onPress={() => router.push(`/project/${project.id}/library`)}
              />
            </View>
          )}

          <View style={stageStyles.block}>
            <SectionTitle detail="Each one is modeled on a camera music videos are shot on. Backgrounds made from now on match it, and your footage is saved untouched, so you can change it after the shoot.">
              Your camera
            </SectionTitle>
            <CameraLookPicker
              value={project.cameraLook}
              frame={project.takes.find((t) => t.thumb)?.thumb}
              onChange={(id) => apply(project.id, (p) => setCameraLook(p, id))}
            />
          </View>

          {/* Shot where you are, there's nothing to switch: no worlds to write. */}
          {real ? null : (
          <View style={stageStyles.block}>
            <SectionTitle
              detail={`The switch rebuilds the world around you from the prompt and up to ${project.switchSettings.maxRefs} reference ${project.switchSettings.maxRefs === 1 ? "image" : "images"}. Your performance stays exactly as you shot it.`}
            >
              {sections.some((s) => s.scene)
                ? "Fine-tune the switch"
                : "Where each part takes place"}
            </SectionTitle>
            {sections.map((section) => {
              const look = project.looks[section.id];
              if (!look) return null;
              return (
                <LookCard
                  key={section.id}
                  section={section}
                  from={rel(section.start)}
                  to={rel(section.end)}
                  look={look}
                  editable={open}
                  expanded={openId === section.id}
                  maxRefs={project.switchSettings.maxRefs}
                  onToggle={() =>
                    setOpenId((id) => (id === section.id ? null : section.id))
                  }
                  onLocation={(loc) =>
                    apply(project.id, (p) => setLook(p, section.id, loc))
                  }
                  onPrompt={(text) =>
                    apply(project.id, (p) => setLookPrompt(p, section.id, text))
                  }
                  onEverywhere={() => {
                    if (look.location === "custom") return;
                    haptic.confirm();
                    apply(project.id, (p) =>
                      setLookEverywhere(p, look.location as LocationKind),
                    );
                  }}
                  onAddRef={async () => {
                    try {
                      const img = await pickImage();
                      if (img)
                        apply(project.id, (p) =>
                          addLookRef(p, section.id, {
                            label: img.name,
                            source: "upload",
                            mediaId: img.mediaId,
                            uri: img.uri,
                          }),
                        );
                    } catch {
                      showToast("That image could not be added.");
                    }
                  }}
                  onRemoveRef={(refId) =>
                    apply(project.id, (p) =>
                      removeLookRef(p, section.id, refId),
                    )
                  }
                />
              );
            })}
          </View>
          )}

          {project.broll.ideas.length ? (
            <View style={stageStyles.block}>
              <SectionTitle
                detail={`${cutawaySummary(project)} Spots move to cut points once your takes are in.`}
              >
                B-roll
              </SectionTitle>
              {orderedCutaways(project).map((idea) => (
                <CutawayRow
                  key={idea.id}
                  project={project}
                  idea={idea}
                  disabled={idea.status !== "idea"}
                />
              ))}
            </View>
          ) : null}

          <View style={stageStyles.block}>
            <SectionTitle
              detail={
                FX_PACKS.find((x) => x.id === project.fx.pack)?.feel ??
                "Hits land on the beat grid of your song."
              }
            >
              Effects
            </SectionTitle>
            <Chips<FxPackId>
              label="Effects pack"
              value={project.fx.pack}
              disabled={project.final.locked}
              onChange={(pack) => apply(project.id, (p) => setFxPack(p, pack))}
              options={FX_PACKS.map((x) => ({ value: x.id, label: x.title }))}
            />
            <Chips<FxIntensity>
              label="Effects intensity"
              value={project.fx.intensity}
              disabled={project.final.locked}
              onChange={(intensity) =>
                apply(project.id, (p) => setFxIntensity(p, intensity))
              }
              options={FX_INTENSITIES.map((x) => ({
                value: x.id,
                label: x.id,
              }))}
            />
          </View>
        </>
      ) : null}
    </StageScreen>
  );
}

interface CardProps {
  section: Section;
  /** Seconds into the video. */
  from: number;
  to: number;
  look: Look;
  editable: boolean;
  expanded: boolean;
  maxRefs: number;
  onToggle: () => void;
  onLocation: (loc: LocationKind | "custom") => void;
  onPrompt: (text: string) => void;
  onEverywhere: () => void;
  onAddRef: () => void;
  onRemoveRef: (refId: string) => void;
}

function LookCard({
  section,
  from,
  to,
  look,
  editable,
  expanded,
  maxRefs,
  onToggle,
  onLocation,
  onPrompt,
  onEverywhere,
  onAddRef,
  onRemoveRef,
}: CardProps) {
  const set = look.location === "custom" ? "darkVoid" : look.location;
  const Chevron = expanded ? ChevronUp : ChevronDown;
  return (
    <View style={styles.card}>
      <Press
        onPress={onToggle}
        scaleTo={0.99}
        style={styles.cardHead}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`${section.label}, ${locationTitle(look.location)}`}
      >
        <View style={styles.swatch}>
          {look.refs[0] ? (
            <MediaImage
              mediaId={look.refs[0].mediaId}
              uri={look.refs[0].uri}
              style={styles.fill}
            />
          ) : (
            <Frame kind={set} relit rounded={false} noArtist />
          )}
        </View>
        <View style={stageStyles.flex}>
          <T
            v="micro"
            c="smoke"
          >{`${section.label}, ${formatTime(from)} to ${formatTime(to)}`}</T>
          <T v="label">{locationTitle(look.location)}</T>
        </View>
        <Chevron size={20} color={color.smoke} />
      </Press>

      {expanded ? (
        <View style={styles.cardBody}>
          <Chips<LocationKind | "custom">
            label={`Look for ${section.label}`}
            value={look.location}
            disabled={!editable}
            onChange={onLocation}
            options={LOOK_OPTIONS}
          />

          <View style={styles.field}>
            <T v="micro" c="smoke">
              Prompt
            </T>
            <TextInput
              value={look.prompt}
              onChangeText={onPrompt}
              editable={editable}
              multiline
              placeholder="Describe the world: where it is, the light, what moves, and when."
              placeholderTextColor={color.ash}
              style={styles.prompt}
              accessibilityLabel={`Prompt for ${section.label}`}
            />
          </View>

          <View style={styles.field}>
            <T
              v="micro"
              c="smoke"
            >{`Reference images ${look.refs.length}/${maxRefs}`}</T>
            <View style={styles.refs}>
              {look.refs.map((ref) => (
                <View key={ref.id} style={styles.ref}>
                  <MediaImage
                    mediaId={ref.mediaId}
                    uri={ref.uri}
                    style={styles.fill}
                    label={ref.label}
                  />
                  {editable ? (
                    <Press
                      onPress={() => onRemoveRef(ref.id)}
                      style={styles.refRemove}
                      accessibilityLabel={`Remove reference ${ref.label}`}
                      hitSlop={8}
                    >
                      <X size={14} color={color.chalk} />
                    </Press>
                  ) : null}
                </View>
              ))}
              {editable && look.refs.length < maxRefs ? (
                <Press
                  onPress={onAddRef}
                  style={[styles.ref, styles.refAdd]}
                  accessibilityLabel="Add a reference image"
                >
                  <ImagePlus size={20} color={color.smoke} />
                </Press>
              ) : null}
            </View>
            <T v="caption" c="ash">
              {look.refs.length
                ? "The switch matches these. The prompt directs what happens."
                : "Optional. Without one I build a reference from a frame of your take."}
            </T>
          </View>

          {editable && look.location !== "custom" ? (
            <Button
              label={`Use ${locationTitle(look.location).toLowerCase()} for the whole video`}
              variant="quiet"
              onPress={onEverywhere}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  more: { flexDirection: "row", alignItems: "center", gap: space.m, minHeight: 60, paddingHorizontal: space.l, borderRadius: radius.m, backgroundColor: color.curtain, borderWidth: 1, borderColor: color.hairline },
  countRow: { flexDirection: "row", alignItems: "center", gap: space.s },
  count: {
    width: 40,
    height: 36,
    borderRadius: radius.s,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.flat,
  },
  // Pink is only for the one thing to do now; a picked count is a plain selection.
  countOn: { backgroundColor: color.rig, borderWidth: 1, borderColor: color.chalk },
  center: {
    textAlign: "center",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.m,
    padding: space.m,
    borderRadius: radius.m,
    backgroundColor: color.curtain,
    borderWidth: 1,
    borderColor: color.hairline,
  },
  card: {
    borderRadius: radius.m,
    backgroundColor: color.curtain,
    borderWidth: 1,
    borderColor: color.hairline,
    overflow: "hidden",
  },
  cardHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.m,
    padding: space.s,
    paddingRight: space.l,
    minHeight: 64,
  },
  swatch: {
    width: 84,
    aspectRatio: 16 / 9,
    borderRadius: radius.s,
    overflow: "hidden",
    backgroundColor: color.flat,
  },
  fill: {
    width: "100%",
    height: "100%",
  },
  cardBody: {
    gap: space.l,
    padding: space.l,
    borderTopWidth: 1,
    borderTopColor: color.hairline,
  },
  field: {
    gap: space.s,
  },
  prompt: {
    ...type.body,
    color: color.chalk,
    minHeight: 96,
    padding: space.m,
    borderRadius: radius.s,
    backgroundColor: color.flat,
    borderWidth: 1,
    borderColor: color.hairline,
    textAlignVertical: "top",
  },
  refs: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: space.s,
  },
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
    borderStyle: "dashed",
    borderColor: color.hairlineStrong,
    backgroundColor: "transparent",
  },
  refRemove: {
    position: "absolute",
    top: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: color.scrim,
  },
});

import { router } from "expo-router";
import { Image } from "expo-image";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import {
  Check,
  ChevronDown,
  ChevronUp,
  Lock,
  Sparkles,
  X,
} from "@/components/icons";
import { removeTake } from "@/engine/actions";
import { formatTime } from "@/engine/director";
import {
  autoStills,
  canChangeShot,
  coverageTakes,
  isSceneLocked,
  lockScene,
  locationRef,
  nextScene,
  sceneName,
  scenesOf,
  setSceneShot,
  takesFor,
  unlockScene,
  type Scene,
} from "@/engine/production";
import { coverFor, FRAMING_NAME, shotTitle } from "@/engine/shots";
import { useApp } from "@/engine/store";
import type { Project } from "@/engine/types";
import { haptic } from "@/lib/haptics";
import { makeSwitchPreviews } from "@/live/session";
import { mediaUrlNow } from "@/media/library";
import { color, radius, space } from "@/theme/tokens";

import { Button } from "../Button";
import { Frame } from "../Frame";
import { Press } from "../Press";
import { SectionTitle } from "../Screen";
import { SetGuide3D } from "../SetGuide3D";
import { ShootTimeline } from "../ShootTimeline";
import { ShotPicker } from "../ShotPicker";
import { T } from "../T";

/**
 * The shoot, one scene at a time. Each scene opens with its set guide (where to stand, where the
 * phone goes), then the artist records it as many times as they want and locks it. The AI editor
 * picks the best take of every scene.
 */
export function SceneShoot({ project }: { project: Project }) {
  const scenes = scenesOf(project);
  const next = nextScene(project);
  const real = project.backgrounds === "real";
  // Start frames are for the switch: shooting where you are, there's nothing to match.
  const stills = real ? [] : autoStills(project);
  // What each scene looks like switched, made as soon as it has a best take and a background.
  const due = stills
    .map((s) => `${s.scene}:${s.takeId}:${s.location?.id ?? ""}`)
    .join("|");
  useEffect(() => {
    if (due) makeSwitchPreviews(project.id);
  }, [due, project.id]);
  const [big, setBig] = useState<number | null>(null);
  return (
    <>
      <ShootTimeline project={project} />
      <View style={styles.explain}>
        <T v="heading">How the shoot works</T>
        <T v="caption" c="smoke">
          1. Before each scene, the set guide shows the shot, where to stand and
          where to put your phone.{"\n"}2. Record that scene as many times as
          you want. Shoot it again closer or wider and the editor cuts between
          the two on the beat.{"\n"}3. Lock it when you&apos;re happy. The AI
          editor picks your best take.{"\n"}
          {real
            ? "4. Then I cut it on the beat. What you shoot is what people see, so pick spots that look good."
            : "4. I screenshot your best take and match it to the location we planned. No extra steps."}
        </T>
      </View>
      {scenes.map((scene) => (
        <SceneBlock
          key={scene.section.id}
          project={project}
          scene={scene}
          open={next?.index === scene.index}
        />
      ))}
      {stills.length ? (
        <View style={styles.block}>
          <SectionTitle detail="Pulled from each scene's best take and matched to its planned location automatically. The last one is you, switched: a preview of how the scene comes out.">
            Screenshots, matched
          </SectionTitle>
          {stills.map((s) => {
            const scene = scenes[s.scene];
            const kind =
              scene?.look && scene.look.location !== "custom"
                ? scene.look.location
                : "darkVoid";
            const preview = project.previews?.[s.scene];
            const fresh =
              preview &&
              preview.takeId === s.takeId &&
              preview.refId === s.location?.id
                ? preview
                : undefined;
            const previewUri =
              fresh?.state === "ready" && fresh.mediaId
                ? mediaUrlNow(fresh.mediaId)
                : undefined;
            return (
              <View key={`${s.takeId}-${s.scene}`}>
                <View style={styles.matchRow}>
                  <View style={styles.matchThumb}>
                    <Frame
                      kind="room"
                      thumb={s.thumb}
                      relit={false}
                      rounded={false}
                    />
                  </View>
                  <T v="caption" c="smoke">
                    →
                  </T>
                  <View style={styles.matchThumb}>
                    {s.location?.uri ? (
                      <Image
                        source={{ uri: s.location.uri }}
                        style={StyleSheet.absoluteFill}
                        contentFit="cover"
                      />
                    ) : (
                      <Frame kind={kind} noArtist relit rounded={false} />
                    )}
                  </View>
                  <T v="caption" c="smoke">
                    =
                  </T>
                  <Press
                    onPress={() =>
                      previewUri &&
                      setBig((x) => (x === s.scene ? null : s.scene))
                    }
                    disabled={!previewUri}
                    style={styles.matchThumb}
                    accessibilityLabel={
                      previewUri
                        ? `See ${scene ? sceneName(scene) : "this scene"} switched, bigger`
                        : "Switched preview"
                    }
                  >
                    {previewUri ? (
                      <Image
                        source={{ uri: previewUri }}
                        style={StyleSheet.absoluteFill}
                        contentFit="cover"
                      />
                    ) : null}
                  </Press>
                  <View style={styles.flex}>
                    <T v="callout" numberOfLines={1}>
                      {scene ? sceneName(scene) : `Scene ${s.scene + 1}`}
                    </T>
                    <T v="caption" c="smoke">
                      {fresh?.state === "making"
                        ? "Switching you in"
                        : fresh?.state === "failed"
                          ? `Frame at ${formatTime(s.t)}. Preview didn't come back.`
                          : `Frame at ${formatTime(s.t)}`}
                    </T>
                  </View>
                </View>
                {big === s.scene && previewUri ? (
                  <Image
                    source={{ uri: previewUri }}
                    style={styles.bigPreview}
                    contentFit="cover"
                    accessibilityLabel="You, switched"
                  />
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}
    </>
  );
}

function SceneBlock({
  project,
  scene,
  open,
}: {
  project: Project;
  scene: Scene;
  open: boolean;
}) {
  const apply = useApp((s) => s.apply);
  const takes = takesFor(project, scene.index);
  const locked = isSceneLocked(project, scene.index);
  // The AI editor's best take, and the best of any other framing: the cut moves between them.
  const carry = coverageTakes(project, scene.index);
  const guide = project.guides?.[scene.index];
  const shotAt = [
    ...new Set(takes.map((t) => t.framing ?? guide?.framing)),
  ].filter((f) => f !== undefined);
  const cover = guide ? coverFor(guide) : undefined;
  const offerCover =
    !!guide &&
    !!cover &&
    takes.length > 0 &&
    shotAt.length === 1 &&
    !shotAt.includes(cover) &&
    canChangeShot(project, scene.index);
  // Scene 1 places the video in the song, so it goes first.
  const waiting =
    project.takes.length === 0 && scene.index > 0 && !project.partPicked;
  // The background is locked first, so you know exactly where you're going.
  const needsBackground =
    !!scene.look?.options?.length && !scene.look.locationLocked;
  const ref = locationRef(scene.look);
  const kind =
    scene.look && scene.look.location !== "custom"
      ? scene.look.location
      : "darkVoid";
  // Kept as shot in a switched video: no background, no switch.
  const kept = project.backgrounds !== "real" && !!scene.look?.real;
  const record = () =>
    router.push(`/project/${project.id}/record?scene=${scene.index}`);
  const [allSteps, setAllSteps] = useState(false);

  return (
    <View style={[styles.scene, open && styles.sceneOpen]}>
      <View style={styles.sceneTop}>
        <View style={styles.locThumb}>
          {ref?.uri ? (
            <Image
              source={{ uri: ref.uri }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
            />
          ) : (
            <Frame kind={kind} noArtist relit rounded={false} />
          )}
        </View>
        <View style={styles.flex}>
          <T v="label" numberOfLines={1}>
            {sceneName(scene)}
          </T>
          <T
            v="caption"
            c="smoke"
          >{`${formatTime(scene.section.end - scene.section.start)} · ${takes.length} ${takes.length === 1 ? "take" : "takes"}${guide ? ` · ${shotTitle(guide)}` : ""}`}</T>
        </View>
        {locked ? (
          <View style={styles.lockedPill}>
            <Lock size={12} color={color.ink} />
            <T v="micro" c="ink">
              Locked
            </T>
          </View>
        ) : null}
      </View>

      {scene.look?.spot || scene.look?.stage || kept ? (
        <View style={styles.where}>
          <T v="callout">
            {kept
              ? `As shot${scene.look?.spot ? `: ${scene.look.spot}` : ""}`
              : scene.look?.spot
                ? `Film it in: ${scene.look.spot}`
                : "How to sell it"}
          </T>
          {!kept && scene.look?.stage ? (
            <T v="caption" c="smoke">
              {scene.look.stage}
            </T>
          ) : kept ? (
            <T v="caption" c="smoke">
              No switch on this scene: what&apos;s behind you is what people
              see.
            </T>
          ) : null}
        </View>
      ) : null}

      {open && guide ? (
        <>
          <ShotPicker project={project} scene={scene} guide={guide} />
          <SetGuide3D guide={guide} height={240} />
          {/* The 3D and the list above show most of it: the full steps are one tap away. */}
          <Press
            onPress={() => setAllSteps((v) => !v)}
            style={styles.stepsToggle}
            accessibilityRole="button"
            accessibilityState={{ expanded: allSteps }}
          >
            <T v="callout" c="chalk">
              {allSteps
                ? "Hide the steps"
                : `Show all ${guide.steps.length} steps`}
            </T>
            {allSteps ? (
              <ChevronUp size={18} color={color.smoke} />
            ) : (
              <ChevronDown size={18} color={color.smoke} />
            )}
          </Press>
          {allSteps
            ? guide.steps.map((step, i) => (
                <T key={i} v="caption" c="smoke">{`${i + 1}. ${step}`}</T>
              ))
            : null}
        </>
      ) : null}

      {takes.map((t) => (
        <View key={t.id} style={styles.take}>
          <View style={styles.takeThumb}>
            <Frame kind="room" thumb={t.thumb} relit={false} rounded={false} />
          </View>
          <View style={styles.flex}>
            <T v="callout">{`Take ${takes.indexOf(t) + 1}`}</T>
            <T
              v="caption"
              c="smoke"
            >{`${formatTime(t.end - t.start)}${t.framing ? ` · ${FRAMING_NAME[t.framing]}` : ""}${t.flag ? ` · ${t.flag}` : ""}`}</T>
            {t.review ? (
              <T
                v="caption"
                c={t.review.verdict === "keep" ? "chalk" : "accentText"}
                numberOfLines={3}
              >
                {`${t.review.verdict === "keep" ? "Keeper" : "Run it back"}${t.review.note ? `: ${t.review.note}` : ""}`}
              </T>
            ) : null}
          </View>
          {carry.some((c) => c.id === t.id) ? (
            <View style={styles.bestPill}>
              <Sparkles size={12} color={color.accentText} />
              <T v="micro" c="accentText">
                AI pick
              </T>
            </View>
          ) : null}
          {!locked && !project.shootLocked ? (
            <Press
              onPress={() => apply(project.id, (p) => removeTake(p, t.id))}
              hitSlop={8}
              accessibilityLabel={`Delete take ${takes.indexOf(t) + 1}`}
            >
              <X size={18} color={color.ash} />
            </Press>
          ) : null}
        </View>
      ))}

      {offerCover && cover ? (
        <View style={styles.cover}>
          <T
            v="caption"
            c="smoke"
          >{`Shoot it again as a ${FRAMING_NAME[cover].toLowerCase()} and I'll cut between the two on the beat.`}</T>
          <Button
            label={`Set up a ${FRAMING_NAME[cover].toLowerCase()} take`}
            variant="quiet"
            onPress={() => {
              haptic.select();
              apply(project.id, (p) =>
                setSceneShot(p, scene.index, cover, { by: "artist" }),
              );
            }}
          />
        </View>
      ) : shotAt.length > 1 ? (
        <T
          v="caption"
          c="smoke"
        >{`I'll cut between your ${shotAt.map((f) => FRAMING_NAME[f!].toLowerCase()).join(" and ")} on the beat.`}</T>
      ) : null}

      {project.shootLocked ? null : locked ? (
        <Button
          label="Unlock to shoot more"
          variant="quiet"
          onPress={() => apply(project.id, (p) => unlockScene(p, scene.index))}
        />
      ) : (
        <View style={styles.actions}>
          <Button
            label={
              takes.length ? `Another take` : `Record scene ${scene.index + 1}`
            }
            variant={open ? "primary" : "secondary"}
            disabled={waiting || needsBackground}
            style={styles.flex}
            onPress={record}
          />
          {takes.length ? (
            <Button
              label="Lock scene"
              icon={Check}
              variant="secondary"
              style={styles.flex}
              onPress={() => {
                haptic.confirm();
                apply(project.id, (p) => lockScene(p, scene.index));
              }}
            />
          ) : null}
        </View>
      )}
      {needsBackground ? (
        <Button
          label="Lock this scene's background first"
          variant="quiet"
          onPress={() => router.push(`/project/${project.id}/looks`)}
        />
      ) : null}
      {waiting ? (
        <T v="caption" c="ash">
          Shoot scene 1 first: it sets where the video starts in the song.
        </T>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  block: { gap: space.m },
  explain: {
    gap: space.s,
    padding: space.l,
    borderRadius: radius.l,
    backgroundColor: color.flat,
    borderWidth: 1,
    borderColor: color.hairline,
  },
  scene: {
    gap: space.m,
    padding: space.l,
    borderRadius: radius.l,
    backgroundColor: color.curtain,
    borderWidth: 1,
    borderColor: color.hairline,
  },
  sceneOpen: { borderColor: color.accent },
  sceneTop: { flexDirection: "row", alignItems: "center", gap: space.m },
  locThumb: {
    width: 72,
    height: 48,
    borderRadius: radius.s,
    overflow: "hidden",
    backgroundColor: color.flat,
  },
  lockedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: space.s,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: color.accent,
  },
  take: { flexDirection: "row", alignItems: "center", gap: space.m },
  takeThumb: {
    width: 40,
    height: 56,
    borderRadius: radius.s,
    overflow: "hidden",
    backgroundColor: color.flat,
  },
  bestPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: space.s,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: color.accentSoft,
  },
  actions: { flexDirection: "row", gap: space.s },
  cover: { gap: space.xs },
  stepsToggle: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: space.s,
  },
  matchRow: { flexDirection: "row", alignItems: "center", gap: space.s },
  where: {
    gap: 2,
    padding: space.m,
    borderRadius: radius.m,
    backgroundColor: color.flat,
  },
  matchThumb: {
    width: 64,
    height: 40,
    borderRadius: radius.s,
    overflow: "hidden",
    backgroundColor: color.flat,
  },
  bigPreview: {
    width: "100%",
    aspectRatio: 16 / 9,
    marginTop: space.s,
    borderRadius: radius.m,
    backgroundColor: color.flat,
  },
});

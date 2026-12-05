import { MathUtils, type Object3D } from "three";
import { applyPose, type BattlePose, type PoseBones, type PoseExtra } from "./battlepose";
import { placeBody, type Body as SceneBody, type Place } from "./sexpose";

/**
 * A held pose from a scene, played on a body in the room (LIVE_PLAN.md, P0): the same pose data the big picture
 * used (sexpose.ts SCENE_POSES, battlepose.ts BATTLE_POSES), set on the room's own model instead of a clone in a
 * scene of its own. The body's walk pose is worked out first as usual; this goes on last (Body.pose), set outright
 * on the bones by `applyPose` / `placeBody`, and blended from the walk pose by `weight`, so a scene eases in and out
 * of whatever she was doing rather than snapping.
 *
 * Where it is: `place` is where the body stands in the scene, in the scene's own space (its feet at the scene's
 * middle, y up; sexpose.ts). The body's root is set to it, inside whatever already carries the body about the room
 * (her Sibling's group, a guest's Walker), and that group is stood at the scene's anchor (stagespot.ts), turned to
 * its yaw: so the scene is laid out in the room exactly as it was on the picture's stage.
 */
export interface Staged {
  /** A scene's body pose (sexpose.ts), or a fight pose (battlepose.ts, with `mirror`). */
  pose: SceneBody | BattlePose;
  /** Where the body is in the scene, in its own units (times `stageScale`). */
  place: Place;
  /** 0 leaves the walk pose as it is, 1 is all the staged pose; in between, each bone part way (slerped). */
  weight: number;
  /** The scene's own motion on top: breathing, a tremble on the edge, a flinch (sceneBreath). */
  extra?: PoseExtra;
  /** A fight pose only: mirrored, for a fight on her left. */
  mirror?: boolean;
  /**
   * How much bigger than its own size the body is drawn for the scene (the men's SCENE_MAN_SCALE), eased in with
   * `weight`. 1 or left out keeps it as it is.
   */
  scale?: number;
  /** How big the scene's units are, metres to one (her own size, as the picture's stage was drawn at). */
  stageScale?: number;
  /** Her skirt held up, at the front and the back (0 to 1 each), for as long as the pose holds. */
  lift?: { front: number; back: number };
  /** Her hips turned a little, as the picture's breathing turned them (radians, added on top). */
  sway?: number;
  /**
   * Where the body was before the scene, in the scene's space (as `place`): what its root eases from as the weight
   * comes up, so she steps into the pose from where she stood instead of jumping to the scene's middle. Left out, it
   * eases from the root's own rest.
   */
  from?: Place;
}

/** A body's measures for a staged pose: as sexpose.ts `Posed`, from the room body itself. */
export interface StagedBody {
  root: Object3D;
  bones: PoseBones;
  female: boolean;
  hipsBaseY: number;
  hipsBaseZ: number;
  legLength: number;
}

/** Whether a staged pose is a fight pose (battlepose.ts) rather than a scene's body (sexpose.ts). */
export function isBattlePose(pose: SceneBody | BattlePose): pose is BattlePose {
  return "armNear" in pose;
}

/**
 * Sets a body to a staged pose outright, all of it (weight 1): its bones as the picture set them, and its root at
 * `place`. A fight pose is struck where the body stands, turned by its own turn.
 */
export function applyStaged(body: StagedBody, staged: Staged): void {
  const unit = staged.stageScale ?? 1;
  if (isBattlePose(staged.pose)) {
    const turn = applyPose(body.bones, staged.pose, {
      mirror: staged.mirror ?? false,
      female: body.female,
      legLength: body.legLength,
      hipsBaseY: body.hipsBaseY,
      hipsBaseZ: body.hipsBaseZ,
      extra: staged.extra,
    });
    const { place } = staged;
    body.root.position.set(place.x * unit, place.y * unit, place.z * unit);
    body.root.rotation.set(place.pitch, place.yaw + turn, place.roll, "YXZ");
    return;
  }
  placeBody(
    {
      model: body.root,
      bones: body.bones,
      female: body.female,
      hipsBaseY: body.hipsBaseY,
      hipsBaseZ: body.hipsBaseZ,
      legLength: body.legLength,
      scale: unit,
    },
    staged.pose,
    staged.place,
    staged.extra,
  );
}

/**
 * Breathing, faster and deeper the hotter she is; a tremble on the edge; a flinch when hit (`flinch` 1 fading to 0,
 * `hard` for a blow rather than a jolt). Over any held pose, so one held for a long while still lives: a breath, a
 * hunch from a flinch, her head tipping back as she gets hotter and snapping aside when she's hit. `t` is seconds
 * into the scene, `heat` 0 to 1. Moved out of the fight picture (battleview.ts), which still uses it.
 */
export function sceneBreath(t: number, heat: number, edge: boolean, flinch: number, hard = false): PoseExtra {
  const rate = 1.6 + heat * 2.4;
  const breath = Math.sin(t * rate) * (0.02 + heat * 0.03);
  const tremble = edge ? Math.sin(t * 41) * 0.012 + Math.sin(t * 29) * 0.008 : 0;
  const f = flinch * flinch;
  return {
    torsoX: breath - f * (hard ? 0.25 : 0.12),
    torsoY: tremble,
    headX: -heat * 0.12 + f * 0.1,
    headY: (hard ? f * 0.45 : 0) + tremble * 2,
    headZ: heat * 0.08,
  };
}

/** The picture's slow turn of the hips while a pose holds, hotter a little more (battleview.ts did the same). */
export function sceneSway(t: number, heat: number): number {
  return Math.sin(t * 0.7) * 0.03 * (0.5 + MathUtils.clamp(heat, 0, 1));
}

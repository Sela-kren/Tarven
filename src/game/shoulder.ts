/**
 * Her collarbones (NEW, 2026-12-05; Tarven's tools/blender/shoulder_bones.py gives her rig a `<Name>_Clavicle_<side>`
 * between Torso and each UpperArm). Every pose sets her upper arms as turns from her torso, as it always has; at the
 * end of the frame (player.ts Body.pose) each clavicle takes a share of the arm's lift past SHOULDER.from, turned the
 * way the arm went (up and out for an arm raised to the side, up and forwards for one raised in front), and the upper
 * arm is turned back by as much, so the arm points exactly where the pose put it while her shoulder rises with it: her
 * armpit opens instead of pinching into a slot (the user, 2026-12-05).
 *
 * A body without the bones (his, and any model built before them) is left as it was. No three.js scene objects are
 * made; only the bones' quaternions change.
 */
import { MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { followShare } from "./jointhelp";

/**
 * How her shoulder follows her arm, as a real shoulder girdle does above shoulder height: from `from` (radians of the
 * arm's lift from hanging) the clavicle rises by `share` of the lift beyond it, eased in over `ease` either side, never
 * past `most`. At 150 degrees up that's about 25 degrees of shrug.
 */
export const SHOULDER = {
  from: MathUtils.degToRad(70),
  share: 0.32,
  ease: MathUtils.degToRad(15),
  most: MathUtils.degToRad(32),
} as const;

/** One side's collarbone and the upper arm under it. */
export interface Shoulder {
  clavicle: Object3D;
  upper: Object3D;
}

/** A body's collarbones, or an empty list for a body without them (`name` is its body name, "Female" or "Male"). */
export function shouldersOf(model: Object3D, name: string): Shoulder[] {
  const out: Shoulder[] = [];
  for (const side of ["L", "R"] as const) {
    const clavicle = model.getObjectByName(`${name}_Clavicle_${side}`);
    const upper = model.getObjectByName(`${name}_UpperArm_${side}`);
    if (clavicle && upper && upper.parent === clavicle) out.push({ clavicle, upper });
  }
  return out;
}

/** The clavicle's rise (radians) for an arm lifted `lift` radians from hanging. */
export function shrugFor(lift: number): number {
  const { from, share, ease, most } = SHOULDER;
  const past = lift - from;
  // A soft knee: nothing below from - ease, the straight line above from + ease, a curve between that meets both.
  const soft = past <= -ease ? 0 : past >= ease ? past : ((past + ease) * (past + ease)) / (4 * ease);
  return Math.min(most, share * soft);
}

const DOWN = new Vector3(0, -1, 0);
const dir = new Vector3();
const axis = new Vector3();
const turn = new Quaternion();

/**
 * Puts each clavicle back at rest, before the frame's pose: every pose and arm solve (selfie.ts) works from her torso
 * as if the collarbones weren't there.
 */
export function restShoulders(shoulders: readonly Shoulder[]): void {
  for (const { clavicle } of shoulders) clavicle.quaternion.identity();
}

/**
 * After the frame's pose: each clavicle rises by its arm's share (shrugFor), and the upper arm is turned back by as
 * much, so the arm's own turn from her torso is unchanged. Call restShoulders before the pose.
 */
export function raiseShoulders(shoulders: readonly Shoulder[]): void {
  for (const { clavicle, upper } of shoulders) {
    // The arm as posed, from the torso (the clavicle at rest): where its hanging line now points.
    const arm = upper.quaternion;
    dir.copy(DOWN).applyQuaternion(arm);
    const rise = shrugFor(DOWN.angleTo(dir));
    axis.crossVectors(DOWN, dir);
    if (rise <= 0 || axis.lengthSq() < 1e-10) {
      clavicle.quaternion.identity();
      continue;
    }
    turn.setFromAxisAngle(axis.normalize(), rise);
    clavicle.quaternion.copy(turn);
    // The upper arm under the risen clavicle, turned back so it points as posed: clavicle * upper' = upper.
    upper.quaternion.premultiply(turn.invert());
  }
}

/**
 * Her deltoids (2026-12-05; Tarven's tools/blender/shoulder_bones.py deltoid_apply): raised out to the side, the skin over
 * her shoulder was shared between the clavicle and the upper arm only and drawn in across the chord between them (by 28%
 * at 90 degrees, 70% at 150: a notch where her arm met her trapezius). `DeltoidHi`, `Deltoid`, `DeltoidLo` (children of
 * the clavicle at the shoulder joint) turn by 1/4, 1/2 and 3/4 of the upper arm's turn from the clavicle, so her
 * deltoid turns round the joint in quarter steps and stays round (18% at 90, 48% at 150: what's left is her torso's own
 * share over the top of her shoulder, which doesn't turn). They follow as the matrices are worked out, after
 * raiseShoulders has turned the arm back by the clavicle's rise, so they take the arm's turn from the risen clavicle.
 * Safe to call again. Returns how many bones it set up.
 */
export function installDeltoids(model: Object3D, name: string): number {
  let count = 0;
  for (const side of ["L", "R"] as const) {
    const upper = model.getObjectByName(`${name}_UpperArm_${side}`);
    if (!upper) continue;
    for (const [label, share] of [["DeltoidHi", 0.25], ["Deltoid", 0.5], ["DeltoidLo", 0.75]] as const) {
      const bone = model.getObjectByName(`${name}_${label}_${side}`);
      if (bone && bone.parent === upper.parent && followShare(bone, share, () => upper.quaternion)) count++;
    }
  }
  return count;
}

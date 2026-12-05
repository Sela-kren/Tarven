/**
 * Her hips (2026-12-05; Tarven's tools/blender/hip_bones.py gives her rig the bones, joint_math.py the numbers). Sat
 * down (her thighs 80-120 degrees forwards) her hips collapsed: the skin round the joint was drawn in across the chord
 * between Hips and Thigh, the tops of her thighs flattened, her groin creased hard at the desk and her crotch sat in a
 * pit between her thighs. Now, each side:
 *
 *  - `HipBendHi`, `HipBend`, `HipBendLo` (children of Hips at the thigh's joint) turn by 1/4, 1/2 and 3/4 of the thigh's
 *    turn, so the skin round the joint turns along an arc in quarter steps;
 *  - `HipFront` (a child of HipBend) draws the fold at the front of her hip in a little as she sits;
 *  - `HipRear` (a child of Hips) pushes her rear back and down, so it stays round on the seat (a push, not a turn: a
 *    turning buttock helper sagged);
 *  - `HipInner` (a child of Thigh) draws the tops of her inner thighs in towards her middle, so sat with her knees
 *    together they close over her crotch.
 * The pushes grow with the thigh's swing forwards from hanging (hipFlex), over the ramps below.
 *
 * Her hip joints themselves moved too (Tarven's joint_pivots.py): 3 cm forwards, where her femoral heads are. Measured
 * on her real model (tests/bends.test.ts): sat at the desk nothing round her hip comes in by more than 3% (was 20%) and
 * her thighs don't pass into her belly (did by 3 cm). The bones follow as their matrices are worked out, so every pose
 * source bends them; a body with only the half bend gets that; one without any is left as it was.
 */
import { Vector3, type Object3D } from "three";
import { CHAIN_STEPS, followPush, followShare, pushAmount, sided } from "./jointhelp";

/** How much of the thigh's turn the half bend takes (hip_bones.py BEND_SHARE). */
export const HIP_BEND_SHARE = 0.5;
/** The pushes (joint_math.py HIP_FRONT, HIP_REAR, HIP_INNER; metres at full, their parents' frames) and their ramps. */
export const HIP_PUSHES = {
  // (2026-12-05) No front or rear push now (joint_math.py): drawn in, the front cut her groin deeper; pushed back and
  // down, her rear was drawn into a long sweep. Her hip joint is lower instead (Tarven's joint_pivots.py).
  HipFront: { push: [0, 0, 0], ramp: [50, 110] },
  HipRear: { push: [0, 0, 0], ramp: [40, 110] },
  HipInner: { push: [-0.025, 0, 0], ramp: [40, 100] },
} as const;

const DOWN = new Vector3(0, -1, 0);
const hanging = new Vector3();
/** How far forwards (radians) a thigh swings from hanging: its hanging line's angle forwards, in its hips' frame. */
export function hipFlex(thigh: Object3D): number {
  hanging.copy(DOWN).applyQuaternion(thigh.quaternion);
  return Math.max(0, Math.atan2(-hanging.z, -hanging.y));
}

/**
 * Makes each of `model`'s hip helpers follow its thigh, from now on. Safe to call again (a bone is only set up once).
 * Returns how many it set up.
 */
export function installHipBends(model: Object3D, name: string): number {
  let count = 0;
  for (const side of ["L", "R"] as const) {
    const thigh = model.getObjectByName(`${name}_Thigh_${side}`);
    const half = model.getObjectByName(`${name}_HipBend_${side}`);
    if (!thigh || !half || half.parent !== thigh.parent) continue;
    const steps: [string, number][] = [["HipBendHi", CHAIN_STEPS[0]], ["HipBend", HIP_BEND_SHARE], ["HipBendLo", CHAIN_STEPS[2]]];
    for (const [label, share] of steps) {
      const bone = model.getObjectByName(`${name}_${label}_${side}`);
      if (bone && followShare(bone, share, () => thigh.quaternion)) count++;
    }
    for (const [label, { push, ramp }] of Object.entries(HIP_PUSHES)) {
      const bone = model.getObjectByName(`${name}_${label}_${side}`);
      if (bone && followPush(bone, sided(push, side), () => pushAmount(hipFlex(thigh), ramp))) count++;
    }
  }
  return count;
}

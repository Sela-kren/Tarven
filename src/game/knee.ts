/**
 * Her knees (NEW, 2026-12-05; Tarven's tools/blender/knee_bones.py gives her rig the bones, joint_math.py has the
 * numbers). Her skin used to blend Thigh into Shin evenly over 20 cm round the knee, and linear blend skinning drew it in
 * as she bent: by 29% at 90 degrees and 74% at 150 (a foot up on the desk chair), the front of her knee a wedge and her
 * calf passing 7 cm into the back of her thigh. Now, each side:
 *
 *  - `KneeBendHi`, `KneeBend`, `KneeBendLo` (children of Thigh at the knee) turn by 1/4, 1/2 and 3/4 of the shin's turn;
 *  - `KneeCap` (a child of KneeBend) moves out along the knee's middle line by KNEE_CAP times 1 - cos(bend / 2), so her
 *    kneecap stays round and stands out;
 *  - `KneeBack` (a child of Thigh) and `KneeCalf` (a child of Shin) draw the back of her thigh and her calf in towards
 *    their bones as they meet (from 100 degrees, all of it by 155), so they press together instead of passing through.
 *
 * Measured on her real model as the game skins her (tests/bends.test.ts): at 150 degrees nothing comes in by more than
 * 10.2% and the calf and thigh meet; at 90, 2%. Set up as the bones' matrices are worked out (jointhelp.ts), so every
 * pose that bends a knee bends these; a body without them is left as it was.
 */
import type { Object3D } from "three";
import { CHAIN_STEPS, chainOf, followPush, followShare, pushAmount, sided } from "./jointhelp";

/** The pushes (joint_math.py KNEE_CAP, KNEE_BACK, KNEE_CALF; metres at full) and the deep pushes' ramp (degrees). */
// (2026-12-05) No kneecap push (pushed out 2.8 cm her knee read as an extra segment; the bend chain keeps it round),
// the back of her knee drawn in further over a later ramp (joint_math.py).
export const KNEE_CAP = [0, 0, 0] as const;
export const KNEE_BACK = [0, 0, -0.08] as const;
export const KNEE_CALF = [0, 0, -0.08] as const;
export const KNEE_DEEP = [105, 150] as const;

/** A knee's bend (radians) from its shin's turn: back about x (the game bends a knee as rotation.x = -knee). */
export function kneeBend(shin: Object3D): number {
  const q = shin.quaternion;
  return Math.max(0, 2 * Math.atan2(-q.x, q.w));
}

/** Makes `<name>`'s knee helpers follow their shins. Safe to call again. Returns how many bones it set up. */
export function installKnees(model: Object3D, name: string): number {
  let count = 0;
  for (const side of ["L", "R"] as const) {
    const shin = model.getObjectByName(`${name}_Shin_${side}`);
    const chain = chainOf(model, name, ["KneeBendHi", "KneeBend", "KneeBendLo"], side);
    if (!shin || !chain) continue;
    chain.forEach((bone, i) => {
      if (followShare(bone, CHAIN_STEPS[i], () => shin.quaternion)) count++;
    });
    const pushes: [string, readonly [number, number, number], readonly [number, number] | undefined][] = [
      ["KneeCap", KNEE_CAP, undefined],
      ["KneeBack", KNEE_BACK, KNEE_DEEP],
      ["KneeCalf", KNEE_CALF, KNEE_DEEP],
    ];
    for (const [label, push, ramp] of pushes) {
      const bone = model.getObjectByName(`${name}_${label}_${side}`);
      if (bone && followPush(bone, sided(push, side), () => pushAmount(kneeBend(shin), ramp))) count++;
    }
  }
  return count;
}

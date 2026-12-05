/**
 * Her elbows (2026-12-05; Tarven's tools/blender/elbow_bones.py gives her rig the bones, joint_math.py the numbers). The
 * skin round her elbow is shared over UpperArm, a bend chain and the forearm's bones, so a sharply bent elbow (her hand
 * to her hair, 120-145 degrees) creases at the inside and stays round at the point instead of folding like a hinge in
 * a tube. Each side:
 *
 *  - `ElbowBendHi`, `ElbowBend`, `ElbowBendLo` (children of UpperArm at the elbow) turn by 1/4, 1/2 and 3/4 of the
 *    forearm's swing: its turn less its own twist about its length (which the twist bones take: hand.ts), the twist
 *    found once its bend about the elbow's hinge is taken off (hand.ts hingeTwist);
 *  - `ElbowPoint` (a child of ElbowBend) pushes the point of her elbow out behind by ELBOW_POINT times 1 - cos(bend/2);
 *  - `ElbowInner` (a child of UpperArm) and `ElbowFore` (a child of ForeTwist) draw the end of her biceps and her
 *    forearm's flexors back in towards their bones as they meet (from 80 degrees, all of it by 145), so the crease folds
 *    instead of passing through.
 *
 * Measured on her real model (tests/bends.test.ts): at 145 degrees nothing comes in by more than 8.3% (was 83%). A
 * body with only the half bend (models built between 2026-12-05's first elbow bones and these) gets that half; one
 * without any is left as it was. As hip.ts: done as the bones' matrices are worked out.
 */
import { Quaternion, Vector3, type Object3D } from "three";
import { hingeTwist } from "./hand";
import { CHAIN_STEPS, followPush, followShare, pushAmount, sided } from "./jointhelp";

/** How much of the forearm's swing the half bend takes (elbow_bones.py). */
export const ELBOW_BEND_SHARE = 0.5;
/** The pushes (joint_math.py ELBOW_POINT, ELBOW_INNER, ELBOW_FORE) and the crease pushes' ramp (degrees). */
export const ELBOW_POINT = [0, -0.004, 0.014] as const;
export const ELBOW_INNER = [0, 0, 0.03] as const;
export const ELBOW_FORE = [0, 0, 0.03] as const;
export const ELBOW_DEEP = [80, 145] as const;

/** An elbow's bend (radians) from its forearm's turn: forwards about x (the game bends it as rotation.x = elbow). */
export function elbowBend(fore: Object3D): number {
  const q = fore.quaternion;
  return Math.max(0, 2 * Math.atan2(q.x, q.w));
}

/**
 * Makes `<name>`'s elbow helpers follow their forearms, from now on. Safe to call again. Returns how many bones it set
 * up.
 */
export function installElbowBends(model: Object3D, name: string): number {
  let count = 0;
  for (const side of ["L", "R"] as const) {
    const fore = model.getObjectByName(`${name}_ForeArm_${side}`);
    const hand = model.getObjectByName(`${name}_Hand_${side}`);
    const half = model.getObjectByName(`${name}_ElbowBend_${side}`);
    if (!fore || !hand || !half || half.parent !== fore.parent) continue;
    // The forearm's length in its own frame: its twist is the turn about this (hand.ts installTwist).
    const axis = new Vector3().copy(hand.position).normalize();
    const untwist = new Quaternion();
    const swing = new Quaternion();
    const swingNow = () => {
      untwist.setFromAxisAngle(axis, -hingeTwist(fore.quaternion, axis));
      return swing.copy(fore.quaternion).multiply(untwist);
    };
    const steps: [string, number][] = [["ElbowBendHi", CHAIN_STEPS[0]], ["ElbowBend", ELBOW_BEND_SHARE], ["ElbowBendLo", CHAIN_STEPS[2]]];
    for (const [label, share] of steps) {
      const bone = model.getObjectByName(`${name}_${label}_${side}`);
      if (bone && followShare(bone, share, swingNow)) count++;
    }
    const pushes: [string, readonly [number, number, number], readonly [number, number] | undefined][] = [
      ["ElbowPoint", ELBOW_POINT, undefined],
      ["ElbowInner", ELBOW_INNER, ELBOW_DEEP],
      ["ElbowFore", ELBOW_FORE, ELBOW_DEEP],
    ];
    for (const [label, push, ramp] of pushes) {
      const bone = model.getObjectByName(`${name}_${label}_${side}`);
      if (bone && followPush(bone, sided(push, side), () => pushAmount(elbowBend(fore), ramp))) count++;
    }
  }
  return count;
}

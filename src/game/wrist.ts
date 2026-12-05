/**
 * Her wrists (NEW, 2026-12-05; Tarven's tools/blender/wrist_bones.py). Her skin blended ForeArm into Hand over 3 cm
 * across the wrist, and bent 60 degrees either way the blend's middle came in by 13%: her wrist thinned and the heel of
 * her hand folded into it. `WristBend_<side>` (a child of ForeArm at the wrist) turns by half the hand's turn, and the
 * wrist's skin is shared over the three, so bent 60 degrees it comes in by 3.4% at most.
 *
 * The forearm's own twist needs no share here: the wrist's skin is all ForeArm and Hand, which both carry the whole turn
 * (hand.ts turns the elbow's twist bones back from it), so it doesn't wring. As knee.ts, set up as the bones' matrices
 * are worked out; a body without the bone is left as it was.
 */
import type { Object3D } from "three";
import { followShare } from "./jointhelp";

/** How much of the hand's turn the wrist's bend takes. */
export const WRIST_BEND_SHARE = 0.5;

/** Makes `<name>`'s wrist bends follow their hands. Safe to call again. Returns how many it set up. */
export function installWrists(model: Object3D, name: string): number {
  let count = 0;
  for (const side of ["L", "R"] as const) {
    const bend = model.getObjectByName(`${name}_WristBend_${side}`);
    const hand = model.getObjectByName(`${name}_Hand_${side}`);
    if (!bend || !hand || bend.parent !== hand.parent) continue;
    if (followShare(bend, WRIST_BEND_SHARE, () => hand.quaternion)) count++;
  }
  return count;
}

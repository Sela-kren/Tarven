/**
 * Her corrective joints' common parts (NEW, 2026-12-05; Tarven's tools/blender/joint_math.py has the same numbers and
 * the reasons). Linear blend skinning puts a point shared between two bones on the straight line between where each
 * would take it, so a joint's skin is drawn in towards the joint as it bends (a hinge in a tube: at 150 degrees a 50/50
 * point comes in by 74%). Each joint of hers now has:
 *
 *  - a chain of bend bones at the joint, turned by a quarter, a half and three quarters of the joint's turn (followShare),
 *    so the skin across it is shared over five bones a quarter of the bend apart: at 150 degrees it comes in by 4% at
 *    most from that;
 *  - push bones, children of a bone at the joint, that move (no turn of their own) by a smooth function of the bend
 *    (followPush): the kneecap and the point of the elbow out, the creases (behind the knee, inside the elbow, the front
 *    of the hip) in, her rear back as she sits, her inner thighs together.
 *
 * Every helper is set up to follow as the bones' matrices are worked out (each frame, before drawing), as the forearm's
 * twist bones are (hand.ts), so whatever posed her (walking, a staged scene, a solo pose, a fight picture's copy) bends
 * her without knowing about them. A body without them (his, and models built before them) is left as it was.
 */
import { MathUtils, Quaternion, Vector3, type Object3D } from "three";

/** The bend chain's shares of the joint's turn (joint_math.py STEPS). */
export const CHAIN_STEPS = [0.25, 0.5, 0.75] as const;

const IDENTITY = new Quaternion();
/** Bones already following (a WeakSet, not userData: a cloned model copies userData but not the follower). */
const following = new WeakSet<Object3D>();

/** Smoothstep of x between a and b. */
export function smoothstep(a: number, b: number, x: number): number {
  const t = MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

/** How far a push has gone at a bend (radians): 1 - cos(bend / 2), none for a joint bent back (joint_math.k_of). */
export function pushK(bend: number): number {
  return 1 - Math.cos(Math.max(bend, 0) / 2);
}

/** A push's amount at a bend: smoothstep over `ramp` (degrees) if given, else pushK. */
export function pushAmount(bend: number, ramp?: readonly [number, number]): number {
  return ramp ? smoothstep(MathUtils.degToRad(ramp[0]), MathUtils.degToRad(ramp[1]), bend) : pushK(bend);
}

/**
 * Makes `bone` turn by `share` of the turn `turn()` gives (slerp from rest), as its matrix is worked out. Returns
 * false if it already follows.
 */
export function followShare(bone: Object3D, share: number, turn: () => Quaternion): boolean {
  if (following.has(bone)) return false;
  following.add(bone);
  const update = bone.updateMatrix.bind(bone);
  bone.updateMatrix = () => {
    bone.quaternion.slerpQuaternions(IDENTITY, turn(), share);
    update();
  };
  return true;
}

/**
 * Makes `bone` sit `push` (its parent's frame; metres) times `amount()` from its place, as its matrix is worked out.
 * Its place is wherever it was last put by something else (the Dresser moves her joints as her sliders reshape her),
 * so the push rides on top of that. Returns false if it already follows.
 */
export function followPush(bone: Object3D, push: Vector3, amount: () => number): boolean {
  if (following.has(bone)) return false;
  following.add(bone);
  const base = bone.position.clone();
  const last = bone.position.clone();
  const update = bone.updateMatrix.bind(bone);
  bone.updateMatrix = () => {
    if (!bone.position.equals(last)) base.copy(bone.position);
    bone.position.copy(base).addScaledVector(push, amount());
    last.copy(bone.position);
    update();
  };
  return true;
}

/** A push (x, y, z) on her side: x is her right on her right side, mirrored on her left. */
export function sided(push: readonly [number, number, number], side: "L" | "R"): Vector3 {
  return new Vector3(side === "R" ? push[0] : -push[0], push[1], push[2]);
}

/** The bones of a chain, quarter to three-quarter, or null if the body hasn't them all. */
export function chainOf(model: Object3D, name: string, labels: readonly string[], side: "L" | "R"): Object3D[] | null {
  const out = labels.map((label) => model.getObjectByName(`${name}_${label}_${side}`));
  return out.every((b): b is Object3D => !!b) ? out : null;
}

const swingAxis = new Vector3();
/** The bend (radians, positive forwards) of a limb whose rest hangs `down` from its joint, turned by q. */
export function swingAngle(q: Quaternion, down: Vector3): number {
  swingAxis.copy(down).applyQuaternion(q);
  return down.angleTo(swingAxis);
}

/**
 * A point `local` (the bone's own frame) from where its joint was as her rig was built, riding with the bone as it's
 * posed: its "shape_shift" (Tarven's joint_pivots.py moved her head's, hips' and knees' joints to where she bends,
 * 2026-12-05) added back on. Code that measured from a joint's old place (her eyes from her head's: player.ts eyePoint,
 * selfie.ts, streamcam.ts, seathands.ts) reads it here and is unchanged. A bone without one is its own place.
 */
export function fromBuilt(bone: Object3D, local: Vector3, out: Vector3): Vector3 {
  bone.updateWorldMatrix(true, false);
  const s = bone.userData?.shape_shift as number[] | undefined;
  out.copy(local);
  if (Array.isArray(s) && s.length === 3) out.x += s[0], out.y += s[1], out.z += s[2];
  return out.applyMatrix4(bone.matrixWorld);
}

const ORIGIN = new Vector3();
/** Where a bone's joint was as her rig was built, riding with the bone (fromBuilt at its joint). */
export function builtJoint(bone: Object3D, out: Vector3): Vector3 {
  return fromBuilt(bone, ORIGIN, out);
}

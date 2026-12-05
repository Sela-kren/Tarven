import { MathUtils, Object3D, Quaternion, Vector3 } from "three";

/**
 * Her hands (the rig of 2026-12-05, Tarven's tools/blender/hand_bones.py): a wrist, three joints in every finger and the
 * thumb, and two forearm twist bones. Before it the whole hand was the forearm bone, the four fingers bent together on
 * two bones (HandFingers at the knuckles, HandTips at the middle joints) and the thumb on one (HandThumb); a body built
 * that way (the partner's) still has those, and everything here works on it too, as the old fist did.
 *
 * Bone angles here are in radians; every bone's rest is the identity, lined up with the world as she stands (facing -Z,
 * her right +X), so each hand's own directions (out of its palm, across it, down it) are read off the joints' places.
 * Left and right are mirror images: the same shape curls either hand the same way.
 */

export const FINGERS = ["Index", "Middle", "Ring", "Pinky"] as const;
export type Finger = (typeof FINGERS)[number];
type Triple = readonly [number, number, number];

/**
 * A hand's shape: each finger's bend at its knuckle, middle joint and last joint (in towards the palm), and the thumb:
 * swung out in front of the palm, swung across towards the fingers (about the palm's facing), rolled about its own
 * length, and bent at its knuckle and last joint.
 */
export interface HandShape {
  curl: Readonly<Record<Finger, Triple>>;
  /** Each finger swung across, towards the little finger (positive) or the index (negative), at its knuckle. */
  spread?: Readonly<Partial<Record<Finger, number>>>;
  thumb: readonly [number, number, number, number, number];
}

const fingers = (c: (f: Finger) => Triple): Record<Finger, Triple> =>
  ({ Index: c("Index"), Middle: c("Middle"), Ring: c("Ring"), Pinky: c("Pinky") });

/** Straight out, every joint at rest. */
export const OPEN_HAND: HandShape = { curl: fingers(() => [0, 0, 0]), thumb: [0, 0, 0, 0, 0] };
/**
 * A fist (measured on her: the thumb laid across the index and middle fingers' middle bones). Each finger closes a
 * little more than the one before it, the little finger most.
 */
export const FIST_HAND: HandShape = {
  curl: { Index: [1.35, 1.6, 0.75], Middle: [1.45, 1.65, 0.8], Ring: [1.5, 1.7, 0.85], Pinky: [1.6, 1.75, 0.9] },
  thumb: [0.3, 0, -0.4, 1.2, 0.3],
};
/**
 * How much sooner each finger closes as a hand curls (curlHand): a hand at rest, or loosely closed, curls the little
 * finger most and the index least.
 */
const CURL_LEAD: Readonly<Record<Finger, number>> = { Index: -0.12, Middle: 0, Ring: 0.12, Pinky: 0.26 };
/** And the fingers fan a little apart as they relax, the little finger most. */
const RELAXED_SPREAD: Readonly<Record<Finger, number>> = { Index: -0.05, Middle: 0, Ring: 0.04, Pinky: 0.1 };

/** One hand's bones, and its directions at rest. */
export interface HandBones {
  /** Right 1, left -1. */
  side: 1 | -1;
  fore: Object3D | null;
  /** The wrist; null on a body built before it. */
  hand: Object3D | null;
  twist: Object3D | null;
  twistMid: Object3D | null;
  fingers: Partial<Record<Finger, readonly [Object3D, Object3D, Object3D]>>;
  thumb: readonly [Object3D, Object3D, Object3D] | null;
  /** The old rig's three hand bones (null where the body has the new ones). */
  legacy: { fingers: Object3D | null; tips: Object3D | null; thumb: Object3D | null };
  /** The hand's directions at rest, in its own frame (the world's as she stands); null without the new bones. */
  frame: HandFrame | null;
}

export interface HandFrame {
  /** Out of the palm. */
  palm: Vector3;
  /** Across the knuckles, from the little finger to the index. */
  across: Vector3;
  /** From the wrist down to the middle finger's knuckle. */
  down: Vector3;
  /** Each finger joint's hinge: turning about it by a positive angle bends the finger in towards the palm. */
  hinges: Record<Finger, [Vector3, Vector3, Vector3]>;
  /** The thumb's root bone's length, its swing out in front of the palm, and its joints' hinge. */
  thumbAlong: Vector3;
  thumbOut: Vector3;
  thumbHinge: Vector3;
  /** The wrist's hinge: a positive turn bends the hand in towards the palm. */
  wristHinge: Vector3;
  /** The forearm's length, elbow to wrist, in the forearm's own frame. */
  foreAxis: Vector3;
  /** The palm's middle (between the wrist and the knuckles, a little out on the palm), in the hand's frame. */
  palmCentre: Vector3;
}

/** Finds one hand's bones on a body (`name` "Female" or "Male"; `side` "R" or "L"). */
export function findHand(model: Object3D, name: string, side: "R" | "L"): HandBones {
  const part = (label: string) => model.getObjectByName(`${name}_${label}_${side}`) ?? null;
  const triple = (digit: string) => {
    const a = part(`${digit}1`);
    const b = part(`${digit}2`);
    const c = part(`${digit}3`);
    return a && b && c ? ([a, b, c] as const) : null;
  };
  const hand = part("Hand");
  const found: HandBones = {
    side: side === "R" ? 1 : -1,
    fore: part("ForeArm"),
    hand,
    twist: part("ForeTwist"),
    twistMid: part("ForeTwistMid"),
    fingers: {},
    thumb: triple("Thumb"),
    legacy: { fingers: part("HandFingers"), tips: part("HandTips"), thumb: part("HandThumb") },
    frame: null,
  };
  for (const f of FINGERS) {
    const t = triple(f);
    if (t) found.fingers[f] = t;
  }
  if (hand && found.fingers.Index && found.fingers.Middle && found.fingers.Pinky) found.frame = frameOf(found);
  installTwist(found);
  return found;
}

/** A hand's jointed bones, wrist first (none on the old rig): what a pose that eases between two sets of them turns. */
export function handJoints(b: HandBones): Object3D[] {
  const out: Object3D[] = b.hand ? [b.hand] : [];
  for (const f of FINGERS) out.push(...(b.fingers[f] ?? []));
  if (b.thumb) out.push(...b.thumb);
  return out;
}

/** Whether a body has the hand rig of 2026-12-05 (a wrist and jointed fingers). */
export function hasJointedHand(b: HandBones | null | undefined): b is HandBones & { hand: Object3D; frame: HandFrame } {
  return !!b?.hand && !!b.frame;
}

function frameOf(b: HandBones): HandFrame {
  const f = b.fingers as Record<Finger, readonly [Object3D, Object3D, Object3D]>;
  const across = new Vector3().subVectors(f.Index[0].position, f.Pinky[0].position).normalize();
  const down = f.Middle[0].position.clone().normalize();
  const palm = new Vector3().crossVectors(across, down).normalize().multiplyScalar(b.side);
  const hinges = {} as Record<Finger, [Vector3, Vector3, Vector3]>;
  for (const finger of FINGERS) {
    const bones = f[finger] ?? f.Middle;
    // Its first bone runs from its knuckle to its middle joint (the second bone's place), its others likewise; the
    // last bends about the same hinge as the middle one.
    const one = new Vector3().crossVectors(bones[1].position.clone().normalize(), palm).normalize();
    const two = new Vector3().crossVectors(bones[2].position.clone().normalize(), palm).normalize();
    hinges[finger] = [one, two, two.clone()];
  }
  const thumb = b.thumb;
  const thumbAlong = thumb ? thumb[1].position.clone().normalize() : down.clone();
  const thumbNext = thumb ? thumb[2].position.clone().normalize() : down.clone();
  // Its joints bend it across the palm towards the little finger, and a little out in front of the palm.
  const pad = across.clone().negate().multiplyScalar(0.85).addScaledVector(palm, 0.5).normalize();
  const wristHinge = new Vector3().crossVectors(down, palm).normalize();
  const foreAxis = b.hand ? b.hand.position.clone().normalize() : new Vector3(0, -1, 0);
  const knuckles = f.Middle[0].position;
  return {
    palm,
    across,
    down,
    hinges,
    thumbAlong,
    thumbOut: new Vector3().crossVectors(thumbAlong, palm).normalize(),
    thumbHinge: new Vector3().crossVectors(thumbNext, pad).normalize(),
    wristHinge,
    foreAxis,
    palmCentre: knuckles.clone().multiplyScalar(0.55).addScaledVector(palm, 0.012),
  };
}

const qa = new Quaternion();
const qb = new Quaternion();
const qc = new Quaternion();

/** `out` set to `q` turned towards `target` by `w` (0 keeps q, 1 is target). */
function ease(bone: Object3D, target: Quaternion, w: number): void {
  if (w >= 1) bone.quaternion.copy(target);
  else if (w > 0) bone.quaternion.slerp(target, w);
}

/** Lays a hand shape on her hand, eased on by `w` over how it was. */
export function setHand(b: HandBones | null | undefined, shape: HandShape, w = 1): void {
  if (!b || w <= 0) return;
  if (!b.frame) {
    setLegacyHand(b, shape, w);
    return;
  }
  const fr = b.frame;
  const s = b.side;
  for (const finger of FINGERS) {
    const bones = b.fingers[finger];
    if (!bones) continue;
    const [c1, c2, c3] = shape.curl[finger];
    const [h1, h2, h3] = fr.hinges[finger];
    // The spread is about the palm's facing as the right hand has it, mirrored for the left.
    qa.setFromAxisAngle(fr.palm, (shape.spread?.[finger] ?? 0) * s).multiply(qb.setFromAxisAngle(h1, c1));
    ease(bones[0], qa, w);
    ease(bones[1], qa.setFromAxisAngle(h2, c2), w);
    ease(bones[2], qa.setFromAxisAngle(h3, c3), w);
  }
  if (b.thumb) {
    const [out, acrossBy, roll, knuckle, tip] = shape.thumb;
    qa.setFromAxisAngle(fr.palm, acrossBy * s)
      .multiply(qb.setFromAxisAngle(fr.thumbOut, out))
      .multiply(qc.setFromAxisAngle(fr.thumbAlong, roll * s));
    ease(b.thumb[0], qa, w);
    ease(b.thumb[1], qa.setFromAxisAngle(fr.thumbHinge, knuckle), w);
    ease(b.thumb[2], qa.setFromAxisAngle(fr.thumbHinge, tip), w);
  }
}

/**
 * The old rig's hand (HandFingers, HandTips, HandThumb; battlepose.ts FIST was its fist): the four fingers bend
 * together, as the middle finger's knuckle and middle joint say, and the thumb folds as far as the knuckles have
 * closed. A curledShape lays exactly the old fist's angles on it.
 */
const LEGACY_FIST = { fingers: 1.45, tips: 1.5, thumb: [0.3, 0.9, -0.6] as const };
function setLegacyHand(b: HandBones, shape: HandShape, w: number): void {
  const { fingers, tips, thumb } = b.legacy;
  const s = b.side;
  const [m1, m2] = shape.curl.Middle;
  const t = MathUtils.clamp(m1 / FIST_HAND.curl.Middle[0], 0, 1.2);
  const set = (bone: Object3D | null, x: number, y: number, z: number) => {
    if (!bone) return;
    bone.rotation.set(MathUtils.lerp(bone.rotation.x, x, w), MathUtils.lerp(bone.rotation.y, y, w), MathUtils.lerp(bone.rotation.z, z, w));
  };
  set(fingers, 0, 0, -m1 * (LEGACY_FIST.fingers / FIST_HAND.curl.Middle[0]) * s);
  set(tips, 0, 0, -m2 * (LEGACY_FIST.tips / FIST_HAND.curl.Middle[1]) * s);
  set(thumb, LEGACY_FIST.thumb[0] * t, LEGACY_FIST.thumb[1] * t * s, LEGACY_FIST.thumb[2] * t * s);
}

/**
 * The shape of a hand curled `curl` of the way from open (0) to a fist (1), the fingers closing one after another
 * (the little finger first), fanning a little as they relax. A hand at rest is about 0.25 (battlepose LOOSE_HAND).
 */
export function curledShape(curl: number, out?: HandShape): HandShape {
  const curlOf = (finger: Finger): Triple => {
    const own = MathUtils.clamp(curl * (1 + CURL_LEAD[finger]), 0, 1);
    const [a, b, c] = FIST_HAND.curl[finger];
    // The last joint follows the middle one a little behind, as a closing hand does.
    return [a * own, b * own, c * own ** 1.3];
  };
  const fan = Math.max(0, 1 - Math.abs(curl - 0.3) / 0.5);
  const t = MathUtils.clamp(curl, 0, 1);
  const thumb = FIST_HAND.thumb.map((v, i) => v * (i < 3 ? t : t ** 1.2)) as unknown as HandShape["thumb"];
  const shape: HandShape = {
    curl: fingers(curlOf),
    spread: { Index: RELAXED_SPREAD.Index * fan, Ring: RELAXED_SPREAD.Ring * fan, Pinky: RELAXED_SPREAD.Pinky * fan },
    thumb,
  };
  if (out) Object.assign(out, shape);
  return shape;
}

/** Curls a hand from open (0) to a fist (1) (curledShape), eased on by `w`. */
export function curlHand(b: HandBones | null | undefined, curl: number, w = 1): void {
  if (!b) return;
  setHand(b, curledShape(curl), w);
}

/** Two shapes blended, `t` of the way from `a` to `b`. */
export function blendHand(a: HandShape, b: HandShape, t: number): HandShape {
  const l = (x: number, y: number) => MathUtils.lerp(x, y, t);
  const curl = fingers((f) => [l(a.curl[f][0], b.curl[f][0]), l(a.curl[f][1], b.curl[f][1]), l(a.curl[f][2], b.curl[f][2])]);
  const spread: Partial<Record<Finger, number>> = {};
  for (const f of FINGERS) spread[f] = l(a.spread?.[f] ?? 0, b.spread?.[f] ?? 0);
  return { curl, spread, thumb: a.thumb.map((v, i) => l(v, b.thumb[i])) as unknown as HandShape["thumb"] };
}

/**
 * Bends her wrist: `flex` in towards the palm (positive) or back, `deviate` towards the little finger (positive) or the
 * thumb, eased on by `w`. Does nothing on a body without a wrist.
 */
export function bendWrist(b: HandBones | null | undefined, flex: number, deviate: number, w = 1): void {
  if (!b?.hand || !b.frame || w <= 0) return;
  qa.setFromAxisAngle(b.frame.wristHinge, flex).multiply(qb.setFromAxisAngle(b.frame.palm, deviate * b.side));
  ease(b.hand, qa, w);
}

// ---- The forearm's twist ----------------------------------------------------------------------------------------------

/**
 * The turn of `q` about `axis` (a unit vector in q's own frame), as an angle in radians (-PI to PI): the part of the turn
 * that spins things about that line (the swing-twist split).
 */
export function twistAngle(q: Quaternion, axis: Vector3): number {
  const p = q.x * axis.x + q.y * axis.y + q.z * axis.z;
  let angle = 2 * Math.atan2(p, q.w);
  if (angle > Math.PI) angle -= 2 * Math.PI;
  if (angle < -Math.PI) angle += 2 * Math.PI;
  return angle;
}

const HINGE = new Vector3(1, 0, 0);
const hingeOff = new Quaternion();
const hingeRest = new Quaternion();

/**
 * The forearm's own turn about its length (radians) once its bend about the elbow's hinge (x, as every pose bends it)
 * is taken off: q = R_hinge(bend) R_axis(twist). (2026-12-05) Her forearm is carried 16 degrees out from square to that
 * hinge, so the plain turn about its length (twistAngle) read a bend as a twist: a 120 degree bend with her hand not
 * turned at all came to 51 degrees of "twist", and the twist bones wrung her elbow by that much.
 */
export function hingeTwist(q: Quaternion, axis: Vector3): number {
  hingeOff.setFromAxisAngle(HINGE, -twistAngle(q, HINGE));
  hingeRest.copy(hingeOff).multiply(q);
  return twistAngle(hingeRest, axis);
}

/**
 * The forearm's twist bones, kept turned back from the forearm's own twist (the turn about its length): the one by
 * the elbow by all of it and the middle one by half, so turning her hand over turns her wrist fully, the middle of her
 * forearm half as much and her elbow not at all, as a real forearm does, instead of wringing the skin at the elbow.
 * Done as the bones' matrices are worked out (each frame, before drawing), so whatever turned the forearm needn't know.
 */
function installTwist(b: HandBones): void {
  const fore = b.fore;
  if (!fore || !b.hand) return;
  const axis = b.hand.position.clone().normalize();
  const follow = (bone: Object3D | null, share: number) => {
    if (!bone || bone.userData.twistFollows) return;
    bone.userData.twistFollows = true;
    const update = bone.updateMatrix.bind(bone);
    bone.updateMatrix = () => {
      bone.quaternion.setFromAxisAngle(axis, -hingeTwist(fore.quaternion, axis) * share);
      update();
    };
  };
  follow(b.twist, 1);
  follow(b.twistMid, 0.5);
}

/** The palm's middle in the world, as she's posed now; null on a body without a wrist. */
export function palmWorld(b: HandBones, out: Vector3): Vector3 | null {
  if (!b.hand || !b.frame) return null;
  b.hand.updateWorldMatrix(true, false);
  return out.copy(b.frame.palmCentre).applyMatrix4(b.hand.matrixWorld);
}


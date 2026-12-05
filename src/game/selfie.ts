/**
 * Her with her phone (FEED_STAR.md §8, "Photo poses"): the arm that holds it out, her eyes on it, and one photo pose
 * for each kind of post, laid over whatever her body is doing (player.ts Body.overlay, after the walk, a show pose and
 * anything she's acting out). Nothing here moves her about or holds her still: she walks on, holding the phone, and
 * the photo pose eases off while she's on the move and back on when she stops.
 *
 * The bones are found by name as the fight picture finds them (battlepose.ts poseBones). Her rig's rest is the
 * identity on every bone, lined up with the world as she stands facing -Z (her right is +X), so a direction in her
 * torso's frame is a direction in the arm's own.
 */
import { MathUtils, Object3D, Quaternion, Vector3 } from "three";
import { poseBones, type PoseBones } from "./battlepose";
import { curlHand } from "./hand";
import { fromBuilt } from "./jointhelp";
import type { PostKind, ShootAngle } from "./feedstar";

/** One photo pose per kind of post. */
export type SelfiePose = "stew" | "pour" | "mirror" | "bar" | "candle" | "apron";
export const SELFIE_POSES: readonly SelfiePose[] = ["stew", "pour", "mirror", "bar", "candle", "apron"];

/** The post each pose is for (Feed.POSTS): the camera roll offers that post first for a shot taken in it. */
export const POSE_POST: Readonly<Record<SelfiePose, PostKind>> = {
  stew: "stew",
  pour: "pour",
  mirror: "outfit",
  bar: "tease",
  candle: "lingerie",
  apron: "bare",
};

export const POSE_LABELS: Readonly<Record<SelfiePose, string>> = {
  stew: "Over the stew",
  pour: "The pour",
  mirror: "Mirror check",
  bar: "Leaning on the bar",
  candle: "Lace by candle",
  apron: "Just the apron",
};

/** The rear camera (shooting the room, the phone held up in front of her) or the front one (a selfie at arm's length). */
export type PhoneGrip = "rear" | "selfie";

/** A point in her own frame from her right shoulder: x to her right, y up, z ahead of her (metres). */
export interface Reach {
  x: number;
  y: number;
  z: number;
}

/**
 * Where her hand holds the phone, from her right shoulder, for each selfie angle and for the rear camera. Her arm's
 * about 0.55 m from shoulder to palm: the selfies are at full stretch (past it, the arm just straightens that way),
 * held out to her right so her arm runs in from the edge of the shot and not across her face; the rear camera's held
 * in at her chest. Over the shoulder, the phone's out to her right and high, and she turns her back a little to it.
 */
export const PHONE_REACH: Readonly<Record<ShootAngle | "rear", Reach>> = {
  front: { x: 0.13, y: 0.26, z: 0.5 },
  shoulder: { x: 0.45, y: 0.3, z: 0.2 },
  above: { x: 0.06, y: 0.46, z: 0.36 },
  low: { x: 0.16, y: -0.1, z: 0.55 },
  rear: { x: -0.12, y: 0.02, z: 0.32 },
};

/** Over the shoulder she turns her chest away from the phone (to her left), to show her back and look round at it. */
export const SHOULDER_TURN = 0.38;

/** How far her head will turn to look at the phone, at most (radians). */
const LOOK_LIMIT = 1.05;
/** Her eyes, from her head bone (at the top of her neck), in its own frame. */
export const EYES = new Vector3(0, 0.12, -0.07);
/** The palm, as a share of the way from her elbow to her knuckles. */
const PALM_SHARE = 0.9;
/** How far a jointed hand curls round the phone stood in her palm (hand.ts curlHand, 0 open to 1 a fist). */
const PHONE_CURL = 0.85;
/** Her right elbow points this way as she holds the phone out: down, out to her side and a little back. */
const ELBOW_POLE = new Vector3(0.55, -1, 0.25).normalize();

/** The bones a selfie moves, and where her right palm is on her forearm. */
export interface SelfieRig {
  bones: PoseBones;
  /** Her right palm in the forearm's own frame (the phone sits in it). */
  palm: Vector3;
}

/** Finds a body's selfie bones; null if it hasn't the arm for it. */
export function selfieRig(model: Object3D, name: string): SelfieRig | null {
  const bones = poseBones(model, name);
  if (!bones.upperR || !bones.foreR || !bones.torso || !bones.head) return null;
  const knuckles = bones.fingersR?.position ?? new Vector3(0.09, -0.32, 0.015);
  return { bones, palm: knuckles.clone().multiplyScalar(PALM_SHARE) };
}

/** What the overlay lays on her this frame. */
export interface SelfieFrame {
  /** How she holds the phone: the rear camera at her chest, or a selfie at one of the four angles. */
  grip: PhoneGrip;
  angle: ShootAngle;
  /** The way she faces (player.ts Sibling.facing), for her own frame. */
  heading: number;
  /** How far her arm's out to the phone, 0 to 1. */
  arm: number;
  /** How far her head turns to the phone (its lens for a selfie, its screen otherwise), 0 to 1. */
  lookWeight: number;
  /** A photo pose, and how far she's into it, 0 to 1 (eased off while she walks). */
  pose: SelfiePose | null;
  posed: number;
  /** Over the shoulder: how far she turns her chest away from the phone, 0 to 1. */
  turnAway: number;
}

/** Her right shoulder's point in the world plus a reach in her frame (`heading` is the way she faces, as player.ts). */
export function reachPoint(rig: SelfieRig, heading: number, reach: Reach, out = new Vector3()): Vector3 {
  const shoulder = rig.bones.upperR!;
  shoulder.updateWorldMatrix(true, false);
  shoulder.getWorldPosition(out);
  const rightX = Math.cos(heading);
  const rightZ = -Math.sin(heading);
  const aheadX = -Math.sin(heading);
  const aheadZ = -Math.cos(heading);
  out.x += rightX * reach.x + aheadX * reach.z;
  out.y += reach.y;
  out.z += rightZ * reach.x + aheadZ * reach.z;
  return out;
}

/** Her right palm in the world (where the phone is), as she's posed now. */
export function palmPoint(rig: SelfieRig, out = new Vector3()): Vector3 {
  const fore = rig.bones.foreR!;
  fore.updateWorldMatrix(true, false);
  return out.copy(rig.palm).applyMatrix4(fore.matrixWorld);
}

/** Her eyes in the world, as she's posed now. */
export function eyesPoint(rig: SelfieRig, out = new Vector3()): Vector3 {
  // From her head's joint as it was built (it moved back to where her neck bends, 2026-12-05: jointhelp.ts).
  return fromBuilt(rig.bones.head!, EYES, out);
}

/** The phone stands upright in her palm: its rear lens is at the top, this far above her palm, clear of her fingers. */
export const PHONE_TOP = 0.1;
/**
 * The selfie camera stands a little back of her hand (metres along the line from her face) and a little higher, so her
 * face is at a selfie's distance (her arm's shorter than a phone's wide lens makes it look).
 */
export const SELFIE_BACK = 0.08;
export const SELFIE_RISE = 0.04;
export const SELFIE_NEAR = 0.05;
/**
 * How far below her eyes the selfie camera aims (metres), per angle: a little, so her face sits high in the frame
 * with her chest under it; from above it aims down her top, from low it keeps her face in.
 */
export const AIM_DROP: Readonly<Record<ShootAngle, number>> = { front: 0.14, shoulder: 0.12, above: 0.26, low: 0.04 };
/** The front camera's field of view, top to bottom (degrees): a phone's wide selfie lens, held upright. */
export const SELFIE_FOV = 72;

/**
 * Where the phone's lens is, in the world, as she holds it now, its screen turned to her eyes: the rear camera's (side
 * -1) at the top of the phone upright in her palm; the selfie camera's (side 1) stood back of her hand (SELFIE_BACK).
 */
export function lensPoint(rig: SelfieRig, side: 1 | -1, out = new Vector3()): Vector3 {
  palmPoint(rig, out);
  const eyes = eyesPoint(rig, va);
  const towards = vb.subVectors(eyes, out);
  const span = towards.length();
  if (span < 1e-4) return out;
  towards.divideScalar(span);
  // Upright: the world's up, square to the line to her eyes.
  const up = vc.set(0, 1, 0).addScaledVector(towards, -towards.y);
  if (up.lengthSq() < 1e-6) up.set(0, 0, -1);
  up.normalize();
  return side === 1 ? out.addScaledVector(up, SELFIE_RISE).addScaledVector(towards, -SELFIE_BACK) : out.addScaledVector(up, PHONE_TOP).addScaledVector(towards, -0.02);
}

/**
 * Where her phone arm goes in the selfie camera's own picture, per angle (her frame, from her right shoulder): out of
 * the shot to her side, or up for a shot from above, as an arm held out to a phone reads in a selfie. Seen from the
 * lens, the arm really held out to it comes straight at the camera and fills the frame (the hand right in the lens),
 * so for that one picture it swings out of the way (armForShot), and back after (phonecam.ts, as viewmode.ts shrinks
 * her head for the first-person camera).
 */
export const SHOT_ARM: Readonly<Record<ShootAngle, Reach>> = {
  front: { x: 0.6, y: 0.18, z: 0.18 },
  shoulder: { x: 0.36, y: 0.22, z: -0.35 },
  above: { x: 0.24, y: 0.58, z: 0.12 },
  low: { x: 0.56, y: -0.04, z: 0.1 },
};

/** Her phone arm's bones as they are, to put back after the selfie camera's picture (armForShot). */
export interface HeldArm {
  upper: Quaternion;
  fore: Quaternion;
}

/** Swings her phone arm out of the selfie camera's picture; returns how it was, for putBackArm. */
export function armForShot(rig: SelfieRig, heading: number, angle: ShootAngle): HeldArm | null {
  const { upperR, foreR } = rig.bones;
  if (!upperR || !foreR) return null;
  const held = { upper: upperR.quaternion.clone(), fore: foreR.quaternion.clone() };
  reachFor(rig, reachPoint(rig, heading, SHOT_ARM[angle], new Vector3()), 1);
  return held;
}

export function putBackArm(rig: SelfieRig, held: HeldArm | null): void {
  if (!held) return;
  rig.bones.upperR?.quaternion.copy(held.upper);
  rig.bones.foreR?.quaternion.copy(held.fore);
}

/** Where the selfie camera is and what it looks at, in the world, as she holds the phone now (after applySelfie). */
export function selfieView(rig: SelfieRig, angle: ShootAngle, eye: Vector3, target: Vector3): void {
  lensPoint(rig, 1, eye);
  eyesPoint(rig, target);
  target.y -= AIM_DROP[angle];
}

// Scratch values, reused every frame.
const qa = new Quaternion();
const qb = new Quaternion();
const qParent = new Quaternion();
const va = new Vector3();
const vb = new Vector3();
const vc = new Vector3();
const vd = new Vector3();
const ve = new Vector3();
const forward = new Vector3(0, 0, -1);

/** Her left hand on her hip: player.ts HAND_ON_HIP (the right hand's), mirrored. */
const HIP_HAND = { x: -1.747, y: 0.845, z: 1.34, elbow: 1.506 };

/** Eases a bone's rotation towards Euler angles (radians), by `w`, as the show poses set arms (player.ts poseShow). */
function setBone(bone: Object3D | null, x: number, y: number, z: number, w: number): void {
  if (!bone || w <= 0) return;
  bone.rotation.x = MathUtils.lerp(bone.rotation.x, x, w);
  bone.rotation.y = MathUtils.lerp(bone.rotation.y, y, w);
  bone.rotation.z = MathUtils.lerp(bone.rotation.z, z, w);
}

/**
 * Each photo pose on her body and free (left) arm, eased on by `w`. Arm angles are set outright (positive X swings
 * an arm forwards, positive Z swings the left arm in); the lean and turn of her body go on top of her stance.
 * Negative X on her torso bends her forwards; on her hips, it tips her rear out.
 */
function posePhoto(b: PoseBones, pose: SelfiePose, w: number): void {
  if (w <= 0) return;
  const { hips, torso, head } = b;
  switch (pose) {
    case "stew":
      // Bent over the pot, her free hand held out under it, presenting: "tonight's stew, and me".
      if (torso) torso.rotation.x -= 0.32 * w;
      if (hips) hips.rotation.x -= 0.08 * w;
      setBone(b.upperL, 0.85, 0.2, -0.12, w);
      setBone(b.foreL, 0.7, -0.6, 0, w);
      break;
    case "pour":
      // A tankard raised to the camera in a toast, chin up, leaning back a touch.
      if (torso) torso.rotation.x += 0.06 * w;
      if (head) head.rotation.z += 0.08 * w;
      setBone(b.upperL, 1.75, 0, -0.3, w);
      setBone(b.foreL, 1.35, 0, 0, w);
      break;
    case "mirror":
      // The outfit check: her free hand on her hip, the hip popped out, weight on one leg.
      if (hips) {
        hips.rotation.z += 0.09 * w;
        hips.position.x -= 0.03 * w;
      }
      if (torso) torso.rotation.z -= 0.1 * w;
      setBone(b.upperL, HIP_HAND.x, -HIP_HAND.y, -HIP_HAND.z, w);
      setBone(b.foreL, HIP_HAND.elbow, 0, 0, w);
      setBone(b.thighR, (b.thighR?.rotation.x ?? 0) + 0.12, 0, 0.06, w);
      setBone(b.shinR, -0.3, 0, 0, w);
      break;
    case "bar":
      // Leaning on the bar: bent well forwards with her back arched and her rear out, her free forearm down on the
      // counter in front of her.
      if (torso) torso.rotation.x -= 0.42 * w;
      if (hips) hips.rotation.x -= 0.2 * w;
      if (head) head.rotation.x += 0.15 * w;
      setBone(b.upperL, 0.95, 0.1, -0.12, w);
      setBone(b.foreL, 1.25, 0, 0, w);
      break;
    case "candle":
      // Lace by candlelight: turned away, looking back over her shoulder, her free hand up in her hair.
      if (torso) torso.rotation.y += 0.42 * w;
      if (hips) hips.rotation.z -= 0.06 * w;
      setBone(b.upperL, 2.5, 0.3, -0.55, w);
      setBone(b.foreL, 2.1, 0, 0, w);
      break;
    case "apron":
      // Just the apron: coy, her free arm across her front, knees together, chin down and eyes up at the camera.
      if (torso) torso.rotation.x -= 0.1 * w;
      if (head) head.rotation.x -= 0.12 * w;
      setBone(b.upperL, 0.3, 0, 0.3, w);
      setBone(b.foreL, 1.5, 0, 0, w);
      if (b.thighL) b.thighL.rotation.z -= 0.06 * w;
      if (b.thighR) b.thighR.rotation.z += 0.06 * w;
      break;
  }
}

/**
 * Her right arm reaching for `target` (in the world), a two-bone reach: the elbow bends just enough for her palm to
 * get there (or as near as her arm will go), and the arm swings round so the elbow hangs down and out to her side.
 * Eased on by `w` over whatever her arm was doing.
 */
function reachFor(rig: SelfieRig, target: Vector3, w: number): void {
  const { upperR: upper, foreR: fore, torso } = rig.bones;
  if (!upper || !fore || !torso || w <= 0) return;
  const restUpper = qa.copy(upper.quaternion);
  const restFore = qb.copy(fore.quaternion);
  upper.quaternion.identity();
  fore.quaternion.identity();
  upper.updateWorldMatrix(true, true);
  // Her arm's lengths, in the world, from her rest (shoulder to elbow, elbow to palm).
  const shoulderW = upper.getWorldPosition(va);
  const elbowW = fore.getWorldPosition(vb);
  const palmW = vc.copy(rig.palm).applyMatrix4(fore.matrixWorld);
  const a = shoulderW.distanceTo(elbowW);
  const c = elbowW.distanceTo(palmW);
  // The target in the torso's frame, from the shoulder: the direction the arm goes, and how far.
  torso.getWorldQuaternion(qParent);
  const want = vd.copy(target).sub(shoulderW).applyQuaternion(qParent.invert());
  const reach = MathUtils.clamp(want.length(), Math.abs(a - c) + 0.02, a + c - 0.005);
  want.normalize();
  // The elbow: bent from its rest so the palm is `reach` from the shoulder (the law of cosines).
  const u = ve.copy(fore.position).normalize();
  const v = vc.copy(rig.palm).normalize();
  const restBend = Math.acos(MathUtils.clamp(u.dot(v), -1, 1));
  const inner = Math.acos(MathUtils.clamp((a * a + c * c - reach * reach) / (2 * a * c), -1, 1));
  const axis = vb.crossVectors(u, v);
  if (axis.lengthSq() < 1e-8) axis.set(1, 0, 0);
  axis.normalize();
  const foreTurn = new Quaternion().setFromAxisAngle(axis, Math.PI - inner - restBend);
  // The upper arm: turned so the shoulder-to-palm line runs along `want`, then rolled about it so the elbow hangs
  // towards ELBOW_POLE.
  const hand = vb.copy(rig.palm).applyQuaternion(foreTurn).add(fore.position);
  const handDir = va.copy(hand).normalize();
  const swing = new Quaternion().setFromUnitVectors(handDir, want);
  const elbow = vc.copy(fore.position).applyQuaternion(swing);
  const elbowAcross = elbow.sub(va.copy(want).multiplyScalar(elbow.dot(want)));
  const poleAcross = ve.copy(ELBOW_POLE).sub(va.copy(want).multiplyScalar(ELBOW_POLE.dot(want)));
  if (elbowAcross.lengthSq() > 1e-8 && poleAcross.lengthSq() > 1e-8) {
    elbowAcross.normalize();
    poleAcross.normalize();
    const roll = Math.atan2(va.crossVectors(elbowAcross, poleAcross).dot(want), MathUtils.clamp(elbowAcross.dot(poleAcross), -1, 1));
    swing.premultiply(new Quaternion().setFromAxisAngle(want, roll));
  }
  upper.quaternion.copy(restUpper).slerp(swing, w);
  fore.quaternion.copy(restFore).slerp(foreTurn, w);
  // Her fingers close round the phone: on her jointed hand (hand.ts, 2026-12-05) every finger joint and the thumb, about
  // as far as the old hand's knuckles closed (-1.3 of its fist's 1.45), her wrist straight.
  const b = rig.bones;
  if (b.handR?.frame) {
    b.handR.hand?.quaternion.slerp(new Quaternion(), w);
    curlHand(b.handR, PHONE_CURL, w);
    return;
  }
  if (b.fingersR) b.fingersR.rotation.z = MathUtils.lerp(b.fingersR.rotation.z, -1.3, w);
  if (b.tipsR) b.tipsR.rotation.z = MathUtils.lerp(b.tipsR.rotation.z, -1.2, w);
  if (b.thumbR) b.thumbR.rotation.set(MathUtils.lerp(b.thumbR.rotation.x, 0.2, w), MathUtils.lerp(b.thumbR.rotation.y, 0.5, w), b.thumbR.rotation.z);
}

/** Her head turned to look at `target` (in the world), no further than LOOK_LIMIT, eased on by `w`. */
function lookAt(rig: SelfieRig, target: Vector3, w: number): void {
  const { head } = rig.bones;
  if (!head?.parent || w <= 0) return;
  head.updateWorldMatrix(true, false);
  const eyes = fromBuilt(head, EYES, va);
  head.parent.getWorldQuaternion(qParent);
  const dir = vb.copy(target).sub(eyes).applyQuaternion(qParent.invert());
  if (dir.lengthSq() < 1e-8) return;
  dir.normalize();
  const turn = new Quaternion().setFromUnitVectors(forward, dir);
  const angle = 2 * Math.acos(MathUtils.clamp(Math.abs(turn.w), 0, 1));
  if (angle > LOOK_LIMIT) turn.slerp(new Quaternion(), 1 - LOOK_LIMIT / angle);
  head.quaternion.slerp(turn, w);
}

/**
 * Lays a frame of her with the phone over her pose: the photo pose first (it moves her chest, which carries her
 * shoulder), then the turn away for an over-the-shoulder shot, then her arm out to the phone, then her eyes on it.
 */
export function applySelfie(rig: SelfieRig, f: SelfieFrame): void {
  const b = rig.bones;
  if (f.pose) posePhoto(b, f.pose, f.posed);
  if (f.turnAway > 0 && b.torso) b.torso.rotation.y += SHOULDER_TURN * f.turnAway;
  const reach = reachPoint(rig, f.heading, PHONE_REACH[f.grip === "rear" ? "rear" : f.angle], lookScratch);
  reachFor(rig, reach, f.arm);
  if (f.lookWeight > 0) lookAt(rig, f.grip === "rear" ? palmPoint(rig, lookScratch) : lensPoint(rig, 1, lookScratch), f.lookWeight);
}

const lookScratch = new Vector3();

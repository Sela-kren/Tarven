import { Euler, Group, MathUtils, Object3D, Quaternion, Vector3 } from "three";
import { FAINT_SECONDS, REDRESS_SECONDS } from "./barwork";
import { LOOSE_HAND } from "./battlepose";
import { curlHand, findHand, handJoints, type HandBones } from "./hand";
import { moveVector, resolveCircle, type Rect } from "./collision";
import type { Input } from "./input";
import { BUILT_HEFT, heftedSpring, type SoftHeft } from "./heft";
import { Jiggle, type SpringSettings } from "./jiggle";
import { Jump, SprintTaps, strideAfterLanding, type JumpEvent, type JumpFrame } from "./jump";
import { BUST_SOFT_PARTS, type BustSoftPart } from "./bustbones";
import type { Posture } from "./appearance";
import { BUILT_LEGS, Skirt, type LegSize } from "./skirt";
import { applyStaged, type Staged, type StagedBody } from "./stagepose";
import { installHipBends } from "./hip";
import { installElbowBends } from "./elbow";
import { installKnees } from "./knee";
import { installWrists } from "./wrist";
import { builtJoint } from "./jointhelp";
import { installDeltoids, raiseShoulders, restShoulders, shouldersOf, type Shoulder } from "./shoulder";

/** How much the female's soft parts move, from 0 (still) up; 1 is the tuned amount. */
export const FEMALE_JIGGLE = 1;

/**
 * Secondary motion, by bone. The bounce frequencies sit near a walking step (about 2 a second) so
 * each step sets them going.
 */
const SOFT_PARTS: Record<string, SpringSettings> = {
  // The breasts take about 0.58 of the bust bone's move, evenly over each (BUST_WEIGHT in build_world.py): the gain
  // and limit make up for it. These are for the bust and rear as built; a fuller one is heavier (heft.ts).
  Bust: { frequency: 2.3, damping: 0.2, gain: 0.0038, axes: [0.35, 1, 0.3], limit: 0.033 },
  Glute_L: { frequency: 2.1, damping: 0.22, gain: 0.0022, axes: [0.3, 1, 0.25], limit: 0.018 },
  Glute_R: { frequency: 2.1, damping: 0.22, gain: 0.0022, axes: [0.3, 1, 0.25], limit: 0.018 },
  Belly: { frequency: 2.8, damping: 0.3, gain: 0.0012, axes: [0.2, 1, 0.4], limit: 0.01 },
  // The flesh of the thighs: firmer than the rear and quicker, and it takes under half the skin's weight.
  ThighSoft_L: { frequency: 2.6, damping: 0.26, gain: 0.0018, axes: [0.35, 1, 0.35], limit: 0.012 },
  ThighSoft_R: { frequency: 2.6, damping: 0.26, gain: 0.0018, axes: [0.35, 1, 0.35], limit: 0.012 },
  // Her hair: what hangs from her head, and what falls down her back. Slower and looser than flesh, and it swings
  // across and back more than it bobs; the long ends on her back swing furthest.
  // The head's spring's limit is HAIR_SOFT_REACH in build_world.py, which keeps the locks by her face clear of it.
  HairSoft: { frequency: 1.6, damping: 0.18, gain: 0.004, axes: [1, 0.5, 1], limit: 0.025 },
  // Long hair lies on her back, so it swings back away from her (+z) but never forwards into her, and only a
  // little to the sides, where her back curves round under it.
  HairTail: {
    frequency: 1.3, damping: 0.15, gain: 0.006, axes: [1, 0.4, 1], limit: 0.045,
    range: [[-0.015, 0.015], [-0.02, 0.02], [0, 0.045]],
  },
};

/**
 * Her breasts' own soft bones (bustbones.ts), after 2AM's "4 bones" setup: each breast on its own springs, so they no
 * longer bounce as one block, and in more than one way at once. BustOuter carries the whole breast, about as the Bust
 * bone's spring did; the tip, the top and the side hang from it, each looser and less damped than the one before
 * (the video's stiffness/damping: outer .4/.4, tip .35/.25, top .3/.2, side .22/.14), so they swing on after it, and
 * the side mostly sideways. `kick` is how much of a slap or squeeze each takes (the ones hanging from the outer
 * bone are thrown by it already). Used instead of the Bust bone's spring when the model has them.
 */
const SOFT_BUST: Record<BustSoftPart, SpringSettings & { kick: number }> = {
  // Firmer since 2026-11-21 (the user found them too soft and wobbly): about half the swing, settling in under a
  // second at C (a strong walking bob: outer 17 mm / 0.5 s, side 8 mm / 0.6 s; at O 36 mm / 0.6 s, 13 mm / 1 s).
  Outer: { frequency: 2.9, damping: 0.34, gain: 0.0026, axes: [0.35, 1, 0.3], limit: 0.024, kick: 1 },
  Tip: { frequency: 2.7, damping: 0.26, gain: 0.0019, axes: [0.35, 1, 0.45], limit: 0.012, kick: 0.4 },
  Top: { frequency: 2.5, damping: 0.24, gain: 0.0016, axes: [0.3, 1, 0.5], limit: 0.008, kick: 0.3 },
  Side: { frequency: 2.3, damping: 0.2, gain: 0.0016, axes: [1, 0.6, 0.35], limit: 0.008, kick: 0.3 },
};
/**
 * Her right breast's springs a touch quicker than her left's, so the two drift out of step instead of bouncing as
 * mirror images: the video's "a little more random".
 */
const BUST_SIDE_TUNE: Record<"L" | "R", number> = { L: 1, R: 1.03 };

/** The springs for a soft part by its label, the breasts' own bones included. */
function softSettings(part: string): SpringSettings | undefined {
  const soft = /^Bust(Outer|Tip|Top|Side)_([LR])$/.exec(part);
  if (!soft) return SOFT_PARTS[part];
  const { kick: _kick, ...spring } = SOFT_BUST[soft[1] as BustSoftPart];
  return { ...spring, frequency: spring.frequency * BUST_SIDE_TUNE[soft[2] as "L" | "R"] };
}

/**
 * How a body answers being touched: a jolt of surprise, a slow melt into it, or a twist away. Each plays over
 * whatever pose the body is in and fades out by itself.
 */
export type Reaction = "jolt" | "melt" | "recoil";
/** The soft parts a touch can set bouncing. */
export type SoftPart = "Bust" | "Glute";
const REACTION_TIME: Record<Reaction, number> = { jolt: 0.4, melt: 1.8, recoil: 0.55 };

/**
 * Something she does with her whole body for a moment, acted out on the model rather than cut to (barwork.ts):
 * bending to put a piece back on and pulling it up into place, or going under from drink (a sway, her knees giving,
 * slumping down where she stood). A faint holds once it's done, until it's cleared.
 */
export type Act = "dress" | "faint";
export const ACT_TIME: Record<Act, number> = { dress: REDRESS_SECONDS, faint: FAINT_SECONDS };

/**
 * How she stands to show a guest what they paid to see (show.ts): both hands holding her top pulled down under her
 * breasts, or lifted up over them (the game pulls the cloth with them, `Dresser.setPull`), her skirt lifted at the
 * front, or turned round with it lifted behind. A chest pose ending L or R bares just the one breast, her own left or
 * right, her other hand on her hip.
 */
export type ShowPose = "chestDown" | "chestDownL" | "chestDownR" | "chestUp" | "chestUpL" | "chestUpR" | "frontLift" | "backLift";
export const SHOW_POSES: readonly ShowPose[] = ["chestDown", "chestDownL", "chestDownR", "chestUp", "chestUpL", "chestUpR", "frontLift", "backLift"];
/** How quickly a show pose eases off once it's over, per second. It comes on at once. */
const SHOW_EASE = 3;

const WALK_SPEED = 3.2;
const RUN_SPEED = 5.2;
/**
 * Sprinting (Shift tapped twice while running, then held: jump.ts SprintTaps), RDR2's third speed: about 7 m/s, a
 * flat-out dash. She eases into and out of it at SPRINT_EASE a second (about 0.4 s to get there), so her stride and
 * the camera change over a few steps rather than popping.
 */
const SPRINT_SPEED = 7;
const SPRINT_EASE = 6;
/** Drunker than this she can't sprint (her legs won't have it), and a sprint already going drops back to a run. */
const SPRINT_DRUNK_MAX = 0.5;
/**
 * How much of a run's lean comes from her ankles rather than her waist: the whole body, legs and all, tips forwards
 * over the standing foot, so her head goes out ahead of her hips (RDR2's runs, agreed with the owner 2026-12-04). The
 * rest of the lean bends at the hips as before. Only in a run (with flight); a walk stays upright.
 */
const ANKLE_LEAN = 0.4;
/** How much of her speed a landing's full squash takes off for that moment (a sprint's landing is the heavy one). */
const LAND_SLOW = 0.3;
/** How quickly a jump's change of phase eases away any step in her hips' height (Body.poseJump), seconds. */
const JUMP_HANDOVER = 0.05;
const PLAYER_RADIUS = 0.3;
/**
 * How she turns to face the way she's going: speeding up into the turn at TURN_ACCEL (radians a second, a second)
 * up to TURN_TOP_SPEED, and braking to stop on the new heading. A half turn takes about 0.15 s and a quarter turn
 * 0.1 s, but neither starts with a jerk: the first frame turns only a few degrees.
 */
const TURN_ACCEL = 600;
const TURN_TOP_SPEED = 40;
/** In third person, where she turns right in front of the camera, more gently: a quarter turn in about 0.2 s. */
const GENTLE_TURN_ACCEL = 160;
const GENTLE_TURN_TOP_SPEED = 11;
/** Pace of the short steps taken on the character select screen. */
const STAGE_STEP_SPEED = 1.4;

// Walking drunk. Each amount is at full drunkenness and scales down with it.
/** How far the walk veers off the way you're pushing, in radians. */
const DRUNK_VEER = 0.6;
/** How much slower you go. */
const DRUNK_SLOW = 0.25;
/**
 * How fast the walk catches up with the controls, sober and fully drunk, per second: sober she gets going and pulls up
 * over a fraction of a second, as her legs take up the stride (rather than all at once, sliding along on still
 * legs); drunk, it slides and overshoots. Stopping is a little quicker than starting.
 */
const SOBER_GRIP = 10;
const SOBER_STOP_GRIP = 16;
/** Already walking, how fast a change of direction takes, per second. */
const STEER_GRIP = 22;
const DRUNK_GRIP = 3;
/** You can't quite stand still: the speed of the shuffle while you're not moving. */
const DRUNK_SHUFFLE = 0.35;
/** Above this drunkenness, walking sometimes ends in a stumble; this many a second at full drunkenness. */
const STUMBLE_FROM = 0.5;
const STUMBLE_RATE = 0.5;
const STUMBLE_TIME = 0.45;
const STUMBLE_SPEED = 3;
/** How far the steps fall out of rhythm, as a share of the stride rate. */
const DRUNK_LIMP = 0.35;
/** The whole body sways side to side, and lurches forwards in a stumble. Radians. */
const DRUNK_SWAY = 0.09;
const STUMBLE_LEAN = 0.3;
/** The head lolls side to side and droops, and the chest slumps. Radians. */
const DRUNK_LOLL = 0.2;
const DRUNK_DROOP = 0.18;
const DRUNK_SLUMP = 0.08;

const ELBOW_REST = 0.08;
/**
 * Her arms as they hang, against her model's rest (radians, per model). Her model is real_heroin, built in her own
 * standing pose: upper arms 21° behind her and 16° out from her sides, elbows bent 17°, forearms hanging straight
 * down (measured 2026-11-20, ref/_bridge/idle). Standing still she keeps her arms just as built (the user: idle she
 * should look like real_heroin), so this only takes back the walk's own elbow bend. It was tuned on the old body
 * (forward 0.13, out 0.1, elbow -0.25, to the hero-shooter refs' line), which swung her arms forward and out of her
 * own stance. Standing still only: at first it held through her walk and run too, and the user found her walk and
 * run broken. Carrying and sitting set their own angles, and the posed scenes (cut-ins, comics, fights) keep theirs.
 */
const ARM_HANG: Record<string, { forward: number; out: number; elbow: number }> = {
  Female: { forward: 0, out: 0, elbow: -ELBOW_REST },
};
/**
 * Standing still, how much of her walk style's standing pose (the hip pop, the relaxed knee, the shoulder tilt, the
 * arch) she takes on over her model's own stance. real_heroin is sculpted standing in her own posture, so she keeps
 * it, with only a hint of the style's weight shift for life (breathing stays whole). Walking and running keep all of
 * the style's arch; the hand on her hip (style 5) is a pose of its own and stays whole too.
 */
const OWN_STANCE = 0.15;

/** One way of moving at one speed. Angles are in radians, distances in metres. */
interface Stride {
  /** Stride phase gained per metre travelled. */
  rate: number;
  thighSwing: number;
  /** The thighs swing about a point this far forwards: a run drives the knee up more than it reaches back. */
  thighBias: number;
  /** Knee bend while the leg travels forwards. */
  kneeBend: number;
  /** Knee bend just after the foot leaves the floor, kicking the heel up behind (its peak). */
  heelKick: number;
  /** Knee bend kept as the leg comes out in front, so the foot lands under the knee instead of reaching out. */
  frontKnee: number;
  /** Knee give on the standing leg at mid-stance, taking the weight. */
  stanceKnee: number;
  /**
   * 0 walks: the hips ride highest as the feet pass. 1 runs: lowest at mid-stance with the standing foot on the
   * floor, and `bounce` above rest in the air while the legs are spread.
   */
  flight: number;
  armSwing: number;
  /** Shifts the arm swing backwards (negative) or forwards. */
  armBias: number;
  elbow: number;
  /** Extra elbow bend as each arm swings forwards. */
  elbowFlick: number;
  bounce: number;
  /** Forward lean of the upper body. */
  lean: number;
  /** The hip on the standing leg rises and the other drops. */
  hipRoll: number;
  /** The hips slide over the standing leg. */
  hipShift: number;
  /** The hips turn forwards with the swinging leg. */
  hipTwist: number;
  /** The shoulders turn against the hips. */
  shoulderTwist: number;
  /** The shoulders tilt against the hips. */
  shoulderRoll: number;
  /** The feet step in towards the centre line. */
  crossover: number;
  /** 1 keeps the standing foot on the floor by lowering the hips as the legs spread; 0 lets the body float. */
  plant: number;
  /** How far ahead of the legs the hips turn and roll, in radians of the stride: the hips lead the step. */
  hipLead: number;
  /** How much the arms hang straight down while the body sways, instead of tilting with it. */
  armDangle: number;
  /** The elbows held out from the sides, in radians (the upper arms lifted sideways). */
  armOut: number;
  /** The upper arms rolled inwards about their length, in radians, so bent forearms bring the hands in towards the
   * middle, in front of the hips. */
  armRoll: number;
  /** Moving speed as a share of the normal walking or running speed. */
  pace: number;
}

/**
 * A standing pose with the weight on the right leg and the left leg relaxed. Angles are in radians,
 * distances in metres. Posed and checked in Blender: the bones' X/Y/Z there match three.js.
 */
interface Stance {
  /** The hips slide over the standing leg. */
  hipShift: number;
  /** The hip over the standing leg rises. */
  hipRoll: number;
  /** The relaxed side's hip turns forwards (negative). */
  hipTwist: number;
  /** The shoulders tilt against the hips. */
  shoulderRoll: number;
  shoulderTwist: number;
  headTilt: number;
  /** The standing foot steps in under the body. */
  standIn: number;
  /** The relaxed knee comes forwards and bends; the toe just touches the floor. */
  freeThigh: number;
  freeKnee: number;
  /** The relaxed foot steps in towards the standing foot, turned out. */
  freeIn: number;
  freeTurn: number;
  freeArm: number;
  standArm: number;
  elbow: number;
  /** How far the chest rises with each breath. */
  breath: number;
  /** How much the weight shift grows and eases over time, as a fraction. */
  sway: number;
  /** 1 rests the standing side's hand on its hip, elbow out. */
  handOnHip: number;
  /**
   * The small of the back curves in, in radians: the pelvis tips forwards, pushing the rear up and back,
   * and her upright torso stands over it. Held while walking too; sitting takes it away.
   */
  arch: number;
}

interface Gait {
  walk: Stride;
  run: Stride;
  /** The sprint, a step on from the run (Body.pose's `sprinting` blends from the run to it). */
  sprint: Stride;
  /** Without one, the character stands in the model's resting pose. */
  stance?: Stance;
  /** How much of the stance's standing-still pose to lay over the model's own (1, all of it, if left out). */
  settle?: number;
}

const PLAIN_WALK: Stride = {
  rate: 2.6, thighSwing: 0.62, thighBias: 0, kneeBend: 0.95, heelKick: 0, frontKnee: 0, stanceKnee: 0, flight: 0,
  armSwing: 0.5, armBias: 0, elbow: 0.35, elbowFlick: 0, bounce: 0.03, lean: 0, hipRoll: 0, hipShift: 0, hipTwist: 0,
  shoulderTwist: 0, shoulderRoll: 0, crossover: 0, plant: 0, hipLead: 0, armDangle: 0, armOut: 0, armRoll: 0, pace: 1,
};
/** The heel kick's shape at its highest, so `heelKick` is the peak bend. */
const KICK_PEAK = 0.517;
/** How far each arm swings in across the body as it comes up in front, running, in radians. */
const RUN_ARM_ACROSS = 0.18;
/**
 * Sprinting, how far each arm swings out round her bust as it comes forward (radians), at a bust whose arm spread
 * (armSpreadFor) is SPRINT_AROUND_FULL or more; smaller busts swing out less.
 */
const SPRINT_ARM_AROUND = 0.45;
const SPRINT_AROUND_FULL = 0.15;
/** Which way round rotation.y rolls the left upper arm inwards on this rig (the right is the mirror). */
const ARM_ROLL_SIGN = -1;
/** The original walk at every speed. */
const PLAIN: Gait = { walk: PLAIN_WALK, run: PLAIN_WALK, sprint: PLAIN_WALK };

/**
 * How much sway the female walk and run have at the start, from 1 to 5:
 * 1 plain, 2 a light feminine sway (the reference run's style, RUN_2; the default since 2026-11-23), 3 confident,
 * 4 a runway walk, 5 an exaggerated strut.
 * The player can change it while playing (O).
 */
export const FEMALE_WALK_STYLE = 2;
export const WALK_STYLE_NAMES = ["plain", "light sway", "confident", "runway", "strut"] as const;

/**
 * The anchor levels; 4 is blended between 3 and 5. Level 5 follows the female and runway walk in
 * animation reference: the walk is led from the hips, which roll and turn a beat ahead of the legs; the
 * thighs angle in so the feet land on one line; the legs stay long and glide, with little knee bend or
 * heel kick; the standing foot stays planted so the body sinks between steps instead of floating; the
 * shoulders turn and tilt against the hips while the head stays level; the arms hang loose and swing
 * little; and the steps are slower, so she moves more slowly. An everyday walk rolls and turns the pelvis
 * about 5 degrees; level 5 rolls it about 11 and turns it about 16.
 *
 * The walks take short steps (the thighs swing about 20% less than they did, the steps come quicker, and she
 * goes a little slower), and the front knee keeps a little bend so the foot doesn't reach out. The runs follow
 * a real run (measured on the D:\planet run cycle): the knee drives up and the heel kicks high behind, the foot
 * lands under the knee rather than out in front, the standing knee gives, the hips are lowest at mid-stance and
 * highest in the air, the whole body leans forwards (about 11 degrees), the chest turns hard against the hips,
 * and the arms pump with the elbows bent, most as each hand comes up in front.
 */
/**
 * The everyday run (level 2, the default), after the user's two reference clips (2026-11-23): Ding Tong's "Proper
 * Female Running Animation" and GhostRdrTat's "Subtle feminine Sprint Animation" (Skyrim). Read off them frame by
 * frame: the body upright with only a slight lean, quick short steps, the heel kicking high behind (the shin near
 * level), the feet landing on one narrow line, the elbows bent about square with the hands carried low by the hips in
 * a small pump, and little twist in the hips or shoulders, so the head stays level. Seen from the front or behind,
 * the elbows stand a little out from her sides and the forearms angle in, so the hands come in front of the hips
 * (armOut, armRoll).
 *
 * Its lean went from 0.12 to 0.25 rad (about 14°) on 2026-12-04: RDR2's runs lean the body forwards from the ankles,
 * the head out ahead of the hips (ANKLE_LEAN), more the faster they go. The rest of its look is as the clips had it.
 */
const RUN_2: Stride = {
  rate: 2.9, thighSwing: 0.6, thighBias: 0.22, kneeBend: 1.6, heelKick: 1.0, frontKnee: 0.7, stanceKnee: 0.4,
  flight: 1, armSwing: 0.4, armBias: -0.12, elbow: 1.3, elbowFlick: 0.12, bounce: 0.02, lean: 0.25, hipRoll: 0.07,
  hipShift: 0.025, hipTwist: 0.1, shoulderTwist: 0.12, shoulderRoll: 0.03, crossover: 0.07, plant: 0, hipLead: 0.1,
  armDangle: 0.2, armOut: 0.22, armRoll: 0.28, pace: 1,
};
/**
 * Her sprint (2026-12-04, after RDR2's): the run pushed flat out. Leaning further from the ankles (0.35 rad, about
 * 20°), a longer stride (fewer strides a metre, but at 7 m/s they still come quicker than the run's), the knee driven
 * higher in front and the heel kicked up under her behind, and a strong pump of the arms, elbows held near square,
 * driving straight forwards and back rather than across her. Still hers: the feet on a narrow line, the hips with a
 * little sway, the elbows tucked in.
 */
const SPRINT_2: Stride = {
  rate: 2.45, thighSwing: 0.74, thighBias: 0.36, kneeBend: 1.8, heelKick: 1.35, frontKnee: 0.8, stanceKnee: 0.42,
  flight: 1, armSwing: 0.85, armBias: -0.2, elbow: 1.25, elbowFlick: 0.2, bounce: 0.03, lean: 0.35, hipRoll: 0.06,
  hipShift: 0.02, hipTwist: 0.12, shoulderTwist: 0.16, shoulderRoll: 0.03, crossover: 0.06, plant: 0, hipLead: 0.1,
  // Arms pumping hard forward and back, the hands closed (SPRINT_FIST); the front arm swings out round her bust
  // (SPRINT_ARM_AROUND) and stops below her chin, and the back one drives past her hip. 2026-12-04: the user found the
  // first sprint off and its arms going through her bust; pumped straight and high (armSwing 1, elbows tucked in)
  // they went through it at every cup from F.
  armDangle: 0.1, armOut: 0.12, armRoll: 0.1, pace: 1,
};
const RUN_5: Stride = {
  rate: 2.2, thighSwing: 0.7, thighBias: 0.26, kneeBend: 1.55, heelKick: 0.6, frontKnee: 0.75, stanceKnee: 0.42,
  flight: 1, armSwing: 0.65, armBias: -0.02, elbow: 1.0, elbowFlick: 0.7, bounce: 0.02, lean: 0.19, hipRoll: 0.12,
  hipShift: 0.04, hipTwist: 0.18, shoulderTwist: 0.26, shoulderRoll: 0.05, crossover: 0.055, plant: 0,
  hipLead: 0.2, armDangle: 0.4, armOut: 0, armRoll: 0, pace: 1,
};

function blendStride(a: Stride, b: Stride, t: number): Stride {
  const out = { ...a };
  for (const key of Object.keys(a) as (keyof Stride)[]) out[key] = MathUtils.lerp(a[key], b[key], t);
  return out;
}

/** The strutting run's sprint: most of the way to hers, keeping a little of the strut's swing. */
const SPRINT_5 = blendStride(RUN_5, SPRINT_2, 0.7);

const STYLE_ANCHORS: Record<1 | 2 | 3 | 5, { walk: Stride; run: Stride; sprint: Stride }> = {
  1: { walk: PLAIN_WALK, run: PLAIN_WALK, sprint: PLAIN_WALK },
  2: {
    // The walk to go with the reference run (RUN_2): the same subtle feminine look, the feet on a near line, a light
    // sway of the hips that the shoulders barely answer, and relaxed, slightly bent arms.
    walk: {
      rate: 2.95, thighSwing: 0.48, thighBias: 0.03, kneeBend: 0.9, heelKick: 0.15, frontKnee: 0.06, stanceKnee: 0.06,
      flight: 0, armSwing: 0.3, armBias: -0.06, elbow: 0.35, elbowFlick: 0.2, bounce: 0.015, lean: 0, hipRoll: 0.09,
      hipShift: 0.03, hipTwist: 0.13, shoulderTwist: 0.1, shoulderRoll: 0.04, crossover: 0.075, plant: 1,
      hipLead: 0.12, armDangle: 0.45, armOut: 0, armRoll: 0, pace: 0.92,
    },
    run: RUN_2,
    sprint: SPRINT_2,
  },
  3: {
    // Confident: chest up and shoulders back (the upper body leans back a touch), a firm, even step, the hips
    // swaying from side to side but the feet on two close lines rather than crossing, and the arms swinging freely,
    // nearly straight, from relaxed shoulders, the hand just coming up as it swings forwards.
    walk: {
      rate: 3.05, thighSwing: 0.47, thighBias: 0.03, kneeBend: 0.8, heelKick: 0.1, frontKnee: 0.05, stanceKnee: 0.05,
      flight: 0, armSwing: 0.4, armBias: -0.04, elbow: 0.12, elbowFlick: 0.22, bounce: 0.012, lean: -0.05,
      hipRoll: 0.13, hipShift: 0.045, hipTwist: 0.2, shoulderTwist: 0.15, shoulderRoll: 0.05, crossover: 0.05,
      plant: 1, hipLead: 0.25, armDangle: 0.7, armOut: 0, armRoll: 0, pace: 0.88,
    },
    run: blendStride(RUN_2, RUN_5, 1 / 3),
    sprint: blendStride(SPRINT_2, SPRINT_5, 1 / 3),
  },
  5: {
    walk: {
      rate: 4.05, thighSwing: 0.4, thighBias: 0.03, kneeBend: 0.6, heelKick: 0.06, frontKnee: 0.05, stanceKnee: 0.05,
      flight: 0, armSwing: 0.22, armBias: -0.04, elbow: 0.22, elbowFlick: 0.3, bounce: 0, lean: 0.02, hipRoll: 0.2,
      hipShift: 0.075, hipTwist: 0.28, shoulderTwist: 0.18, shoulderRoll: 0.09, crossover: 0.1, plant: 1,
      hipLead: 0.4, armDangle: 0.85, armOut: 0, armRoll: 0, pace: 0.7,
    },
    run: RUN_5,
    sprint: SPRINT_5,
  },
};

/** The walk, run and sprint for a style level from 1 to 5; fractions blend between levels. */
export function styledStrides(level: number): { walk: Stride; run: Stride; sprint: Stride } {
  const l = MathUtils.clamp(level, 1, 5);
  const [from, to, t] = l <= 2
    ? [STYLE_ANCHORS[1], STYLE_ANCHORS[2], l - 1]
    : l <= 3
      ? [STYLE_ANCHORS[2], STYLE_ANCHORS[3], l - 2]
      : [STYLE_ANCHORS[3], STYLE_ANCHORS[5], (l - 3) / 2];
  return {
    walk: blendStride(from.walk, to.walk, t),
    run: blendStride(from.run, to.run, t),
    sprint: blendStride(from.sprint, to.sprint, t),
  };
}

/**
 * The standing pose at levels 1, 3 and 5 of the same scale as the walk; 2 and 4 blend between them.
 * 1 stands easy with a hint of weight on one leg. 3 is a relaxed contrapposto: weight on the right leg,
 * hip out, the left knee forward and in, shoulders tilted against the hips. 5 pushes it: a big hip pop,
 * the relaxed knee crossing in front, the head tilted, and the right hand on the hip with the elbow out.
 */
const STANCE_ANCHORS: Record<1 | 3 | 5, Stance> = {
  1: {
    hipShift: 0.012, hipRoll: 0.025, hipTwist: -0.02, shoulderRoll: 0.015, shoulderTwist: 0.01, headTilt: 0.015,
    standIn: 0.01, freeThigh: 0.1, freeKnee: 0.14, freeIn: 0.03, freeTurn: -0.05, freeArm: 0.02, standArm: 0.03,
    elbow: 0.12, breath: 0.01, sway: 0.1, handOnHip: 0, arch: 0.07,
  },
  3: {
    hipShift: 0.045, hipRoll: 0.095, hipTwist: -0.09, shoulderRoll: 0.06, shoulderTwist: 0.06, headTilt: 0.07,
    standIn: 0.035, freeThigh: 0.42, freeKnee: 0.524, freeIn: 0.13, freeTurn: -0.2, freeArm: 0.04, standArm: 0.14,
    elbow: 0.22, breath: 0.012, sway: 0.15, handOnHip: 0, arch: 0.11,
  },
  5: {
    hipShift: 0.075, hipRoll: 0.16, hipTwist: -0.15, shoulderRoll: 0.1, shoulderTwist: 0.1, headTilt: 0.12,
    standIn: 0.05, freeThigh: 0.5, freeKnee: 0.66, freeIn: 0.22, freeTurn: -0.32, freeArm: 0.08, standArm: 0.14,
    elbow: 0.25, breath: 0.014, sway: 0.2, handOnHip: 1, arch: 0.15,
  },
};

/** The standing pose for a style level from 1 to 5. The hand only goes to the hip between 4 and 5. */
export function styledStance(level: number): Stance {
  const l = MathUtils.clamp(level, 1, 5);
  const [from, to, t] = l <= 3 ? [STANCE_ANCHORS[1], STANCE_ANCHORS[3], (l - 1) / 2] : [STANCE_ANCHORS[3], STANCE_ANCHORS[5], (l - 3) / 2];
  const out = { ...from };
  for (const key of Object.keys(from) as (keyof Stance)[]) out[key] = MathUtils.lerp(from[key], to[key], t);
  out.handOnHip = MathUtils.clamp(l - 4, 0, 1);
  return out;
}

function feminine(level: number): Gait {
  return { ...styledStrides(level), stance: styledStance(level), settle: OWN_STANCE };
}

/**
 * The right arm with its hand resting on the right hip, elbow out to the side and a little back:
 * found by searching the arm's angles against the female model in Blender.
 */
const HAND_ON_HIP = { upper: new Vector3(-1.747, 0.845, 1.34), elbow: 1.506 };

/** Baring just the one breast, she turns that one a little towards them (radians). */
const ONE_BREAST_TURN = 0.18;

/** Turned round to show her behind: most of the way, so she can still look back over her shoulder. */
const BACK_TURN = Math.PI * 0.95;

const BREATH_PERIOD = 3.8;
const SWAY_PERIOD = 7;
/** The standing side's elbow bends a little more. */
const RESTING_ELBOW_STAND = 0.08;
const NO_STANCE: Stance = {
  hipShift: 0, hipRoll: 0, hipTwist: 0, shoulderRoll: 0, shoulderTwist: 0, headTilt: 0, standIn: 0, freeThigh: 0,
  freeKnee: 0, freeIn: 0, freeTurn: 0, freeArm: 0, standArm: 0, elbow: 0, breath: 0, sway: 0, handOnHip: 0, arch: 0,
};

/** How far the shoe reaches in front of and behind the shin, for keeping a planted foot out of the floor. */
const TOE_REACH = 0.18;
const HEEL_REACH = 0.08;
/** The most the toe of the back foot pulls the body down, in metres, however far the foot tips. */
const TOE_DIP_MAX = 0.03;
/** How gradually the weight passes between the feet, in metres of difference in their heights (softMin). */
const FOOT_HANDOVER = 0.05;
/** How gently a bend that starts partway through the stride eases in, as a share of its whole range (ramp). */
const RAMP_EASE = 0.25;

/** How far (in sine of the shin's tip) the heel or toe dip eases in from the shin standing upright. */
const TIP_EASE = 0.12;

/** Math.max(0, x), eased in over the first `e` so it starts without a corner. */
function easeIn(x: number, e: number): number {
  if (x <= 0) return 0;
  return x < e ? (x * x) / (2 * e) : x - e / 2;
}

/**
 * Like Math.max(0, x) for x up to 1, but easing in over the first RAMP_EASE instead of starting at full speed, so a
 * knee or elbow doesn't snap into its bend; scaled so it still reaches 1 at 1.
 */
function ramp(x: number): number {
  if (x <= 0) return 0;
  const eased = x < RAMP_EASE ? (x * x) / (2 * RAMP_EASE) : x - RAMP_EASE / 2;
  return eased / (1 - RAMP_EASE / 2);
}

/** The smaller of a and b, blended over a difference of `k` so it never turns a corner (a polynomial smooth min). */
function softMin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
}

/**
 * How far the chest leans back for each radian of arch, against the pelvis tipping forwards by one: a little
 * over one, so her torso stands upright, a touch back, and the bend is in the small of her back. The curve
 * itself is in her shape: the Back arch slider draws the small of her back in (appearance.ts), only at the back.
 * Bones alone can't: sliding or bending the torso back moves her front with it, and pushes her belly out.
 */
const ARCH_CHEST = 1.15;

/**
 * How far back a torso leans to stand over its pelvis as the arch tips it, with her ribcage's own lean (the
 * Upper back arch): scenes that copy a posed body and then set the torso's angle outright add this, so the
 * copy keeps her posture.
 */
export function chestOverHips(torso: Object3D): number {
  return -(torso.parent?.rotation.x ?? 0) * ARCH_CHEST + ((torso.userData.chestLean as number | undefined) ?? 0);
}

/** How much of the upper body's tilt and turn the neck takes back, keeping the gaze level. */
const HEAD_STEADY = 0.85;

/** How far loose hair trails behind while walking. */
const HAIR_TRAIL = 0.22;
/** How far hair bounces with each step. */
const HAIR_BOB = 0.12;
const STRAND_SWAY = 0.1;
const BUN_BOB = 0.07;
const BUN_SWAY = 0.05;

const CARRY_UPPER_ARM = 0.3;
const CARRY_ELBOW = 0.95;
/** Her hands curled a little more round the tray than they hang loose (0 open, 1 a fist). */
const CARRY_GRIP = 0.35;
/** How far her fingers close sprinting (curlHands; LOOSE_HAND at rest, CARRY_GRIP holding something). */
const SPRINT_FIST = 0.75;
const CARRY_POSITION = new Vector3(0, 1.02, -0.42);
const SIT_THIGH = 1.5;
const SIT_KNEE = 1.5;
const SIT_UPPER_ARM = 0.3;
const SIT_ELBOW = 0.8;
/** How far the hips sit above the seat surface. */
// (2026-12-05: 0.07 before her hip joints moved 3 cm forwards, which left the backs of her thighs lower under the joint;
// knee.ts / hip.ts, Tarven's joint_pivots.py.)
// (2026-12-05, later) 0.13: her hip joint is 6 cm lower now (at her pubic bone, Tarven's joint_pivots.py) and her rear
// turns with her thighs from 4 cm under it (hip_bones.py), so sat down the backs of her thighs and her rear are 4.0 cm
// further under her hips' bone (measured in Blender on the master, 17.3 to 21.3 cm).
const SIT_CLEARANCE = 0.13;

function requirePart(root: Object3D, name: string): Object3D {
  const part = root.getObjectByName(name);
  if (!part) throw new Error(`Character model is missing "${name}"`);
  return part;
}

/** One jointed character model. Positive X rotation swings a limb forwards. */
export class Body {
  readonly root: Object3D;
  gait: Gait;
  /** How drunk this character is, from 0 to 1: the head lolls and the chest slumps. */
  drunk = 0;
  /** The female walk's style level, 1 to 5; null for a body with only the plain walk. */
  private style: number | null;
  private readonly hips: Object3D;
  private hipsBaseY: number;
  /** Where the hips sit front to back at rest, for the arch to move them back from. */
  private hipsBaseZ: number;
  /** From the hip joint to the floor. */
  private legLength: number;
  private readonly torso: Object3D;
  /** Seconds of standing animation, for breathing and the slow weight shift. */
  private clock = 0;
  /** Springs on the soft parts; only models with those bones get them. */
  private readonly jiggles: Jiggle[] = [];
  /** A long skirt that swings clear of the legs; only models built with skirt panels have one. */
  private skirt: Skirt | null;
  /** A reaction to being touched, playing over the pose, and how far through it is (0 to 1). */
  private reaction: { kind: Reaction; done: number } | null = null;
  /** Time the skirt has not yet caught up with. */
  private skirtTime = 0;
  /** Her head bone; the first-person camera (viewmode.ts) looks out from it. */
  readonly head: Object3D;
  private readonly thighL: Object3D;
  private readonly thighR: Object3D;
  private readonly shinL: Object3D;
  private readonly shinR: Object3D;
  private readonly upperArmL: Object3D;
  private readonly upperArmR: Object3D;
  private readonly foreArmL: Object3D;
  private readonly foreArmR: Object3D;
  /**
   * Each hand (hand.ts): right, then left. Her wrist and every finger joint, or on a body built before them, the three
   * bones of the old hand (or none).
   */
  private readonly hands: readonly [HandBones, HandBones];
  // Only characters with loose hair have these bones.
  private readonly bun: Object3D | undefined;
  private readonly strandL: Object3D | undefined;
  private readonly strandR: Object3D | undefined;
  private sitKnee = SIT_KNEE;
  private readonly name: string;
  /** How much thicker and longer the legs are than as built, for the skirt to clear. */
  private legSize: LegSize = BUILT_LEGS;
  /** How far the arms hang out from the sides, in radians, so a wider or fuller figure keeps its hands clear. */
  private armSpread = 0;
  /** Added to the walk style's arch, from the look's Back arch slider; the arch never goes below none. */
  /** Her Posture sliders' settings, on top of the walk style's own arch. */
  private posture: Posture = { arch: 0, chest: 0 };
  /** What she's acting out right now, and how far through it (0 to 1). */
  private acting: { kind: Act; done: number } | null = null;
  /** A show pose held over the standing pose, and how far it's on (0 to 1); `showHeld` false lets it ease off. */
  /**
   * Laid over her pose every frame after what she's acting out (and before a staged scene's pose), if set: her phone
   * held up and a photo pose with it (phonecam.ts, selfie.ts). It sets her bones itself, by name.
   */
  overlay: (() => void) | null = null;
  /** Each side's collarbone and the upper arm under it (shoulder.ts), or none. */
  private readonly shoulders: Shoulder[];
  private show: ShowPose | null = null;
  private showAmount = 0;
  private showHeld = false;
  /** The root's own turn as loaded, for a pose that turns her round to add to. */
  private readonly rootTurn: number;
  /** A jump going on (jump.ts), or null. */
  private jump: JumpFrame | null = null;
  /**
   * Smoothing the jump's hand-overs: where her hips were last frame, the jump phase they were posed in, and how far
   * the hips still have to make up from a change of phase (eased away over JUMP_HANDOVER), so the gait handing over
   * to the dip, the dip to the air and the air to the landing never jolt her up or down in one frame.
   */
  private lastHipsY: number | null = null;
  private lastJumpPhase: JumpFrame["phase"] | null = null;
  private jumpCarry = 0;
  /** The last frame's length, from `advance`, for easing within a pose. */
  private frameTime = 0;
  /** A held pose from a scene in the room (stagepose.ts), laid over everything at the end of `pose`; null with none. */
  private staged: Staged | null = null;
  /** Whether the last frame was staged, so the root goes back to its rest the frame it stops. */
  private stagedOn = false;
  /** The root's place, turn and size as loaded, which a staged pose moves and puts back. */
  private readonly rootRest: { position: Vector3; rotation: Euler; scale: Vector3 };
  /** Where the hips sit side to side at rest: a staged pose stands them there, as the picture's copy stood. */
  private readonly hipsBaseX: number;
  /** The bones a staged pose sets (battlepose.ts PoseBones), and what the walk pose had them at, to blend from. */
  private readonly stageBones: StagedBody["bones"];
  private readonly stageFrom = new Map<Object3D, Quaternion>();

  constructor(model: Object3D, name: string) {
    this.name = name;
    const part = (label: string) => requirePart(model, `${name}_${label}`);
    this.root = requirePart(model, name);
    this.rootTurn = this.root.rotation.y;
    this.hips = part("Hips");
    this.hipsBaseY = this.hips.position.y;
    this.hipsBaseZ = this.hips.position.z;
    this.hips.userData.baseY = this.hipsBaseY;
    this.hips.userData.baseZ = this.hipsBaseZ;
    this.torso = part("Torso");
    this.head = part("Head");
    this.style = name === "Female" ? FEMALE_WALK_STYLE : null;
    this.gait = this.style === null ? PLAIN : feminine(this.style);
    this.legLength = this.hipsBaseY + part("Thigh_L").position.y;
    this.thighL = part("Thigh_L");
    this.thighR = part("Thigh_R");
    this.shinL = part("Shin_L");
    this.shinR = part("Shin_R");
    this.upperArmL = part("UpperArm_L");
    this.upperArmR = part("UpperArm_R");
    this.foreArmL = part("ForeArm_L");
    this.foreArmR = part("ForeArm_R");
    this.hands = [findHand(model, name, "R"), findHand(model, name, "L")];
    // Her collarbones, if her rig has them (shoulder.ts): none on a man's, or on a model built before them.
    this.shoulders = shouldersOf(model, name);
    // Her hip and elbow bends (hip.ts, elbow.ts) follow her thighs and forearms whoever poses them, if her rig has them.
    installHipBends(model, name);
    installElbowBends(model, name);
    // Her knees', wrists' and deltoids' corrective bones (knee.ts, wrist.ts, shoulder.ts; 2026-12-05) likewise.
    installKnees(model, name);
    installWrists(model, name);
    installDeltoids(model, name);
    this.bun = model.getObjectByName(`${name}_Bun`);
    this.strandL = model.getObjectByName(`${name}_Strand_L`);
    this.strandR = model.getObjectByName(`${name}_Strand_R`);
    // With the breasts' own bones, they spring instead of the Bust bone (which then holds still, as the video's spine
    // bone does). Each breast's outer bone first: the three hanging from it swing on where it has just moved to.
    const softBust = model.getObjectByName(`${name}_BustOuter_L`) !== undefined;
    const parts = [
      ...Object.keys(SOFT_PARTS).filter((part) => !(softBust && part === "Bust")),
      ...(softBust ? (["L", "R"] as const).flatMap((side) => BUST_SOFT_PARTS.map((part) => `Bust${part}_${side}`)) : []),
    ];
    for (const part of parts) {
      const bone = model.getObjectByName(`${name}_${part}`);
      const settings = softSettings(part);
      if (bone && settings) this.jiggles.push(new Jiggle(bone, settings, name === "Female" ? FEMALE_JIGGLE : 1));
    }
    this.skirt = this.findSkirt();
    this.rootRest = { position: this.root.position.clone(), rotation: this.root.rotation.clone(), scale: this.root.scale.clone() };
    this.hipsBaseX = this.hips.position.x;
    const [right, left] = this.hands;
    this.stageBones = {
      hips: this.hips, torso: this.torso, head: this.head,
      upperL: this.upperArmL, upperR: this.upperArmR, foreL: this.foreArmL, foreR: this.foreArmR,
      thighL: this.thighL, thighR: this.thighR, shinL: this.shinL, shinR: this.shinR,
      fingersL: left.legacy.fingers, fingersR: right.legacy.fingers, tipsL: left.legacy.tips, tipsR: right.legacy.tips,
      thumbL: left.legacy.thumb, thumbR: right.legacy.thumb, handL: left, handR: right,
    };
  }

  private findSkirt(): Skirt | null {
    const legs: [Object3D, Object3D][] = [[this.thighL, this.shinL], [this.thighR, this.shinR]];
    // Searched under the body's own root: a sibling's body is moved out of the loaded model into its own group.
    return Skirt.find(this.root, this.name, this.hips, legs, this.name === "Female" ? FEMALE_JIGGLE : 1, this.legSize);
  }

  /**
   * Takes the bones' current places as the body's rest, after a new look reshaped it. Call with the bones
   * at rest, as `Dresser.apply` leaves them.
   */
  refreshRest(
    legSize: LegSize = BUILT_LEGS, armSpread = 0, posture: Posture = { arch: 0, chest: 0 }, heft: SoftHeft = BUILT_HEFT,
  ): void {
    this.legSize = legSize;
    this.armSpread = armSpread;
    // Copies of her posed elsewhere (the fight picture) hang their arms clear of her by the same amount.
    this.torso.userData.armSpread = armSpread;
    this.posture = posture;
    this.hipsBaseY = this.hips.position.y;
    this.hipsBaseZ = this.hips.position.z;
    // ...and stand them at her hips' rest, however she was crouched or bobbing in the room when copied.
    this.hips.userData.baseY = this.hipsBaseY;
    this.hips.userData.baseZ = this.hipsBaseZ;
    this.legLength = this.hipsBaseY + this.thighL.position.y;
    for (const jiggle of this.jiggles) {
      // A fuller bust or rear is heavier: it swings further and a little slower.
      const part = jiggle.bone.name.slice(this.name.length + 1);
      const base = softSettings(part);
      const weight = part.startsWith("Bust") ? heft.bust : part.startsWith("Glute") ? heft.rear : 1;
      if (base) jiggle.retune(heftedSpring(base, weight));
      jiggle.rebase();
    }
    this.skirt?.dispose();
    this.skirt = this.findSkirt();
    this.skirtTime = 0;
  }

  /** Hair follows the stride, so it settles by itself when the character stops or sits. */
  private swayHair(stride: number, swing: number): void {
    const phase = Math.sin(stride);
    const bounce = Math.sin(stride * 2);
    if (this.bun) {
      this.bun.rotation.x = bounce * BUN_BOB * swing;
      this.bun.rotation.z = phase * BUN_SWAY * swing;
    }
    const trail = (bounce * HAIR_BOB - HAIR_TRAIL) * swing;
    if (this.strandL) {
      this.strandL.rotation.x = trail;
      this.strandL.rotation.z = phase * STRAND_SWAY * swing;
    }
    if (this.strandR) {
      this.strandR.rotation.x = trail;
      this.strandR.rotation.z = phase * STRAND_SWAY * swing;
    }
  }

  /** How far to lower the whole character so it rests on a seat of this height. */
  seatedOffset(seatHeight: number): number {
    // Worked out in the model's own size; a taller or shorter character is the model scaled.
    const scale = this.root.scale.y;
    const seat = seatHeight / scale;
    // Long shins angle forwards so the feet rest on the floor instead of passing through it.
    const kneeHeight = this.hipsBaseY + this.thighL.position.y + this.shinL.position.y;
    const seatedKneeHeight = seat + SIT_CLEARANCE + this.thighL.position.y;
    this.sitKnee = SIT_KNEE - Math.acos(Math.min(1, seatedKneeHeight / kneeHeight));
    return (seat + SIT_CLEARANCE - this.hipsBaseY) * scale;
  }

  get walkStyle(): number | null {
    return this.style;
  }

  /** True for a body built with skirt panels, which swing clear of the legs. */
  get hasSkirt(): boolean {
    return this.skirt !== null;
  }

  /** Changes the female walk and run to another style level; does nothing for a plain body. */
  setWalkStyle(level: number): void {
    if (this.style === null) return;
    this.style = MathUtils.clamp(Math.round(level), 1, 5);
    this.gait = feminine(this.style);
  }

  /** The stride rate for a blend between walking (0) and running (1), and on from the run to a sprint (1). */
  strideRate(running: number, sprinting = 0): number {
    const { lerp } = MathUtils;
    return lerp(lerp(this.gait.walk.rate, this.gait.run.rate, running), this.gait.sprint.rate, sprinting);
  }

  /** Moving speed as a share of normal, for a blend between walking (0) and running (1), and on to a sprint (1). */
  pace(running: number, sprinting = 0): number {
    const { lerp } = MathUtils;
    return lerp(lerp(this.gait.walk.pace, this.gait.run.pace, running), this.gait.sprint.pace, sprinting);
  }

  /** A jump going on (jump.ts), laid over her gait by `pose`; null with none. */
  setJump(frame: JumpFrame | null): void {
    this.jump = frame;
  }

  /**
   * How far a leg's sole would sit above the floor with the hips at rest height, from the leg's
   * angles and the hips' roll. Negative when the leg reaches below the floor.
   */
  private footHeight(thigh: Object3D, shin: Object3D, hipRoll: number): number {
    const upper = -shin.position.y;
    const lower = this.hipsBaseY + thigh.position.y - upper; // knee to sole; the sole rests on the floor
    const hip = thigh.position.x * Math.sin(hipRoll) + thigh.position.y * Math.cos(hipRoll);
    const tilt = Math.cos(thigh.rotation.z + hipRoll);
    // The thighs hang from the pelvis, so its forward tip (the arch) counts against their swing.
    const swing = thigh.rotation.x + this.hips.rotation.x;
    const pitch = swing + shin.rotation.x;
    const reach = (upper * Math.cos(swing) + lower * Math.cos(pitch)) * tilt;
    // There is no ankle, so the foot tips with the shin: the heel dips when it swings forward, the toe when back.
    // The toe's dip is capped (TOE_DIP_MAX): a real foot rolls onto its toes as the heel lifts behind, rather than the
    // toe pulling the whole body down after it as the knee bends.
    // Both ease in as the shin passes upright, so the change from heel to toe doesn't kink the body's bob.
    const heel = HEEL_REACH * easeIn(Math.sin(pitch), TIP_EASE);
    const toe = TOE_DIP_MAX * Math.tanh((TOE_REACH * easeIn(Math.sin(-pitch), TIP_EASE)) / TOE_DIP_MAX);
    const dip = heel + toe;
    return this.hipsBaseY + hip - reach - dip;
  }

  /** Moves the standing pose's breathing and weight shift along. */
  /**
   * Answers a touch: plays `kind` over the pose, and sets `soft` bouncing, `strength` metres a second, as a
   * slap or a squeeze would.
   */
  react(kind: Reaction, soft: SoftPart | null = null, strength = 0.6): void {
    this.reaction = { kind, done: 0 };
    if (!soft) return;
    const push = new Vector3(0, strength, strength * 0.4);
    for (const jiggle of this.jiggles) {
      if (!jiggle.bone.name.startsWith(`${this.name}_${soft}`)) continue;
      const part = /_Bust(Outer|Tip|Top|Side)_[LR]$/.exec(jiggle.bone.name)?.[1] as BustSoftPart | undefined;
      jiggle.kick(part ? push.clone().multiplyScalar(SOFT_BUST[part].kick) : push);
    }
  }

  /**
   * Curls both hands from open (0) to a fist (1), the way the fight picture does (battlepose.ts `applyPose`): every
   * finger joint and the thumb's (hand.ts curledShape: the little finger closes first, the index last), the wrists
   * straight.
   */
  private curlHands(curl: number): void {
    for (const hand of this.hands) {
      hand.hand?.quaternion.identity();
      curlHand(hand, curl);
    }
  }

  /** Lays the reaction to a touch over the pose just set. */
  private poseReaction(): void {
    if (!this.reaction) return;
    const { kind, done } = this.reaction;
    const k = Math.sin(Math.PI * done);
    if (kind === "jolt") {
      // Up on her toes with a squeak, back arched.
      this.hips.position.y += k * 0.035;
      this.torso.rotation.x -= k * 0.16;
      this.head.rotation.x -= k * 0.12;
    } else if (kind === "melt") {
      // Leans in, head tipped, slow.
      this.torso.rotation.x += k * 0.1;
      this.head.rotation.z += k * 0.22;
      this.head.rotation.x += k * 0.08;
    } else {
      // Twists away from the hand.
      this.torso.rotation.y += k * 0.45;
      this.head.rotation.y += k * 0.3;
      this.hips.position.y += k * 0.015;
    }
  }

  /** The show pose on her now, and how far it's on (0 to 1, eased as her limbs are); null with none. */
  /**
   * Lifts her skirt at once, at the front and back (0 to 1 each), for a picture taken now (the comic panel copies
   * her): her next frame lets it back as her pose has it.
   */
  liftSkirtNow(front: number, back: number): void {
    if (!this.skirt) return;
    this.skirt.setLift(front, back);
    this.skirt.solve(0);
  }

  get showing(): { pose: ShowPose; amount: number } | null {
    return this.show ? { pose: this.show, amount: MathUtils.smoothstep(this.showAmount, 0, 1) } : null;
  }

  /** The touch she's reacting to right now, if any. */
  get reacting(): Reaction | null {
    return this.reaction?.kind ?? null;
  }

  /** Starts acting something out, or with null stops (a faint holds until then). */
  act(kind: Act | null): void {
    this.acting = kind ? { kind, done: 0 } : null;
  }

  /** What she's acting out now, and how far through it (0 to 1); null with nothing. */
  get acted(): { kind: Act; done: number } | null {
    return this.acting ? { ...this.acting } : null;
  }

  /** Lays what she's acting out over everything else on her. */
  private poseAct(): void {
    if (!this.acting) return;
    const { lerp, smoothstep } = MathUtils;
    const { kind, done } = this.acting;
    if (kind === "dress") {
      // In and out over the whole of it; her hands travel up from her knees to her chest as the piece comes on.
      const k = Math.sin(Math.PI * done);
      const pull = smoothstep(done, 0.15, 0.85);
      this.hips.position.y -= 0.06 * k;
      // Negative X bends her forwards and drops her head, on this rig.
      this.torso.rotation.x -= (0.32 * (1 - pull) + 0.04) * k;
      this.head.rotation.x -= 0.22 * k;
      // Mirrored for the left arm: positive Z swings the left arm in and the right arm out.
      const arm = (upper: Object3D, fore: Object3D, mirror: number) => {
        upper.rotation.x = lerp(upper.rotation.x, 0.3 + 0.3 * pull, k);
        upper.rotation.z = lerp(upper.rotation.z, -0.2 * mirror, k);
        upper.rotation.y = lerp(upper.rotation.y, 0.3 * mirror, k);
        fore.rotation.x = lerp(fore.rotation.x, 0.6 + 1.5 * pull, k);
      };
      arm(this.upperArmR, this.foreArmR, 1);
      arm(this.upperArmL, this.foreArmL, -1);
      return;
    }
    // A faint: she wobbles, then her knees go and she folds down onto them, head dropped, arms hanging.
    const fall = smoothstep(done, 0.3, 0.9);
    const wobble = Math.sin(done * Math.PI * 4) * Math.min(1, done * 4) * (1 - fall);
    this.torso.rotation.z += 0.14 * wobble;
    this.head.rotation.z += 0.2 * wobble + 0.35 * fall;
    this.head.rotation.x -= 0.75 * fall;
    this.torso.rotation.x -= 0.6 * fall;
    this.thighL.rotation.x = lerp(this.thighL.rotation.x, 0.15, fall);
    this.thighR.rotation.x = lerp(this.thighR.rotation.x, 0.05, fall);
    this.shinL.rotation.x = lerp(this.shinL.rotation.x, -1.55, fall);
    this.shinR.rotation.x = lerp(this.shinR.rotation.x, -1.6, fall);
    // Kneeling: her hips come down by about a shin's length.
    this.hips.position.y -= this.legLength * 0.47 * fall;
    for (const upper of [this.upperArmL, this.upperArmR]) upper.rotation.x = lerp(upper.rotation.x, 0.15, fall);
    for (const fore of [this.foreArmL, this.foreArmR]) fore.rotation.x = lerp(fore.rotation.x, 0.25, fall);
  }

  /** Holds a show pose (at once, so a picture taken now shows it), or with null lets it ease off. */
  display(pose: ShowPose | null): void {
    if (pose) {
      this.show = pose;
      this.showAmount = 1;
    }
    this.showHeld = pose !== null;
  }

  /**
   * Lays a show pose over the pose just set, and lifts the skirt for one that needs it. Arm angles are set outright
   * (blended from wherever the standing pose had them); the body's lean and turn are added on top.
   */
  private poseShow(): void {
    const pose = this.show;
    const a = pose ? MathUtils.smoothstep(this.showAmount, 0, 1) : 0;
    this.skirt?.setLift(pose === "frontLift" ? a : 0, pose === "backLift" ? a : 0);
    this.root.rotation.y = this.rootTurn + (pose === "backLift" ? BACK_TURN * a : 0);
    if (!pose || a <= 0) return;
    const set = (bone: Object3D, x: number, z: number, y = 0) => {
      bone.rotation.x = MathUtils.lerp(bone.rotation.x, x, a);
      bone.rotation.y = MathUtils.lerp(bone.rotation.y, y, a);
      bone.rotation.z = MathUtils.lerp(bone.rotation.z, z, a);
    };
    const bend = (bone: Object3D, x: number) => (bone.rotation.x = MathUtils.lerp(bone.rotation.x, x, a));
    // Positive Z swings the left arm in and the right arm out.
    if (pose.startsWith("chest")) {
      const up = pose.startsWith("chestUp");
      const only = pose.endsWith("L") ? "L" : pose.endsWith("R") ? "R" : null;
      // Each arm (mirrored for the left: its y and z turn the other way): showing its breast, or with just the other
      // one bared, its hand resting on her hip.
      const arm = (upper: Object3D, fore: Object3D, mirror: number, showing: boolean) => {
        if (!showing) {
          set(upper, HAND_ON_HIP.upper.x, HAND_ON_HIP.upper.z * mirror, HAND_ON_HIP.upper.y * mirror);
          set(fore, HAND_ON_HIP.elbow, 0);
        } else if (up) {
          // High on her chest, holding her top lifted up over her breast.
          set(upper, 0.5, -0.5 * mirror, 0.7 * mirror);
          bend(fore, 2.3);
        } else {
          // Her top dragged down under her breast, and her hand presenting it: elbow open out to her side and back,
          // palm turned up (the forearm's twist) right under her breast, holding it up.
          set(upper, -0.48, 0.27 * mirror, 0.57 * mirror);
          set(fore, 1.99, 0, -1.13 * mirror);
        }
      };
      arm(this.upperArmR, this.foreArmR, 1, only !== "L");
      arm(this.upperArmL, this.foreArmL, -1, only !== "R");
      // Chest out; down, chin up, up, looking down at them. Just the one, turned a little to show it.
      this.torso.rotation.x -= (up ? 0.1 : 0.12) * a;
      this.head.rotation.x += (up ? 0.1 : -0.06) * a;
      if (only) this.torso.rotation.y += (only === "R" ? 1 : -1) * ONE_BREAST_TURN * a;
    } else if (pose === "frontLift") {
      // Both hands low at her waist, either side, holding the front of her skirt gathered up against her middle,
      // clear of her groin; she looks down.
      set(this.upperArmR, 0.45, -0.22, 0.3);
      bend(this.foreArmR, 0.75);
      set(this.upperArmL, 0.45, 0.22, -0.3);
      bend(this.foreArmL, 0.75);
      this.torso.rotation.x += 0.06 * a;
      this.head.rotation.x += 0.14 * a;
    } else {
      // Turned round, bent a little forwards, both hands behind at her waist holding her skirt gathered up there, clear
      // of her behind, looking back over her shoulder.
      set(this.upperArmR, -0.6, -0.15);
      bend(this.foreArmR, 1.5);
      set(this.upperArmL, -0.6, 0.15);
      bend(this.foreArmL, 1.5);
      this.torso.rotation.x += 0.3 * a;
      this.torso.rotation.y += 0.3 * a;
      this.head.rotation.y += 0.85 * a;
      this.head.rotation.x -= 0.15 * a;
    }
  }

  /**
   * Lays a jump (jump.ts) over the gait just posed. Her legs and arms are blended to the jump's own pose by its weight
   * (eased in through the dip, out through the landing, so it hands back to the gait without a hitch); the knees'
   * give (squash) goes on top of whatever the legs are doing, and her hips are set so a foot stays on the floor
   * until she leaves it, then ride the arc. Leg angles are worked out against the floor (the pelvis's own tip taken
   * off), so a leaning run doesn't skew them. Positive X swings a limb forwards; a shin's negative X bends the knee.
   */
  private poseJump(jump: JumpFrame, carrying: number): void {
    const { lerp, smoothstep, clamp } = MathUtils;
    const { phase, squash, weight: w, air: a, leap, lead, rise } = jump;
    // Through the air: the knees come up most at the top (tuck), the legs reach for the floor at the end (late), and
    // the push-off leg folds up behind soon after leaving it (early).
    const tuck = Math.sin(Math.PI * a);
    const late = smoothstep(a, 0.55, 1);
    const early = smoothstep(a, 0, 0.35);
    const hipsBefore = this.hips.rotation.x;
    const torsoBefore = this.torso.rotation.x;

    // The body: a standing jump stretches up straight off the floor, stays upright over the top and folds a little
    // forwards to land; a leap leans into it. The dip and the landing squash bend her forwards at the hips.
    const bodyLean = lerp(-0.04 + 0.04 * tuck - 0.1 * late, -0.07, leap);
    const squashLean = phase === "crouch" ? 0.3 : 0.22;
    this.hips.rotation.x -= 0.12 * squash;
    this.torso.rotation.x += bodyLean * w - squashLean * squash + 0.12 * squash;
    const pelvis = this.hips.rotation.x;

    // The legs, as angles from straight down. Standing jump: both legs together, straight as she pushes off, knees
    // tucking up at the top (one a touch higher, so it isn't stiffly mirrored), reaching down a little bent to land.
    // Leap: the leading leg's knee driven up in front, the push-off leg trailing behind with its heel kicked up,
    // both tucking at the top, the leading foot coming down under her to land.
    const legs = (leading: boolean, side: number): [number, number] => {
      const standThigh = lerp(0.06, 0.24, a) + (0.5 + 0.05 * side) * tuck;
      const standShin = -(lerp(0.1, 0.38, a) + 0.9 * tuck);
      const leapThigh = leading ? lerp(0.72, 0.4, late) + 0.18 * tuck : lerp(-0.45, -0.18, a) + 0.22 * tuck;
      const leapShin = leading
        ? -(lerp(0.6, 0.28, late) + 0.4 * tuck)
        : -(lerp(0.15, 1.05, early) + 0.35 * tuck - 0.35 * late);
      return [lerp(standThigh, leapThigh, leap), lerp(standShin, leapShin, leap)];
    };
    const [thighL, shinL] = legs(lead === 1, 1);
    const [thighR, shinR] = legs(lead === -1, -1);
    // The knees' give: the thighs come forwards and the shins fold back about as far again, so the feet stay under her.
    // Landing a leap it's the leading leg, the one she comes down on, that takes it; the trailing one, still swinging
    // through behind, gives less (or its toe would drive into the floor).
    // (The gait's own thigh angles keep their line to the floor as the dip tips the pelvis.)
    const tipped = pelvis - hipsBefore;
    const trailGive = phase === "land" ? 1 - 0.5 * leap : 1;
    const giveL = squash * (lead === 1 ? 1 : trailGive);
    const giveR = squash * (lead === -1 ? 1 : trailGive);
    this.thighL.rotation.x = lerp(this.thighL.rotation.x - tipped, thighL - pelvis, w) + 0.6 * giveL;
    this.thighR.rotation.x = lerp(this.thighR.rotation.x - tipped, thighR - pelvis, w) + 0.6 * giveR;
    this.shinL.rotation.x = lerp(this.shinL.rotation.x, shinL, w) - 1.2 * giveL;
    this.shinR.rotation.x = lerp(this.shinR.rotation.x, shinR, w) - 1.2 * giveR;

    // The arms (not while carrying, when they hold the tray). Standing: swung back in the dip, flung up and forwards
    // as she pushes off, lowering through the air, held a little out in front and to the sides to land. Leap: they
    // pump as in a run, the arm opposite the leading leg forwards, opening out a little at the top for balance.
    const free = 1 - carrying;
    if (free > 0) {
      const arm = (upper: Object3D, fore: Object3D, forwards: boolean, outSign: number) => {
        // (The swing up carries on into the first of the air, rather than all being done in the quick push.)
        const standX = 0.35 + 0.35 * smoothstep(a, 0, 0.25) - 0.3 * smoothstep(a, 0.3, 1);
        const standOut = 0.12 + 0.2 * a;
        const standElbow = 1.0 + 0.1 * a;
        const leapX = forwards ? lerp(0.85, 0.45, late) : lerp(-0.7, -0.35, late);
        const leapOut = 0.08 + 0.22 * tuck;
        const leapElbow = forwards ? 1.35 : 1.05;
        const x = lerp(standX, leapX, leap);
        const out = lerp(standOut, leapOut, leap);
        const elbow = lerp(standElbow, leapElbow, leap);
        // The dip throws the arms back (less for a leap's quick gather); the landing brings them forwards and out.
        const swingBack = phase === "crouch" ? -1.9 * (1 - 0.6 * leap) : 0.4;
        const spread = phase === "crouch" ? 0 : 0.18;
        const k = w * free;
        upper.rotation.x = lerp(upper.rotation.x, x, k) + swingBack * squash * free;
        upper.rotation.z = lerp(upper.rotation.z, out * outSign, k) + spread * squash * outSign * free;
        fore.rotation.x = lerp(fore.rotation.x, elbow, k) + 0.15 * squash * free;
      };
      // Positive Z swings the left arm in and the right arm out.
      arm(this.upperArmL, this.foreArmL, lead === -1, -1);
      arm(this.upperArmR, this.foreArmR, lead === 1, 1);
    }

    // The head keeps the gaze level over whatever the body did.
    this.head.rotation.x -= (this.hips.rotation.x - hipsBefore + this.torso.rotation.x - torsoBefore) * HEAD_STEADY;

    // Her hips: on the floor, as low as the lower foot lets them (so it neither floats nor sinks as the knees bend);
    // in the air, on the arc, rising off the floor's hold as she leaves it and settling back onto it to land.
    const hipRoll = this.hips.rotation.z;
    const grounded = this.hipsBaseY -
      softMin(this.footHeight(this.thighL, this.shinL, hipRoll), this.footHeight(this.thighR, this.shinR, hipRoll), FOOT_HANDOVER);
    const y = phase === "air"
      ? lerp(grounded, this.hipsBaseY, tuck) + rise
      : lerp(this.hips.position.y, grounded, phase === "land" ? clamp(Math.max(w, squash * 3), 0, 1) : w);
    // Wherever a new phase would start them off from where they just were, the difference is eased away.
    if (phase !== this.lastJumpPhase && this.lastHipsY !== null) this.jumpCarry = this.lastHipsY - y;
    this.jumpCarry *= Math.exp(-this.frameTime / JUMP_HANDOVER);
    this.lastJumpPhase = phase;
    this.hips.position.y = y + this.jumpCarry;
  }

  /**
   * Holds a scene's pose on this body in the room (stagepose.ts), or with null lets it go: from the next `pose` it's
   * laid over the walk pose by its weight, and the root goes back to its rest once it's off. The caller eases the
   * weight in and out (livescene.ts), and stands the body's group at the scene's anchor.
   */
  setStaged(staged: Staged | null): void {
    this.staged = staged;
  }

  /** The staged pose held on this body now, or null. */
  get stagedPose(): Staged | null {
    return this.staged;
  }

  /**
   * Lays the staged pose over everything else posed this frame (the walk, a show pose, a reaction, an act, a jump):
   * every bone it moves set outright, then, under full weight, eased back towards where the walk pose had it (a slerp
   * of each bone's turn), and the root moved to its place in the scene the same share of the way.
   */
  private poseStaged(): void {
    const staged = this.staged;
    const w = staged ? MathUtils.clamp(staged.weight, 0, 1) : 0;
    const rest = this.rootRest;
    if (!staged || w <= 0) {
      if (this.stagedOn) {
        this.root.position.copy(rest.position);
        this.root.rotation.copy(rest.rotation);
        this.root.scale.copy(rest.scale);
        this.stagedOn = false;
      }
      return;
    }
    this.stagedOn = true;
    // Every bone the staged pose sets, her hands' wrists and finger joints among them (hand.ts).
    const bones = [
      ...Object.values(this.stageBones).filter((bone): bone is Object3D => bone instanceof Object3D),
      ...this.hands.flatMap(handJoints),
    ];
    for (const bone of bones) {
      const from = this.stageFrom.get(bone);
      if (from) from.copy(bone.quaternion);
      else this.stageFrom.set(bone, bone.quaternion.clone());
    }
    const hipsFrom = this.hips.position.clone();
    // The root as the walk pose left it: at its rest, turned by a show pose (poseShow sets its turn each frame).
    const from = staged.from;
    const unit = staged.stageScale ?? 1;
    const rootFrom = from
      ? { position: new Vector3(from.x, from.y, from.z).multiplyScalar(unit), quaternion: new Quaternion().setFromEuler(new Euler(from.pitch, from.yaw, from.roll, "YXZ")) }
      : { position: rest.position.clone(), quaternion: new Quaternion().setFromEuler(new Euler(rest.rotation.x, this.root.rotation.y, rest.rotation.z, rest.rotation.order)) };
    this.hips.position.x = this.hipsBaseX;
    applyStaged(
      { root: this.root, bones: this.stageBones, female: this.name === "Female", hipsBaseY: this.hipsBaseY, hipsBaseZ: this.hipsBaseZ, legLength: this.legLength },
      staged,
    );
    if (staged.sway) this.hips.rotation.y += staged.sway;
    this.root.scale.copy(rest.scale).multiplyScalar(MathUtils.lerp(1, staged.scale ?? 1, w));
    if (staged.lift) this.skirt?.setLift(staged.lift.front * w, staged.lift.back * w);
    if (w >= 1) return;
    for (const bone of bones) bone.quaternion.slerpQuaternions(this.stageFrom.get(bone)!, bone.quaternion.clone(), w);
    this.hips.position.lerpVectors(hipsFrom, this.hips.position.clone(), w);
    this.root.position.lerpVectors(rootFrom.position, this.root.position.clone(), w);
    this.root.quaternion.slerpQuaternions(rootFrom.quaternion, this.root.quaternion.clone(), w);
  }

  advance(dt: number): void {
    this.clock += dt;
    this.frameTime = dt;
    if (this.show && !this.showHeld) {
      this.showAmount -= dt * SHOW_EASE;
      if (this.showAmount <= 0) {
        this.showAmount = 0;
        this.show = null;
      }
    }
    if (this.reaction) {
      this.reaction.done += dt / REACTION_TIME[this.reaction.kind];
      if (this.reaction.done >= 1) this.reaction = null;
    }
    if (this.acting) {
      this.acting.done = Math.min(1, this.acting.done + dt / ACT_TIME[this.acting.kind]);
      // Dressed, she's done; a faint stays down until it's cleared.
      if (this.acting.done >= 1 && this.acting.kind === "dress") this.acting = null;
    }
    for (const jiggle of this.jiggles) jiggle.update(dt);
    this.skirt?.advance(dt);
    this.skirtTime += dt;
  }

  /**
   * The limbs swing on X; the hips, torso and head also roll on Z and turn on Y, the thighs turn on Z
   * to step in, and the arms turn on Z only to hang straight while the body sways.
   * `carrying`, `sit` and `running` run from 0 to 1 and blend over the walk cycle; `sprinting` (0 to 1) blends on from
   * the run to the sprint.
   */
  pose(stride: number, swing: number, carrying = 0, sit = 0, running = 0, sprinting = 0): void {
    const { lerp } = MathUtils;
    // Every pose below (and her phone's arm, selfie.ts) turns her upper arms from her torso, the collarbones at rest;
    // they rise with the arms once it's all laid on (raiseShoulders, at the end).
    restShoulders(this.shoulders);
    const { walk, run, sprint } = this.gait;
    const g = (key: keyof Stride) => lerp(lerp(walk[key], run[key], running), sprint[key], sprinting);
    // At stride 0 both feet pass under the body; the left leg is forwards for the first half of the cycle.
    const phase = Math.sin(stride);
    const lift = Math.cos(stride);
    const moving = swing * (1 - sit);
    // The standing pose fades in as the walk fades out, and is all zeros for a gait without one.
    const s = this.gait.stance ?? NO_STANCE;
    const still = (1 - swing) * (1 - sit);
    // Only this much of the standing pose goes over her model's own stance (OWN_STANCE); breathing stays whole.
    const settle = this.gait.settle ?? 1;
    const settled = still * settle;
    const shifting = settled * (1 + s.sway * Math.sin((this.clock * 2 * Math.PI) / SWAY_PERIOD));
    const breath = Math.sin((this.clock * 2 * Math.PI) / BREATH_PERIOD) * s.breath * still;
    // Negative X tips the pelvis's top forwards; the torso leans back past it and the thighs swing
    // forwards by the same amount, so the legs still hang straight. Walking holds the style's whole arch; standing
    // still, her own posture keeps only the settled share of it, and the Back arch slider's on top.
    const styleArch = s.arch * MathUtils.lerp(1, settle, 1 - swing);
    const arch = (this.gait.stance ? Math.max(0, styleArch + this.posture.arch) : 0) * (1 - sit);
    // The ribcage leans back over the waist, or rounds forwards; the arms still hang straight down from it.
    const chestLean = this.posture.chest * (1 - sit);
    this.torso.userData.chestLean = chestLean;

    // The left leg stands while lift is negative, so its hip rises and the hips slide over to it.
    // The hips move a little ahead of the legs, so they lead each step.
    const lead = g("hipLead");
    const hipRoll = Math.cos(stride + lead) * g("hipRoll") * moving + s.hipRoll * shifting;
    this.hips.rotation.z = hipRoll;
    // A run leans the whole body from the feet, not just the chest. ANKLE_LEAN of it tips her whole body, legs and
    // all, forwards over her feet (the pelvis tips and the thighs go with it, so the feet trail the hips and the head
    // goes out ahead of them); of the rest, half tips the pelvis (the thighs take that back, so the legs keep their
    // swing) and half the chest. It leans most as the body comes down onto the standing leg (the feet passing) and
    // straightens a little in the air.
    const flight = g("flight") * moving;
    const lean = g("lean") * moving * (1 + 0.3 * flight * (Math.hypot(lift, RAMP_EASE / 2) - 0.5));
    const ankleLean = lean * ANKLE_LEAN * flight;
    const pelvisLean = (lean - ankleLean) * 0.5 * flight;
    this.hips.rotation.x = -arch - pelvisLean - ankleLean;
    // Tipping the pelvis carries the waist forwards; the hips move back by as much, so her upper body stays over
    // her feet where it stood, and only her rear and the small of her back change.
    this.hips.position.z = this.hipsBaseZ + Math.sin(arch) * this.torso.position.y;
    this.hips.rotation.y = -Math.sin(stride + lead) * g("hipTwist") * moving + s.hipTwist * settled;
    this.hips.position.x = Math.cos(stride + lead) * g("hipShift") * moving + s.hipShift * shifting;

    this.torso.rotation.z = -hipRoll - lift * g("shoulderRoll") * moving - s.shoulderRoll * shifting;
    this.torso.rotation.y =
      -this.hips.rotation.y + phase * g("shoulderTwist") * moving + s.shoulderTwist * settled;
    this.torso.rotation.x = -(lean - pelvisLean - ankleLean) + breath + arch * ARCH_CHEST + chestLean;
    this.head.rotation.z = -(this.hips.rotation.z + this.torso.rotation.z) * HEAD_STEADY + s.headTilt * settled;
    this.head.rotation.y = -(this.hips.rotation.y + this.torso.rotation.y) * HEAD_STEADY;
    this.head.rotation.x = -(this.hips.rotation.x + this.torso.rotation.x) * HEAD_STEADY;
    if (this.drunk > 0) {
      this.head.rotation.z += Math.sin(this.clock * 1.1) * DRUNK_LOLL * this.drunk;
      this.head.rotation.x += DRUNK_DROOP * this.drunk;
      this.torso.rotation.z += Math.sin(this.clock * 0.7 + 1) * DRUNK_SLUMP * this.drunk;
    }

    const thighSwing = g("thighSwing") * swing;
    const thighBias = g("thighBias") * swing + pelvisLean;
    this.thighL.rotation.x = lerp(phase * thighSwing + thighBias + s.freeThigh * settled, SIT_THIGH, sit) + arch;
    this.thighR.rotation.x = lerp(-phase * thighSwing + thighBias, SIT_THIGH, sit) + arch;
    this.thighL.rotation.y = s.freeTurn * settled;
    // The legs stay upright under the rolling hips, lean back against the hip slide so the feet stay
    // where they are, then step in towards the centre line, most of all as each foot reaches forwards,
    // so the knees pass close without striking.
    const crossover = g("crossover") * moving;
    const underHips = -hipRoll - this.hips.position.x / this.legLength;
    this.thighL.rotation.z = crossover * (0.55 + 0.45 * phase) + underHips + s.freeIn * settled;
    this.thighR.rotation.z = -crossover * (0.55 - 0.45 * phase) + underHips - s.standIn * settled;
    // A knee bends while its leg travels forwards; the heel kicks up just after the foot leaves the floor behind;
    // the knee stays bent as the leg comes out in front, and gives under the weight at mid-stance.
    const knee = (forwards: number, ahead: number) => {
      const kick = (ramp(-ahead) * ((1 + forwards) / 2) ** 2) / KICK_PEAK;
      return -(
        ramp(forwards) * g("kneeBend") +
        kick * g("heelKick") +
        ramp(ahead) * g("frontKnee") +
        ramp(-forwards) * g("stanceKnee")
      ) * swing;
    };
    this.shinL.rotation.x = lerp(knee(lift, phase) - s.freeKnee * settled, -this.sitKnee, sit);
    this.shinR.rotation.x = lerp(knee(-lift, -phase), -this.sitKnee, sit);

    // Floating: the hips simply bob. Planted: they sit as low as the longer leg reaches, so that foot stays
    // on the floor and the body sinks as the legs spread.
    const floating = this.hipsBaseY + Math.abs(lift) * g("bounce") * moving;
    // The weight passes from foot to foot smoothly rather than at one instant (softMin), so the body doesn't jolt.
    const lowestFoot = softMin(this.footHeight(this.thighL, this.shinL, hipRoll), this.footHeight(this.thighR, this.shinR, hipRoll), FOOT_HANDOVER);
    const planted = this.hipsBaseY - lowestFoot;
    // Standing still always plants the feet, whatever the pose.
    const walking = lerp(floating, planted, Math.max(g("plant") * moving, still));
    // A run: down on the standing foot as the feet pass, up in the air as the legs spread. Only the standing leg (the
    // left while lift is negative) sets how low she sinks, not whichever foot is lowest, which flipped between the
    // landing leg and the kicking one and made each step bob twice; and its hold fades out smoothly towards the air.
    const standing = lift < 0
      ? this.footHeight(this.thighL, this.shinL, hipRoll)
      : this.footHeight(this.thighR, this.shinR, hipRoll);
    const onFoot = (1 - phase * phase) ** 2;
    const airborne = lerp(this.hipsBaseY + g("bounce"), this.hipsBaseY - standing, onFoot);
    this.hips.position.y = lerp(walking, airborne, flight);

    const raised = (angle: number) => lerp(lerp(angle, CARRY_UPPER_ARM, carrying), SIT_UPPER_ARM, sit);
    const armSwing = g("armSwing") * swing;
    const armBias = g("armBias") * swing;
    const hang = ARM_HANG[this.name];
    // Standing only: it fades out as she sets off, so her walk and run keep the swing they were tuned with.
    const hanging = hang ? still * (1 - carrying) : 0;
    const hangForward = hang ? hang.forward * hanging : 0;
    const hangOut = hang ? hang.out * hanging : 0;
    this.upperArmL.rotation.x = raised(-phase * armSwing + armBias + s.freeArm * settled - chestLean + hangForward);
    this.upperArmR.rotation.x = raised(phase * armSwing + armBias + s.standArm * settled - chestLean + hangForward);
    // Loose arms hang straight down while the body above the hips tilts.
    const dangle = -(this.hips.rotation.z + this.torso.rotation.z) * g("armDangle") * moving;
    // Positive Z swings the left arm in and the right arm out. Running, each hand swings in across the body as it
    // comes up in front, with the chest turning the same way.
    // Sprinting, the other way: each arm swings out round her bust as it comes forward, by more for a bigger bust
    // (her build's arm spread, armSpread, which is mostly her bust), since pumped straight it went through it.
    const around = SPRINT_ARM_AROUND * Math.min(1, this.armSpread / SPRINT_AROUND_FULL) * sprinting * swing;
    const across = RUN_ARM_ACROSS * flight * (1 - sprinting) - around;
    // Her arms hang behind her bust, standing still, so only her build's share of the spread holds there (Posture's
    // standSpread); swinging forwards walking, they clear the whole of it.
    const spread = lerp(this.armSpread, this.posture.standSpread ?? this.armSpread, hanging);
    // The elbows held out from the sides (armOut), and the upper arms rolled in (armRoll) so the hands come in.
    const armOut = g("armOut") * swing * (1 - carrying) * (1 - sit);
    const armRoll = g("armRoll") * swing * (1 - carrying) * (1 - sit);
    this.upperArmL.rotation.z = dangle - spread - hangOut + ramp(-phase) * across - armOut;
    this.upperArmR.rotation.z = dangle + spread + hangOut - ramp(phase) * across + armOut;
    this.upperArmL.rotation.y = ARM_ROLL_SIGN * armRoll;
    const hangElbow = hang ? hang.elbow * hanging : 0;
    const elbow = (ahead: number, resting: number) => {
      const swinging =
        ELBOW_REST + hangElbow + (g("elbow") + ramp(ahead) * g("elbowFlick")) * swing + resting * settled;
      return lerp(lerp(swinging, CARRY_ELBOW, carrying), SIT_ELBOW, sit);
    };
    this.foreArmL.rotation.x = elbow(-phase, s.elbow);
    this.foreArmR.rotation.x = elbow(phase, s.elbow + RESTING_ELBOW_STAND);
    // The standing pose can rest the right hand on the hip; carrying or sitting takes the hand away.
    const hand = s.handOnHip * still * (1 - carrying);
    if (hand > 0) {
      this.upperArmR.rotation.x = lerp(this.upperArmR.rotation.x, HAND_ON_HIP.upper.x, hand);
      this.upperArmR.rotation.z = lerp(this.upperArmR.rotation.z, HAND_ON_HIP.upper.z, hand);
      this.foreArmR.rotation.x = lerp(this.foreArmR.rotation.x, HAND_ON_HIP.elbow, hand);
    }
    this.upperArmR.rotation.y = HAND_ON_HIP.upper.y * hand - ARM_ROLL_SIGN * armRoll;
    // Her fingers curl a little, as a hand at rest does, instead of standing out straight and fanned.
    // Sprinting, they close to a loose fist, as a sprinter's do, rather than fanning open at the end of each pump.
    this.curlHands(MathUtils.lerp(MathUtils.lerp(LOOSE_HAND, SPRINT_FIST, sprinting * swing), CARRY_GRIP, carrying));

    if (this.jump && sit === 0) this.poseJump(this.jump, carrying);
    else this.lastJumpPhase = null;
    this.lastHipsY = this.hips.position.y;
    this.poseShow();
    this.poseReaction();
    this.poseAct();
    // Her phone held up, and a photo pose with it (selfie.ts, set by phonecam.ts), before a staged scene's pose.
    this.overlay?.();
    this.poseStaged();
    // Her shoulders rise with her arms past shoulder height, the arms still pointing as posed (shoulder.ts): her
    // armpits open instead of pinching (2026-12-05).
    raiseShoulders(this.shoulders);
    this.swayHair(stride, moving);
    this.skirt?.solve(this.skirtTime);
    this.skirtTime = 0;
  }
}

/** A brother or sister: one body on the floor that keeps its place when you swap away. */
/**
 * Which way the camera looks when she walks (viewmode.ts): its yaw, whether she always faces that way (first person),
 * and whether she turns at the gentler pace (third person, where she turns right in front of the camera).
 */
export interface MoveView {
  yaw: number;
  faceView: boolean;
  gentleTurn: boolean;
}
const TOP_DOWN_VIEW: MoveView = { yaw: 0, faceView: false, gentleTurn: false };

export class Sibling {
  readonly root = new Group();
  private readonly body: Body;
  private heading = 0;
  /** How fast she's turning, radians a second (the turn's spring, in move). */
  private turnSpeed = 0;
  private stride = 0;
  private swing = 0;
  private carry = 0;
  private running = 0;
  /** How far into a sprint she is, 0 to 1, eased (SPRINT_EASE); `sprintTaps` says whether she's meant to be. */
  private sprinting = 0;
  private readonly sprintTaps = new SprintTaps();
  /** Her jump (jump.ts), and what it did this frame (for its sounds). */
  private readonly jumper = new Jump();
  private jumpNews: JumpEvent | null = null;
  private held: Object3D | null = null;
  /** How drunk the sibling is, from 0 to 1, as last given to `move`. */
  private drunk = 0;
  /** Seconds of drunken swaying, which drives the sway, veer and shuffle. */
  private drunkClock = 0;
  /** Actual speed over the floor, which lags behind the controls while drunk. */
  private readonly velocity = { x: 0, z: 0 };
  /** Seconds left of a stumble, and the way it throws you. */
  private stumbleLeft = 0;
  private readonly stumbleDir = { x: 0, z: 0 };

  /** The walk style level, 1 to 5, or null if this sibling has only the plain walk. */
  get walkStyle(): number | null {
    return this.body.walkStyle;
  }

  /** Steps the walk style on to the next level, wrapping from 5 back to 1. Returns the new level. */
  cycleWalkStyle(): number | null {
    const style = this.body.walkStyle;
    if (style === null) return null;
    this.body.setWalkStyle((style % 5) + 1);
    return this.body.walkStyle;
  }

  /** Holds a show pose, or lets it ease off: see `Body.display`. */
  display(pose: ShowPose | null): void {
    this.body.display(pose);
  }

  /** The show pose on her now, and how far it's on: see `Body.showing`. */
  /** Lifts her skirt at once, for a picture taken now: see `Body.liftSkirtNow`. */
  liftSkirtNow(front: number, back: number): void {
    this.body.liftSkirtNow(front, back);
  }

  get showing(): { pose: ShowPose; amount: number } | null {
    return this.body.showing;
  }

  /** The touch she's reacting to right now: see `Body.reacting`. */
  get reacting(): Reaction | null {
    return this.body.reacting;
  }

  /** Acts something out on her, or with null stops: see `Body.act`. */
  act(kind: Act | null): void {
    this.body.act(kind);
  }

  /** What she's acting out now: see `Body.acted`. */
  get acted(): { kind: Act; done: number } | null {
    return this.body.acted;
  }

  /** Answers a touch on the floor: see `Body.react`. */
  react(kind: Reaction, soft: SoftPart | null = null, strength?: number): void {
    this.body.react(kind, soft, strength);
  }

  /** Holds a scene's pose on her in the room, or with null lets it go: see `Body.setStaged` (livescene.ts). */
  setStaged(staged: Staged | null): void {
    this.body.setStaged(staged);
  }

  /** Lays something over her pose every frame (her phone, phonecam.ts), or with null stops: see `Body.overlay`. */
  setOverlay(overlay: (() => void) | null): void {
    this.body.overlay = overlay;
  }

  /** Call after a new look reshapes this sibling's body. */
  refreshBody(legSize?: LegSize, armSpread?: number, posture?: Posture, heft?: SoftHeft): void {
    this.body.refreshRest(legSize, armSpread, posture, heft);
  }

  constructor(model: Object3D, name: string, spawn: Vector3) {
    this.body = new Body(model, name);
    this.root.add(this.body.root);
    this.root.position.copy(spawn);
    // Turn first, then lean, so a drunk sway tips the body over its own feet whichever way it faces.
    this.root.rotation.order = "YXZ";
  }

  get position(): Vector3 {
    return this.root.position;
  }

  /** How far through the walk cycle the legs have come, in radians. It only ever goes up. */
  get strideAngle(): number {
    return this.stride;
  }

  /** How much she's moving, 0 (still) to 1 (walking or running), eased: the camera's step sway follows it. */
  get moveAmount(): number {
    return this.swing;
  }

  /** How much she's running, 0 (walking or still) to 1, eased as her stride changes: the run camera follows it. */
  get runAmount(): number {
    return this.running;
  }

  /** How far into a sprint she is, 0 to 1, eased in and out over about 0.4 s: the sprint camera follows it. */
  get sprintAmount(): number {
    return this.sprinting;
  }

  /**
   * Jumps (Space), unless she's already in one: straight up from standing, a forward leap from a walk or run that
   * keeps her speed (jump.ts). The caller checks she's free to (not in a scene, on the stairs, at a held job).
   * Returns whether she jumped.
   */
  jump(): boolean {
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    return this.jumper.begin({
      leap: speed / RUN_SPEED,
      sprint: this.sprinting,
      // The leg that's forwards now leads (the left in the first half of the stride), so the gait flows into it.
      lead: Math.sin(this.stride) >= 0 ? 1 : -1,
    });
  }

  /** Whether she's in a jump: the dip, the air or the landing. */
  get jumping(): boolean {
    return this.jumper.active;
  }

  /** Whether her feet are off the floor. */
  get airborne(): boolean {
    return this.jumper.airborne;
  }

  /** What her jump did this frame: "takeoff", "land", "done", or null. For its sounds. */
  get jumpEvent(): JumpEvent | null {
    return this.jumpNews;
  }

  /** Puts a model in the sibling's hands, or empties them with null. */
  hold(model: Object3D | null): void {
    if (this.held) this.root.remove(this.held);
    this.held = model;
    if (model) {
      model.position.copy(CARRY_POSITION);
      this.root.add(model);
    }
  }

  private animate(dt: number, moving: boolean, running: boolean, sprinting = false): void {
    this.swing += ((moving ? 1 : 0) - this.swing) * Math.min(1, 12 * dt);
    this.carry += ((this.held ? 1 : 0) - this.carry) * Math.min(1, 14 * dt);
    this.running += ((moving && running ? 1 : 0) - this.running) * Math.min(1, 8 * dt);
    this.sprinting += ((moving && running && sprinting ? 1 : 0) - this.sprinting) * Math.min(1, SPRINT_EASE * dt);
    // The jump goes on whatever else she's doing, so she always comes back down. Landing a leap, the gait picks up
    // with the leading foot coming down under her (strideAfterLanding), so the first step after it isn't a skip.
    this.jumpNews = this.jumper.update(dt);
    if (this.jumpNews === "land") this.stride = strideAfterLanding(this.stride, this.jumper.lead);
    this.body.setJump(this.jumper.frame);
    this.body.advance(dt);
    this.body.drunk = this.drunk;
    this.body.pose(this.stride, this.swing, this.carry, 0, this.running, this.sprinting);

    // A drunk sways from the ankles, and pitches forwards in a stumble.
    this.drunkClock += dt;
    const lurch = this.stumbleLeft > 0 ? Math.sin((Math.PI * this.stumbleLeft) / STUMBLE_TIME) * STUMBLE_LEAN : 0;
    this.root.rotation.z = Math.sin(this.drunkClock * 1.3) * DRUNK_SWAY * this.drunk;
    this.root.rotation.x = -lurch;
  }

  rest(dt: number): void {
    this.animate(dt, false, false);
  }

  /** Which way she faces, in radians about the vertical. */
  get facing(): number {
    return this.heading;
  }

  /** Where her eyes are, in the world, for the first-person camera (viewmode.ts). */
  eyePoint(out: Vector3): Vector3 {
    // Her head's joint as it was built (2026-12-05: it moved 3 cm back, to where her neck bends; jointhelp.ts).
    return builtJoint(this.body.head, out);
  }


  /** How her head is turned in the world (her head bone's), for the first-person camera in a scene (viewmode.ts). */
  headTurn(out: Quaternion): Quaternion {
    this.body.head.updateWorldMatrix(true, false);
    return this.body.head.getWorldQuaternion(out);
  }

  /** Shrinks her head away (or back), so the first-person camera sees out from inside it, not her hair and face. */
  hideHead(hidden: boolean): void {
    this.body.head.scale.setScalar(hidden ? 0.001 : 1);
  }

  /** Turns to a fixed heading at once. */
  face(heading: number): void {
    this.heading = heading;
    this.turnSpeed = 0;
    this.root.rotation.y = heading;
  }

  /** Walks straight to a floor point without turning, for staged scenes such as character select. */
  stepTo(target: Vector3, dt: number): void {
    const dx = target.x - this.root.position.x;
    const dz = target.z - this.root.position.z;
    const distance = Math.hypot(dx, dz);
    const moving = distance > 0.005;
    if (moving) {
      const t = Math.min(1, (STAGE_STEP_SPEED * dt) / distance);
      this.root.position.x += dx * t;
      this.root.position.z += dz * t;
      this.stride += STAGE_STEP_SPEED * this.body.strideRate(0) * dt;
    }
    this.animate(dt, moving, false);
  }

  /**
   * Walks by the controls. `drunk`, from 0 to 1, makes the walk veer, slide, shuffle and sometimes stumble.
   * Returns true on the frame a stumble starts.
   */
  move(dt: number, input: Input, colliders: readonly Rect[], drunk = 0, view: MoveView = TOP_DOWN_VIEW): boolean {
    this.drunk = drunk;
    const t = this.drunkClock;
    // The controls go by the camera (viewmode.ts): up is the way it looks. In first person she also faces the way it
    // looks, and left and right step sideways.
    const keys = moveVector(input.left, input.right, input.up, input.down);
    const cosYaw = Math.cos(view.yaw);
    const sinYaw = Math.sin(view.yaw);
    const direction = { x: keys.x * cosYaw + keys.z * sinYaw, z: -keys.x * sinYaw + keys.z * cosYaw };
    const pushing = direction.x !== 0 || direction.z !== 0;
    // Shift tapped twice while running, and held, sprints (jump.ts SprintTaps), so long as she keeps going forwards:
    // in third person wherever she's sent (she turns to face it), in first person with W held.
    const forwards = pushing && (!view.faceView || (input.up && !input.down));
    const sprintOn = this.sprintTaps.update(dt, input.run, forwards, drunk <= SPRINT_DRUNK_MAX);
    // A landing soaks up some of her speed for a moment (the deeper the squash, the more).
    const landing = this.jumper.current === "land" ? (this.jumper.frame?.squash ?? 0) : 0;
    const topSpeed = input.run ? MathUtils.lerp(RUN_SPEED, SPRINT_SPEED, this.sprinting) : WALK_SPEED;
    const speed = topSpeed * this.body.pace(this.running, this.sprinting) * (1 - DRUNK_SLOW * drunk) * (1 - LAND_SLOW * landing);

    let wantX = direction.x * speed;
    let wantZ = direction.z * speed;
    if (drunk > 0 && pushing) {
      // The way you go wanders off the way you meant, back and forth.
      const veer = (DRUNK_VEER * drunk * (Math.sin(t * 1.7) + 0.6 * Math.sin(t * 0.63 + 1.3))) / 1.6;
      const cos = Math.cos(veer);
      const sin = Math.sin(veer);
      [wantX, wantZ] = [wantX * cos - wantZ * sin, wantX * sin + wantZ * cos];
    } else if (drunk > 0) {
      // Standing still, the feet shuffle about in a slowly turning direction.
      const angle = t * 0.7 + Math.sin(t * 0.31) * 3;
      const amount = DRUNK_SHUFFLE * drunk * drunk * Math.max(0, Math.sin(t * 1.1));
      wantX = Math.cos(angle) * amount;
      wantZ = Math.sin(angle) * amount;
    }

    let stumbled = false;
    const stumbleChance = (STUMBLE_RATE * (drunk - STUMBLE_FROM)) / (1 - STUMBLE_FROM);
    if (this.stumbleLeft <= 0 && !this.jumper.active && pushing && drunk > STUMBLE_FROM && Math.random() < stumbleChance * dt) {
      // Lurch off roughly the way you were going.
      const angle = Math.atan2(wantZ, wantX) + (Math.random() - 0.5) * 1.6;
      this.stumbleDir.x = Math.cos(angle);
      this.stumbleDir.z = Math.sin(angle);
      this.stumbleLeft = STUMBLE_TIME;
      stumbled = true;
    }

    if (this.jumper.airborne) {
      // In the air she carries on as she left the floor: no steering a jump once it's going.
    } else if (this.stumbleLeft > 0) {
      // A stumble throws you: the controls do nothing until you've caught yourself.
      this.stumbleLeft -= dt;
      this.velocity.x = this.stumbleDir.x * STUMBLE_SPEED;
      this.velocity.z = this.stumbleDir.z * STUMBLE_SPEED;
    } else {
      // Sober, she eases up to speed from standing and down to a stop, and swings onto a new direction quickly but
      // not in one frame. Drunk, it all slides after the controls.
      const grip = pushing ? SOBER_GRIP : SOBER_STOP_GRIP;
      const follow = Math.min(1, MathUtils.lerp(grip, DRUNK_GRIP, drunk) * dt);
      if (drunk > 0 || !pushing) {
        this.velocity.x += (wantX - this.velocity.x) * follow;
        this.velocity.z += (wantZ - this.velocity.z) * follow;
      } else {
        // Already going, a new direction takes quickly (STEER_GRIP) but not in one frame; from standing, she gets up
        // to speed at the gentler SOBER_GRIP.
        const now = Math.hypot(this.velocity.x, this.velocity.z);
        const steer = Math.min(1, MathUtils.lerp(SOBER_GRIP, STEER_GRIP, Math.min(1, now / speed)) * dt);
        this.velocity.x += (wantX - this.velocity.x) * steer;
        this.velocity.z += (wantZ - this.velocity.z) * steer;
      }
    }

    const { x: vx, z: vz } = this.velocity;
    const pace = Math.hypot(vx, vz);
    const travelling = pushing || this.stumbleLeft > 0;
    if (pace > 0.01) {
      const target = resolveCircle(
        { x: this.root.position.x + vx * dt, z: this.root.position.z + vz * dt },
        PLAYER_RADIUS,
        colliders,
      );
      this.root.position.x = target.x;
      this.root.position.z = target.z;

      // Face the way you're going; shuffling on the spot doesn't turn you round. The model faces -Z at rest.
      if (travelling && !view.faceView && !this.jumper.airborne) {
        // Sober she turns towards where she's being sent (her feet catch up as she turns); drunk, wherever she's
        // actually lurching.
        const desired = drunk > 0 || !pushing ? Math.atan2(-vx, -vz) : Math.atan2(-direction.x, -direction.z);
        const delta = Math.atan2(Math.sin(desired - this.heading), Math.cos(desired - this.heading));
        // The turn speeds up at no more than TURN_ACCEL and brakes in time to stop right on the new heading, so it
        // eases in and out instead of starting at full speed, and is still round quickly.
        const accel = view.gentleTurn ? GENTLE_TURN_ACCEL : TURN_ACCEL;
        const top = view.gentleTurn ? GENTLE_TURN_TOP_SPEED : TURN_TOP_SPEED;
        const braking = Math.sign(delta) * Math.min(top, Math.sqrt(2 * accel * Math.abs(delta)));
        const change = accel * dt;
        this.turnSpeed += MathUtils.clamp(braking - this.turnSpeed, -change, change);
        const step = this.turnSpeed * dt;
        // Arriving: settle on the heading rather than hunt about it.
        if (Math.abs(step) >= Math.abs(delta) && Math.sign(step) === Math.sign(delta)) {
          this.heading += delta;
          this.turnSpeed = 0;
        } else {
          this.heading += step;
        }
        this.root.rotation.y = this.heading;
      }
      const limp = 1 + DRUNK_LIMP * drunk * Math.sin(t * 3.1);
      // The stride holds from the dip to touchdown: her legs are the jump's then, and pick the gait up on landing.
      const legsFree = this.jumper.current !== "crouch" && !this.jumper.airborne;
      if (legsFree) this.stride += pace * this.body.strideRate(this.running, this.sprinting) * limp * dt;
    }

    if (view.faceView) this.face(view.yaw);
    this.animate(dt, travelling || pace > 0.15, input.run, sprintOn);
    return stumbled;
  }
}

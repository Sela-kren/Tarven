import { Euler, MathUtils, Vector3 } from "three";
import type { ArmPose, LegPose, PoseExtra } from "./battlepose";
import type { Body, Place, ScenePoseName } from "./sexpose";

/**
 * The motion in a live scene (livescene.ts): the poses in sexpose.ts are held positions, the moment of contact; this
 * plays them as a rhythm, the way an animated scene loops its position: him drawing back and driving in, her riding up
 * and dropping, her head bobbing, a body rocking with the other's push. Our own motion, made for these poses.
 *
 * Every pose as sexpose.ts tunes it is the stroke's deep end (s = 1, where the bodies meet). A `Motion` is how far a
 * body is from there at the stroke's shallow end (s = 0): moved along its own front and up (so it follows the body
 * however the pose turns and lays it), and its pose eased (arch, drop, torso, head, arms, legs). In between it's
 * `1 - s` of the way. `lag` puts a body's stroke behind the lead's (a fraction of a cycle), so whoever's pushed moves
 * just after whoever pushes.
 */

export type RhythmStyle =
  /** In fast, out slower: him thrusting, a mouth taking him. */
  | "thrust"
  /** Up slow, down fast: her riding. */
  | "ride"
  /** Even both ways: a head bobbing, a hand stroking. */
  | "bob"
  /** A slow sway either way: kissing, undressing, holding. */
  | "sway"
  /** A slow wind-up and a sudden swing: a hand coming down. */
  | "slap";

/** How far a body is from the pose at the stroke's shallow end (see the module's note). Lengths in scene units. */
export interface Motion {
  /** Along the body's own front (forward positive), and up its length (towards its head). */
  front?: number;
  up?: number;
  arch?: number;
  drop?: number;
  torsoX?: number;
  torsoY?: number;
  headX?: number;
  headY?: number;
  /** Both arms swung (x) and their elbows bent more; both legs swung, spread and their knees bent more. */
  armX?: number;
  elbow?: number;
  legX?: number;
  legOut?: number;
  knee?: number;
  /** A fraction of a cycle behind the lead's stroke. */
  lag?: number;
}

export interface Rhythm {
  style: RhythmStyle;
  her?: Motion;
  them?: Motion;
  /** Anyone joined at a slot (SCENE_JOINS): a man at her mouth or in her hand. */
  joins?: Motion;
  /** How fast against the pace's own rate (1 by default). */
  rate?: number;
  /** How fast it winds her up, against a thrust (1); a kiss winds her up slower than being taken. */
  heat?: number;
}

/** A man thrusting from behind or between her legs, and her rocked by it. */
const TAKEN: Rhythm = {
  style: "thrust",
  them: { front: -0.09, arch: -0.25, torsoX: 0.06, lag: 0 },
  her: { front: -0.025, torsoX: 0.03, headX: -0.06, lag: 0.06 },
  joins: { front: -0.03, lag: 0.5 },
};

/** Her riding him: her hips up off him and dropped back down, her body leaning into it. */
const RIDING: Rhythm = {
  style: "ride",
  rate: 0.85,
  her: { up: 0.11, drop: -0.08, arch: -0.12, torsoX: -0.06, headX: 0.08 },
  them: { up: 0.015, lag: 0.08 },
  joins: { front: -0.03, lag: 0.5 },
};

/** Her mouth on him: her head and shoulders drawn back and forward. */
const MOUTH: Rhythm = {
  style: "bob",
  rate: 0.9,
  her: { front: -0.07, torsoX: 0.12, headX: -0.1 },
  them: { arch: 0.08, headX: 0.08, lag: 0.08 },
};

export const RHYTHMS: Readonly<Record<ScenePoseName, Rhythm>> = {
  kiss: { style: "sway", heat: 0.3, her: { headY: 0.18, torsoY: 0.05, front: -0.02 }, them: { headY: -0.16, torsoY: -0.05, lag: 0.1 } },
  caress: { style: "sway", heat: 0.3, her: { torsoY: 0.08, headY: 0.1, arch: 0.05 }, them: { armX: 0.15, lag: 0.25 } },
  tease: { style: "sway", heat: 0.25, her: { torsoY: 0.1, headX: 0.08, up: 0.015 }, them: { headY: 0.1, lag: 0.3 } },
  // Her hips rolled side to side, her hands up in her hair.
  strip: { style: "sway", rate: 1.2, heat: 0.25, her: { torsoY: 0.16, arch: 0.1, legX: 0.08, headY: 0.15 }, them: { headX: 0.05, lag: 0.4 } },
  grope: { style: "sway", heat: 0.4, her: { arch: 0.12, headX: 0.12, torsoY: 0.06 }, them: { armX: 0.18, elbow: 0.15, lag: 0.1 } },
  // Her hand going up and down him.
  stroke: { style: "bob", heat: 0.6, her: { armX: 0.25, elbow: -0.2, torsoY: 0.03 }, them: { arch: 0.1, headX: 0.12, lag: 0.1 } },
  kneel: MOUTH,
  // His hands bring her head onto him: him pushing too.
  throat: { style: "thrust", rate: 0.9, her: { front: -0.06, torsoX: 0.1, headX: -0.12 }, them: { front: -0.04, arch: -0.3, lag: 0.04 } },
  // Her breasts worked up and down him: her body raised and lowered on her knees.
  paizuri: { style: "bob", rate: 0.9, heat: 0.7, her: { up: -0.07, drop: 0.06, torsoX: 0.05, armX: -0.1 }, them: { arch: 0.1, headX: 0.1, lag: 0.08 } },
  suck: { style: "bob", rate: 0.7, heat: 0.5, them: { front: -0.04, headX: -0.15 }, her: { arch: 0.1, headX: 0.12, lag: 0.15 } },
  grab: { style: "sway", heat: 0.45, them: { armX: 0.15, elbow: 0.2, front: -0.02 }, her: { arch: 0.12, up: 0.02, headX: 0.08, lag: 0.08 } },
  // His hand raised and brought down on her; she jolts with each.
  spank: { style: "slap", heat: 0.5, them: { armX: 1.0, elbow: -0.3, torsoY: 0.12 }, her: { front: -0.03, arch: -0.15, headX: -0.25, lag: 0.03 } },
  licked: { style: "bob", rate: 0.8, heat: 0.8, them: { front: -0.04, headX: -0.18, torsoX: 0.05 }, her: { arch: 0.15, headX: 0.15, legOut: -0.05, lag: 0.12 } },
  cowgirl: RIDING,
  reverse: { ...RIDING, her: { up: 0.1, drop: -0.08, arch: -0.1, torsoX: 0.05, headX: 0.1 } },
  doggy: TAKEN,
  missionary: { ...TAKEN, her: { up: -0.03, headX: -0.12, legX: -0.08, lag: 0.06 } },
  bentover: TAKEN,
  carry: { style: "ride", rate: 0.8, her: { up: 0.1, legX: -0.1, headX: 0.08 }, them: { drop: 0.05, arch: -0.2, lag: 0.04 } },
  prone: { ...TAKEN, them: { front: -0.07, up: 0.04, arch: -0.2 }, her: { front: -0.02, headX: -0.15, lag: 0.06 } },
  gangbang: { ...MOUTH, joins: { front: -0.04, arch: -0.2, lag: 0.4 } },
  // Beaten and down: barely moving, breathing hard.
  downed: { style: "sway", rate: 0.6, heat: 0.15, her: { torsoX: 0.05, headX: 0.06 }, them: { headX: 0.05, lag: 0.3 } },
  slumped: { style: "sway", rate: 0.6, heat: 0.15, her: { headY: 0.06 }, them: { torsoX: 0.05, lag: 0.3 } },
  used: { ...TAKEN, her: { up: -0.025, headY: 0.1, legX: -0.05, lag: 0.08 } },
  tableBack: { ...TAKEN, her: { up: -0.025, headX: -0.12, legX: -0.08, lag: 0.06 } },
  tableBent: { ...TAKEN, her: { up: 0.02, headX: -0.12, lag: 0.06 } },
  // Her soles worked up and down him.
  footjob: { style: "bob", heat: 0.5, her: { legX: 0.18, knee: -0.2 }, them: { arch: 0.15, headX: 0.12, lag: 0.1 } },
  rimjob: { style: "bob", rate: 0.8, heat: 0.4, her: { front: -0.05, torsoX: 0.08, headX: -0.1 }, them: { headX: 0.15, lag: 0.1 } },
  // Him dropping down into her from above.
  piledriver: { style: "thrust", rate: 0.85, them: { up: 0.1, arch: -0.3 }, her: { front: -0.02, lag: 0.05 } },
  kickCounter: { ...TAKEN, them: { front: -0.07, arch: -0.25 }, her: { up: 0.03, headX: -0.1, lag: 0.06 } },
  standPaizuri: { style: "thrust", them: { front: -0.07, arch: -0.2 }, her: { up: 0.015, headX: -0.08, armX: 0.05, lag: 0.06 } },
  soldierGangbang: { ...RIDING, her: { up: 0.08, drop: -0.06, arch: -0.15, headX: 0.06 }, them: { up: -0.03, lag: 0.06 }, joins: { front: -0.04, arch: -0.2, lag: 0.45 } },
  againstWall: { ...TAKEN, her: { front: -0.02, up: 0.03, headX: -0.1, lag: 0.06 } },
  lapRide: { ...RIDING, her: { up: 0.09, drop: -0.07, arch: -0.1, headX: 0.08 } },
};

/** How much faster the stroke goes at full pace than at none, in strokes a second (before a rhythm's own rate). */
export const PACE_RATE = { slow: 0.8, fast: 2.6 } as const;

/** The paces the player steps through (W faster, S slower), and what each is called. */
export const PACE_STEPS: readonly number[] = [0, 0.34, 0.67, 1];
export const PACE_NAMES = ["Slow", "Steady", "Fast", "Frantic"] as const;

/** How long a stroke's "in" takes, of the whole stroke, by style. */
const IN_SHARE: Record<RhythmStyle, number> = { thrust: 0.36, ride: 0.62, bob: 0.5, sway: 0.5, slap: 0.85 };
/** How fast each style goes against PACE_RATE. */
const STYLE_RATE: Record<RhythmStyle, number> = { thrust: 1, ride: 1, bob: 1, sway: 0.35, slap: 0.35 };

/** Strokes a second for a rhythm at a pace (0 to 1). */
export function strokeRate(rhythm: Rhythm, pace: number): number {
  return MathUtils.lerp(PACE_RATE.slow, PACE_RATE.fast, MathUtils.clamp(pace, 0, 1)) * STYLE_RATE[rhythm.style] * (rhythm.rate ?? 1);
}

/**
 * How deep a stroke is at `phase` (in cycles; only its fraction counts): 1 at the pose (deep), 0 at the stroke's
 * shallow end. Each style has its own shape: a thrust drives in fast and draws out slower, a ride lifts slowly and
 * drops, a slap winds up and swings.
 */
export function strokeAt(phase: number, style: RhythmStyle): number {
  const p = phase - Math.floor(phase);
  if (style === "sway") return 0.5 - 0.5 * Math.cos(p * Math.PI * 2);
  const k = IN_SHARE[style];
  // From the shallow end (p = 0) in to the deep end (p = k), then back out.
  return p < k ? MathUtils.smootherstep(p / k, 0, 1) : 1 - MathUtils.smoothstep((p - k) / (1 - k), 0, 1);
}

/** Whether a stroke reached its deep end between two phases: a beat, for a sound or a jolt. */
export function struck(before: number, after: number, style: RhythmStyle): boolean {
  if (style === "sway") return false;
  const k = IN_SHARE[style];
  return Math.floor(before - k) !== Math.floor(after - k);
}

const turn = new Euler();
const along = new Vector3();

/**
 * A body moved and eased by `away` of its motion (0 at the pose, 1 at the stroke's shallow end; `amount` scales the
 * whole of it, the pace's): its place moved along its own front and up, its pose's bends added to.
 */
export function moveBody(body: Body, place: Place, motion: Motion | undefined, away: number): { body: Body; place: Place; extra: Partial<PoseExtra> } {
  if (!motion || away === 0) return { body, place, extra: {} };
  const m = motion;
  turn.set(place.pitch, place.yaw, place.roll, "YXZ");
  const out = { ...place };
  if (m.front) {
    along.set(0, 0, -1).applyEuler(turn).multiplyScalar(m.front * away);
    out.x += along.x;
    out.y += along.y;
    out.z += along.z;
  }
  if (m.up) {
    along.set(0, 1, 0).applyEuler(turn).multiplyScalar(m.up * away);
    out.x += along.x;
    out.y += along.y;
    out.z += along.z;
  }
  const armed = (a: ArmPose): ArmPose => (m.armX || m.elbow ? { ...a, x: a.x + (m.armX ?? 0) * away, elbow: Math.max(0, a.elbow + (m.elbow ?? 0) * away) } : a);
  const legged = (l: LegPose): LegPose =>
    m.legX || m.legOut || m.knee ? { ...l, x: l.x + (m.legX ?? 0) * away, out: l.out + (m.legOut ?? 0) * away, knee: Math.max(0, l.knee + (m.knee ?? 0) * away) } : l;
  const moved: Body = {
    ...body,
    arch: body.arch + (m.arch ?? 0) * away,
    drop: Math.max(0, body.drop + (m.drop ?? 0) * away),
    armL: armed(body.armL),
    armR: armed(body.armR),
    legL: legged(body.legL),
    legR: legged(body.legR),
  };
  return {
    body: moved,
    place: out,
    extra: { torsoX: (m.torsoX ?? 0) * away, torsoY: (m.torsoY ?? 0) * away, headX: (m.headX ?? 0) * away, headY: (m.headY ?? 0) * away },
  };
}

/** A pose's extra motion with more added on (each field summed). */
export function addExtra(base: PoseExtra, more: Partial<PoseExtra>): PoseExtra {
  return {
    torsoX: base.torsoX + (more.torsoX ?? 0),
    torsoY: base.torsoY + (more.torsoY ?? 0),
    headX: base.headX + (more.headX ?? 0),
    headY: base.headY + (more.headY ?? 0),
    headZ: base.headZ + (more.headZ ?? 0),
  };
}

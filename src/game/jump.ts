/**
 * Her sprint and her jump, RDR2-style (the owner's ref, 2026-12-04: "Arthur VS John walking, running, sprinting,
 * jumping"). Pure timing and arithmetic only, so it can be tested on its own; player.ts poses her body from it.
 *
 * Sprint: running (Shift held), tap Shift again quickly and she breaks into a sprint, which lasts while Shift stays
 * held and she keeps going forwards. In RDR2 the sprint is kept up by tapping; here one quick second tap is enough,
 * and holding on keeps it, so a long sprint doesn't wear out a finger.
 *
 * Jump: the four beats animators give any jump, kept short so the key feels instant. A tiny dip first (anticipation:
 * knees give, arms swing back), then the push (the body stretches out, the arms swing up and forwards), then a true
 * ballistic arc in the air (up fast, slowing, hanging at the top, falling faster, under real gravity), then the
 * landing, where knees and hips soak it up and she rises back into her gait. From a run it's a forward leap: she
 * keeps her speed, one leg leading and the other trailing, the knees tucking at the top.
 */

/** Two presses of the run key within this many seconds, while going forwards, start a sprint. */
export const SPRINT_TAP_WINDOW = 0.45;

/**
 * Watches the run key for the double tap that starts a sprint. It goes by the key's own presses (down after up), so it
 * needs nothing but whether the key is held each frame.
 */
export class SprintTaps {
  private sinceTap = Infinity;
  private wasDown = false;
  private on = false;

  /**
   * One frame: whether the run key is down, whether she's going forwards, and whether she may sprint at all (not too
   * drunk). Returns whether she's sprinting now.
   */
  update(dt: number, runDown: boolean, forwards: boolean, allowed: boolean): boolean {
    this.sinceTap += dt;
    const pressed = runDown && !this.wasDown;
    this.wasDown = runDown;
    if (pressed) {
      if (this.sinceTap <= SPRINT_TAP_WINDOW && forwards && allowed) this.on = true;
      this.sinceTap = 0;
    }
    // Let go of the key, stop or turn back, or get too drunk, and it's over: two more taps to sprint again.
    if (!runDown || !forwards || !allowed) this.on = false;
    return this.on;
  }

  get sprinting(): boolean {
    return this.on;
  }
}

/** Gravity, metres a second squared: real gravity, so the arc reads as a real body's. */
export const GRAVITY = 9.8;
/** How high her body rises, metres: from standing, and leaping from a run (a longer, flatter jump, as in RDR2). */
export const STAND_JUMP_HEIGHT = 0.4;
export const RUN_JUMP_HEIGHT = 0.36;
/** The dip before she leaves the floor, seconds: a crouch from standing, barely a gather from a run. */
export const STAND_CROUCH_TIME = 0.09;
export const RUN_CROUCH_TIME = 0.06;
/** Soaking up the landing, seconds: quick from a walk or a standing jump, longer and heavier from a sprint. */
export const LAND_TIME = 0.15;
export const SPRINT_LAND_TIME = 0.25;
/**
 * How deep the landing squash goes (1 is a full crouch's depth), from a standing jump and from a sprint; a harder
 * landing (falling faster than a standing jump does) squashes further, up to LAND_SQUASH_MOST.
 */
export const LAND_SQUASH = 0.55;
export const SPRINT_LAND_SQUASH = 0.75;
export const LAND_SQUASH_MOST = 1.3;
/**
 * How deep the dip before takeoff goes (1 is a full crouch's depth, about 15 cm down): only a little, as there's no
 * time for more in a dip this quick (a deep one this fast jerks); a leap's gather from a run dips less again.
 */
const STAND_CROUCH_DEPTH = 0.5;
const RUN_CROUCH_DEPTH = 0.2;

/**
 * How long the jump's own pose takes to come on, seconds: within the dip from standing, but from a run on into the
 * first of the leap, so her legs swing from their running stride into the leap's rather than snapping across in the
 * few frames a quick gather lasts.
 */
export const STAND_BLEND_IN = 0.08;
export const LEAP_BLEND_IN = 0.18;

export type JumpPhase = "crouch" | "air" | "land";
export type JumpEvent = "takeoff" | "land" | "done";

/** Where a jump is, for posing her body. */
export interface JumpFrame {
  phase: JumpPhase;
  /** Her body's height above where it would stand, metres: the ballistic arc (0 on the floor). */
  rise: number;
  /** Upward speed, metres a second (negative falling): for hair and the like. */
  vy: number;
  /**
   * How far the knees give, 0 to about 1.3: the dip before takeoff and the squash after landing. Added on top of
   * whatever her legs are doing.
   */
  squash: number;
  /** How much of the jump's own pose is on her, 0 to 1: eases in through the dip and out through the landing. */
  weight: number;
  /** Through the time in the air, 0 at takeoff to 1 at touchdown (0 before, 1 after). */
  air: number;
  /** 0 a standing jump straight up, 1 a full running leap (blends between). */
  leap: number;
  /** Which leg leads a leap: 1 her left, -1 her right. */
  lead: 1 | -1;
}

export interface JumpStart {
  /** How fast she's going over the floor, as a share of her running speed (0 standing, 1 running or faster). */
  leap: number;
  /** How far into a sprint she is, 0 to 1. */
  sprint: number;
  /** Which leg is forwards now, to lead the leap: 1 her left, -1 her right. */
  lead: 1 | -1;
}

/** The upward speed that carries a body `height` metres up under GRAVITY. */
export function takeoffSpeed(height: number): number {
  return Math.sqrt(2 * GRAVITY * height);
}

/** Seconds in the air for a jump `height` metres high, up and back down to the same floor. */
export function airTime(height: number): number {
  return (2 * takeoffSpeed(height)) / GRAVITY;
}

function smoothstep(x: number, a: number, b: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** One jump at a time: start it, step it every frame, read its frame for the pose. */
export class Jump {
  private phase: JumpPhase | null = null;
  /** Seconds into the current phase. */
  private time = 0;
  private start: JumpStart = { leap: 0, sprint: 0, lead: 1 };
  private v0 = 0;
  private flightTime = 0;
  private crouchTime = 0;
  private crouchDepth = STAND_CROUCH_DEPTH;
  private landTime = LAND_TIME;
  /** Seconds since the jump began, and how long its pose takes to come on. */
  private elapsed = 0;
  private blendIn = STAND_BLEND_IN;
  private impact = LAND_SQUASH;

  /** Starts a jump, unless one is already going. Returns whether it started. */
  begin(start: JumpStart): boolean {
    if (this.phase) return false;
    const leap = Math.min(1, Math.max(0, start.leap));
    const sprint = Math.min(1, Math.max(0, start.sprint));
    this.start = { leap, sprint, lead: start.lead };
    const height = STAND_JUMP_HEIGHT + (RUN_JUMP_HEIGHT - STAND_JUMP_HEIGHT) * leap;
    this.v0 = takeoffSpeed(height);
    this.flightTime = airTime(height);
    this.crouchTime = STAND_CROUCH_TIME + (RUN_CROUCH_TIME - STAND_CROUCH_TIME) * leap;
    this.crouchDepth = STAND_CROUCH_DEPTH + (RUN_CROUCH_DEPTH - STAND_CROUCH_DEPTH) * leap;
    // The landing is heavier the faster she was going (a sprint most of all, a jog a little).
    const momentum = Math.max(sprint, 0.35 * leap);
    this.landTime = LAND_TIME + (SPRINT_LAND_TIME - LAND_TIME) * momentum;
    this.blendIn = STAND_BLEND_IN + (LEAP_BLEND_IN - STAND_BLEND_IN) * leap;
    this.phase = "crouch";
    this.time = 0;
    this.elapsed = 0;
    this.impact = landingSquash(this.v0, momentum);
    return true;
  }

  /** Whether a jump is going (any phase). */
  get active(): boolean {
    return this.phase !== null;
  }

  /** Whether her feet are off the floor. */
  get airborne(): boolean {
    return this.phase === "air";
  }

  /** The phase now, or null between jumps. */
  get current(): JumpPhase | null {
    return this.phase;
  }

  /** Which leg leads this leap. */
  get lead(): 1 | -1 {
    return this.start.lead;
  }

  /** Stops it at once, wherever it is (a faint, a scene). */
  cancel(): void {
    this.phase = null;
    this.time = 0;
  }

  /**
   * Steps it on. Returns what happened this frame, if anything: "takeoff" as her feet leave the floor, "land" as they
   * come down, "done" once she's back in her gait. A long frame can only report the last of them.
   */
  update(dt: number): JumpEvent | null {
    let event: JumpEvent | null = null;
    if (this.phase) this.elapsed += dt;
    let left = dt;
    while (this.phase && left > 0) {
      const length = this.phase === "crouch" ? this.crouchTime : this.phase === "air" ? this.flightTime : this.landTime;
      const step = Math.min(left, length - this.time);
      this.time += step;
      left -= step;
      if (this.time < length - 1e-9) break;
      this.time = 0;
      if (this.phase === "crouch") {
        this.phase = "air";
        event = "takeoff";
      } else if (this.phase === "air") {
        this.phase = "land";
        event = "land";
      } else {
        this.phase = null;
        event = "done";
      }
    }
    return event;
  }

  /** How far the jump's pose has come on, from its start (blendIn). */
  private get blendWeight(): number {
    return smoothstep(this.elapsed, 0, this.blendIn);
  }

  /** Where the jump is now, or null between jumps. */
  get frame(): JumpFrame | null {
    const { phase, time } = this;
    if (!phase) return null;
    const { leap, lead } = this.start;
    if (phase === "crouch") {
      const p = time / this.crouchTime;
      // Down and back up again: the dip, then the push that leaves the floor with the legs straight.
      return {
        phase, rise: 0, vy: 0, squash: Math.sin(Math.PI * p) * this.crouchDepth, weight: this.blendWeight, air: 0,
        leap, lead,
      };
    }
    if (phase === "air") {
      return {
        phase, rise: Math.max(0, this.v0 * time - (GRAVITY * time * time) / 2), vy: this.v0 - GRAVITY * time, squash: 0,
        weight: this.blendWeight, air: time / this.flightTime, leap, lead,
      };
    }
    const q = time / this.landTime;
    // Down fast as the weight comes on (the first 30%), then rising slowly out of it as the gait takes over.
    const squash = this.impact * (q < 0.3 ? Math.sin((Math.PI / 2) * (q / 0.3)) : 1 - smoothstep(q, 0.3, 1));
    return { phase, rise: 0, vy: 0, squash, weight: 1 - smoothstep(q, 0.25, 1), air: 1, leap, lead };
  }
}

/**
 * How deep a landing squashes: LAND_SQUASH from a standing jump, up to SPRINT_LAND_SQUASH with a sprint's momentum,
 * and deeper still the faster she comes down (a fall from higher than a standing jump), up to LAND_SQUASH_MOST.
 */
export function landingSquash(fallSpeed: number, momentum: number): number {
  const base = LAND_SQUASH + (SPRINT_LAND_SQUASH - LAND_SQUASH) * Math.min(1, Math.max(0, momentum));
  const harder = fallSpeed / takeoffSpeed(STAND_JUMP_HEIGHT);
  return Math.min(LAND_SQUASH_MOST, base * Math.max(1, harder));
}

/**
 * The stride angle to pick her gait back up at after a leap, so the leading leg, out in front as she lands, is the
 * one taking her weight: the next angle at or after `stride` where that leg is just coming down (the left at a
 * quarter turn, the right at three quarters), a hair short of it so its footfall still counts. The stride only ever
 * goes forwards.
 */
export function strideAfterLanding(stride: number, lead: 1 | -1): number {
  const target = (lead === 1 ? Math.PI / 2 : (3 * Math.PI) / 2) - 0.02;
  const turn = Math.PI * 2;
  const k = Math.ceil((stride - target) / turn);
  return target + k * turn;
}

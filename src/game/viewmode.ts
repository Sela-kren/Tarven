import { Euler, MathUtils, PerspectiveCamera, Quaternion, Vector3 } from "three";
import { CameraCollider } from "./camcollide";
import { BEAM_DEPTH, CEILING_HEIGHT, showCloseView, wallClearance } from "./closeview";
import type { Aim, Game } from "./game";
import type { Input } from "./input";

/**
 * The camera views during play, swapped with < or > (the comma and full-stop keys) or V:
 * - **third**: over her shoulder, behind her; WASD walk by the camera;
 * - **first**: through her eyes; W/S walk, A/D step sideways, and she faces the way the camera looks.
 * In third and first person the mouse turns the camera: the game takes the pointer (pointer lock) when the view is
 * picked or the game is clicked, and Esc gives it back. Holding the right button and dragging works too.
 * A white dot marks the middle of the screen; E (or a left click, with the pointer taken) uses what it's on.
 * Menus, staged shots, build mode and the quest map keep their own cameras.
 */
export type ViewName = "top" | "third" | "first";

/** The views she's played in. "top" is no longer one of them (2026-12-04, the game is played live at her level): it
 * only names the lens of the camera that menus, build mode and the quest map still stand back with. */
const VIEWS: readonly ViewName[] = ["third", "first"];
const VIEW_LABELS: Record<ViewName, string> = {
  top: "Top-down view",
  third: "Third-person view: the mouse looks around (click the game if it doesn't, Esc frees the mouse)",
  first: "First-person view: the mouse looks around (click the game if it doesn't, Esc frees the mouse)",
};
const STORAGE_KEY = "tarven.view";

/** Field of view, degrees: the top view's narrow lens, wider down at her level. */
const FOV: Record<ViewName, number> = { top: 32, third: 55, first: 70 };
/** Near clip plane, metres: the top camera stands well back, the others are close to her. */
const NEAR: Record<ViewName, number> = { top: 0.5, third: 0.08, first: 0.04 };

/** Third person: how far behind her, how far over her right shoulder, and how high over her head bone it looks. */
const THIRD_DISTANCE = 2.4;
/**
 * Running in third person, the camera eases back by RUN_PULLBACK metres and widens by RUN_WIDEN degrees, for a sense
 * of speed; it eases in over about half a second (RUN_EASE_IN a second) and back a little quicker when she slows.
 */
const RUN_PULLBACK = 0.8;
const RUN_WIDEN = 8;
const RUN_EASE_IN = 2.2;
const RUN_EASE_OUT = 3;
/**
 * Sprinting (player.ts sprintAmount), it goes a step further, RDR2's way: back another SPRINT_PULLBACK metres, wider
 * by another SPRINT_WIDEN degrees and down another SPRINT_DROP, eased in and out at the run camera's rates on top of
 * the sprint's own ease, so it builds as she gets going and never jumps.
 */
const SPRINT_PULLBACK = 0.45;
const SPRINT_WIDEN = 6;
const SPRINT_DROP = 0.05;
/**
 * Over her shoulder: the camera stands this far to her side and looks straight ahead past her (not at her), so she's
 * to one side of the screen and the dot in the middle is out in the room. It's her right shoulder, unless a wall
 * there leaves more room on her left, and then it slides across (SHOULDER_SWAP_RATE a second).
 */
const THIRD_SHOULDER = 0.55;
/**
 * The RDR2 feel (2026-12-04, the user's refs): the camera is carried, not bolted to her.
 * - It trails her: its pivot follows her across the floor on a smooth spring (FOLLOW_TIME seconds; FOLLOW_TIME_RUN running),
 *   so she pulls a little ahead as she sets off and it catches up as she stops (at a steady pace it trails her by
 *   her speed times FOLLOW_TIME: about 26 cm walking, 42 cm running); FOLLOW_MAX only catches a sudden jump.
 *   A spring (not a plain ease) so the camera's speed never jumps: no jolt as she starts or stops.
 * - It rides her own bounce: a share of her head's real rise and fall (BOB_KEPT), so it's in step with her feet.
 *   (A made-up sway on its own rhythm was tried first and fought her stride, 2026-12-04.)
 * - It drifts back behind her: moving, with the mouse left alone RECENTER_DELAY seconds, it turns slowly to the way
 *   she's heading (RECENTER_RATE) and its tilt back to level (only when she heads within RECENTER_SPAN of the way it
 *   looks, so it doesn't swing round when she runs at it).
 * - Running, it also drops a little (RUN_DROP), on top of easing back and widening.
 */
const FOLLOW_TIME = 0.08;
const FOLLOW_TIME_RUN = 0.08;
const FOLLOW_MAX = 0.6;
const RECENTER_DELAY = 2;
const RECENTER_RATE = 0.6;
const RECENTER_SPAN = 1.1;
const RUN_DROP = 0.08;
const SHOULDER_SWAP_RATE = 4;
/** How thick the camera is for the room's real shapes (camcollide.ts), metres. */
const CAMERA_RADIUS = 0.2;
const THIRD_RAISE = 0.15;
/**
 * Keeping the camera out of the room: it comes no closer to her than THIRD_NEAREST, stands at least CAMERA_GAP off
 * any wall (it's pulled in along its line first, then nudged clear of a wall beside it), stays under the ceiling's
 * beams and over the floor by as much. Closer to her than HEAD_HIDE_DISTANCE, her head is hidden, as in first person.
 */
const THIRD_NEAREST = 0.15;
/** How near her body (across the floor, from her feet) the camera may come before it rises over her, and how far. */
const BODY_CLEAR = 0.9;
const BODY_LIFT = 0.6;
const CAMERA_GAP = 0.25;
const HEAD_HIDE_DISTANCE = 0.45;
/** First person: the eyes, above and ahead of the head bone. */
const EYE_RAISE = 0.09;
const EYE_AHEAD = 0.11;
/**
 * The camera doesn't ride her head bone, which sways and bobs with every stride of her walk: it follows her feet
 * along the floor, at her eye height eased at this rate per second (so sitting or bending still moves it), and keeps
 * this much of the head's bob (none in third person, a little in first so walking still feels like walking).
 */
const EYE_EASE_RATE = 3;
const BOB_KEPT: Record<ViewName, number> = { top: 0, third: 0.35, first: 0.3 };
/**
 * Mouse look: radians per pixel moved with the pointer taken, and per pixel dragged, at sensitivity 1; how far up
 * and down it may look. Lowered 40% on 2026-12-04 (the user found it too quick); the Settings slider scales both.
 */
const MOUSE_LOOK = 0.0015;
const DRAG_LOOK = 0.003;
const SENSITIVITY_KEY = "tarven.mouseSensitivity";
/** The Settings slider's range: a quarter of the default to twice it. */
export const SENSITIVITY_RANGE = { min: 0.25, max: 2 } as const;

/** The player's mouse sensitivity (1 is the default), as saved in this browser. */
export function readSensitivity(): number {
  try {
    const saved = Number(localStorage.getItem(SENSITIVITY_KEY));
    if (Number.isFinite(saved) && saved > 0) return MathUtils.clamp(saved, SENSITIVITY_RANGE.min, SENSITIVITY_RANGE.max);
  } catch {
    // No storage: the default.
  }
  return 1;
}

/** Saves the mouse sensitivity; the camera picks it up on its next move. */
export function writeSensitivity(value: number): void {
  const clamped = MathUtils.clamp(value, SENSITIVITY_RANGE.min, SENSITIVITY_RANGE.max);
  sensitivity = clamped;
  try {
    localStorage.setItem(SENSITIVITY_KEY, String(clamped));
  } catch {
    // No storage: it holds for this visit only.
  }
}

let sensitivity = readSensitivity();
const PITCH_LIMIT = 1.25;
const DEFAULT_PITCH: Record<ViewName, number> = { top: 0, third: -0.22, first: -0.08 };

/**
 * Throws out the impossible mouse moves some browsers report with the pointer taken: during a fast flick, Chrome on
 * Windows now and then sends one event that jumps hundreds of pixels, often the wrong way, which snaps the view back.
 * A move is dropped when it's both big (over SPIKE_PIXELS) and far bigger than the moves just before it; a real flick
 * builds up over several events, so it gets through.
 */
export class MouseSpikes {
  private recent = 0;
  private last = -Infinity;

  filter(dx: number, dy: number, time: number): [number, number] {
    // After a pause, the recent pace starts again from nothing.
    if (time - this.last > SPIKE_MEMORY_MS) this.recent = 0;
    this.last = time;
    const size = Math.hypot(dx, dy);
    const spike = size > SPIKE_PIXELS && size > this.recent * SPIKE_RATIO + SPIKE_PIXELS;
    // A dropped move still counts towards the pace, so a real flick that starts big gets through from its next move.
    this.recent += (size - this.recent) * (spike ? 0.5 : 0.3);
    return spike ? [0, 0] : [dx, dy];
  }

  reset(): void {
    this.recent = 0;
    this.last = -Infinity;
  }
}
/**
 * A scene in the room (livescene.ts) holds the camera on an orbit round the bodies instead of behind her (LIVE_PLAN.md,
 * P2): the mouse turns it freely round them, the wheel brings it in or out between ORBIT_NEAREST and ORBIT_FARTHEST
 * metres, and it keeps out of the room as the third-person camera does. It eases onto each new framing over
 * ORBIT_EASE seconds. In first person (V) it looks out of her eyes, wherever her head is in the pose, the mouse
 * turning it up to FIRST_LOOK_LIMIT either way from where her head faces.
 */
export interface OrbitFocus {
  /** The point it turns round. */
  center: Vector3;
  /** Which way it looks (0 looks towards -Z, as `yaw`), and how far down (negative) or up. */
  yaw: number;
  pitch: number;
  /** How far from the centre. */
  radius: number;
  /** The floor under the scene, which it keeps above. */
  floor: number;
}
export const ORBIT_NEAREST = 0.8;
export const ORBIT_FARTHEST = 4;
const ORBIT_EASE = 0.6;
/** How far each notch of the wheel moves it, as a share of the distance (per 100 pixels of scroll). */
const ORBIT_WHEEL = 0.12;
const FIRST_LOOK_LIMIT = MathUtils.degToRad(70);
/** Closer to her head than this, her head's hidden (as HEAD_HIDE_DISTANCE behind her). */
const ORBIT_HEAD_HIDE = 0.3;
/**
 * A framing whose view is blocked closer than this (a wall, a beam, the table's end) is turned round the scene, a
 * twelfth of a half-turn at a time either way up to ORBIT_TURN_MOST, to the nearest view that's clear that far.
 */
const ORBIT_CLEAR = 1.6;
const ORBIT_TURN_STEP = Math.PI / 12;
const ORBIT_TURN_MOST = Math.PI * 0.75;

/**
 * The turn round a scene nearest `yaw` from which the camera can stand `want` metres out (`reach` says how far it can
 * at a turn): `yaw` itself if it can, else the nearest either way that can, else the one that gets furthest out.
 */
export function clearOrbitYaw(yaw: number, want: number, reach: (yaw: number) => number): number {
  let best = yaw;
  let bestReach = reach(yaw);
  if (bestReach >= want - 1e-3) return yaw;
  for (let turn = ORBIT_TURN_STEP; turn <= ORBIT_TURN_MOST + 1e-9; turn += ORBIT_TURN_STEP) {
    for (const sign of [1, -1]) {
      const at = yaw + sign * turn;
      const r = reach(at);
      if (r >= want - 1e-3) return at;
      if (r > bestReach + 0.05) {
        best = at;
        bestReach = r;
      }
    }
  }
  return best;
}

const SPIKE_PIXELS = 120;
const SPIKE_RATIO = 4;
const SPIKE_MEMORY_MS = 100;

/**
 * A critically damped spring from `from` toward `to` (Game Programming Gems 4, as Unity's SmoothDamp): about `time`
 * seconds to get there, its speed carried in `velocity` and never jumping. Returns the new value and speed.
 */
function smoothDamp(from: number, to: number, velocity: number, time: number, dt: number): [number, number] {
  const omega = 2 / Math.max(1e-4, time);
  const x = omega * dt;
  const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = from - to;
  const temp = (velocity + omega * change) * dt;
  const v = (velocity - omega * temp) * decay;
  return [to + (change + temp) * decay, v];
}

/** The yaw (and her heading, player.ts) that looks from one floor point to another: 0 looks towards -Z. */
export function yawToward(fromX: number, fromZ: number, toX: number, toZ: number): number {
  return Math.atan2(-(toX - fromX), -(toZ - fromZ));
}

/** How far round from `from` to `to`, radians, the short way: between -π and π. */
export function yawOff(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

function loadView(): ViewName {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return VIEWS.includes(saved as ViewName) ? (saved as ViewName) : "third";
  } catch {
    return "third";
  }
}

export class ViewMode {
  view: ViewName = loadView();
  /** Which way the camera looks about the vertical; 0 looks towards -Z, as the top view does. */
  yaw = 0;
  private pitch = DEFAULT_PITCH[this.view];
  private dragging = false;
  /** True from the moment this view is entered until it has set itself up behind her. */
  private fresh = true;
  private readonly eye = new Vector3();
  private readonly head = new Vector3();
  /** Her eye height over her feet, and how far ahead of them, eased (steadyEye). Null until the first frame. */
  private eyeHeight: number | null = null;
  private eyeAhead = 0;
  private readonly pivot = new Vector3();
  private readonly ahead = new Vector3();
  private headHidden = false;
  /** Throws out the odd impossible mouse jump (MouseSpikes). */
  private readonly spikes = new MouseSpikes();
  /** The dot in the middle of the screen, in the close views. */
  private readonly dot = document.createElement("div");
  private readonly aim: Aim = { origin: new Vector3(), dir: new Vector3(), flat: false };
  /** The third-person camera's distance behind her, pulled in by walls and easing back out. */
  private distance = THIRD_DISTANCE;
  /** Which shoulder, 1 right to -1 left, sliding between them. */
  private shoulder = 1;
  private readonly collider = new CameraCollider();
  private readonly sideDir = new Vector3();
  private readonly backDir = new Vector3();
  private readonly lookAt = new Vector3();
  /** How far into the run camera it is, 0 to 1 (RUN_PULLBACK, RUN_WIDEN). */
  private rush = 0;
  /** How far into the sprint camera it is, 0 to 1 (SPRINT_PULLBACK, SPRINT_WIDEN). */
  private dash = 0;
  /** Where the camera's pivot has got to across the floor, trailing her (FOLLOW_RATE); null to start on her. */
  private follow: { x: number; z: number; vx: number; vz: number } | null = null;
  /** Seconds since the mouse last turned the camera (RECENTER_DELAY). */
  private sinceLook = 0;
  /** An eased turn under way (turnToward): how far round in all, radians, how long it takes, and how far in it is. */
  private turn: { by: number; time: number; done: number } | null = null;
  /**
   * The orbit round a scene (OrbitFocus), or null behind her as usual: where it's turned to now, the framing it's
   * easing to and from (`ease` 0 to 1), and in first person the mouse's turn off her head's own.
   */
  private orbit: {
    now: OrbitFocus;
    from: OrbitFocus;
    to: OrbitFocus;
    ease: number;
    lookYaw: number;
    lookPitch: number;
  } | null = null;
  private readonly headTurn = new Quaternion();

  constructor(
    private readonly camera: PerspectiveCamera,
    private readonly game: Game,
    private readonly canvas: HTMLElement,
    private readonly input: Input,
  ) {
    this.dot.id = "aim-dot";
    document.body.append(this.dot);
    canvas.addEventListener("pointerdown", (event) => {
      if (event.button !== 2) return;
      this.dragging = true;
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener("pointermove", (event) => {
      if (this.dragging && !this.locked) this.look(event.movementX, event.movementY, DRAG_LOOK);
    });
    // With the pointer taken, every move of the mouse turns the camera.
    document.addEventListener("mousemove", (event) => {
      if (!this.locked) return;
      const [dx, dy] = this.spikes.filter(event.movementX, event.movementY, event.timeStamp);
      this.look(dx, dy, MOUSE_LOOK);
    });
    // A click on the game takes the pointer back, in the close views.
    // With it taken, the left button uses what the dot is on, as E does: pressed as it goes down and held until it
    // comes up, so a job held with E (pouring, scrubbing: holdwork.ts) can be held with the mouse too.
    canvas.addEventListener("pointerdown", (event) => {
      if (event.button === 0 && this.active && this.locked) this.input.press("KeyE");
    });
    // Let go anywhere (the pointer may have been freed meanwhile), it's let go.
    window.addEventListener("pointerup", (event) => {
      if (event.button === 0) this.input.release("KeyE");
    });
    canvas.addEventListener("click", () => {
      if (!this.active || this.locked) return;
      this.lockPointer();
    });
    // The wheel brings the orbit round a scene in and out.
    window.addEventListener("wheel", (event) => {
      const orbit = this.orbit;
      if (!orbit || !this.active) return;
      const pixels = event.deltaMode === 1 ? event.deltaY * 33 : event.deltaMode === 2 ? event.deltaY * 400 : event.deltaY;
      const radius = MathUtils.clamp(orbit.to.radius * Math.exp((pixels / 100) * ORBIT_WHEEL), ORBIT_NEAREST, ORBIT_FARTHEST);
      orbit.to.radius = radius;
      orbit.from.radius = radius;
      orbit.now.radius = radius;
    });
    const stop = (event: PointerEvent) => {
      if (event.button !== 2 && event.type === "pointerup") return;
      this.dragging = false;
    };
    canvas.addEventListener("pointerup", stop);
    canvas.addEventListener("pointercancel", stop);
    this.applyLens();
  }

  /** Whether the chosen view can hold the camera now: only while she walks about, not in a menu or staged shot. */
  get active(): boolean {
    const { game } = this;
    return game.screen === "play" && !game.closeup && !game.buildFocus && !game.onQuestMap;
  }

  /**
   * Whether the camera stays where it is at her level while something in the room holds her still: a talk, a panel,
   * the last-call visitor, a fade or the pause. The mouse is freed for the choices and doesn't turn the camera.
   * (Before 2026-12-04 these cut to the top-down camera.)
   */
  private get holding(): boolean {
    const { game } = this;
    const held = game.screen === "talk" || game.screen === "panel" || game.screen === "visitor" || game.screen === "fade" || game.screen === "paused";
    return held && !this.fresh && !game.closeup && !game.buildFocus && !game.onQuestMap;
  }

  /** Whether this view places the camera this frame: walking about, or held in the room. */
  private get placing(): boolean {
    return this.active || this.holding;
  }

  /** < and > step through the views. Call before game.update, which ends the input's frame. */
  handleKeys(input: Input): void {
    const step = input.pressed("Period") || input.pressed("KeyV") ? 1 : input.pressed("Comma") ? -1 : 0;
    if (step === 0) return;
    const index = (VIEWS.indexOf(this.view) + step + VIEWS.length) % VIEWS.length;
    this.view = VIEWS[index];
    this.fresh = true;
    this.pitch = DEFAULT_PITCH[this.view];
    try {
      localStorage.setItem(STORAGE_KEY, this.view);
    } catch {
      // No storage: the view just isn't remembered.
    }
    this.applyLens();
    this.game.notice(VIEW_LABELS[this.view]);
    // The key press lets the game take the pointer straight away.
    if (this.active) this.lockPointer();
  }

  private get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  private look(dx: number, dy: number, rate: number): void {
    if (!this.active) return;
    const orbit = this.orbit;
    if (orbit) {
      // Round the scene: the orbit turns; out of her eyes, her look turns off her head's, so far.
      if (this.view === "first") {
        orbit.lookYaw = MathUtils.clamp(orbit.lookYaw - dx * rate * sensitivity, -FIRST_LOOK_LIMIT, FIRST_LOOK_LIMIT);
        orbit.lookPitch = MathUtils.clamp(orbit.lookPitch - dy * rate * sensitivity, -FIRST_LOOK_LIMIT, FIRST_LOOK_LIMIT);
      } else {
        // The whole of an ease under way turned with it, so it still settles on the framing's centre and distance.
        const yaw = -dx * rate * sensitivity;
        const pitch = -dy * rate * sensitivity;
        for (const end of [orbit.from, orbit.to]) {
          end.yaw += yaw;
          end.pitch = MathUtils.clamp(end.pitch + pitch, -PITCH_LIMIT, PITCH_LIMIT);
        }
      }
      return;
    }
    if (dx !== 0 || dy !== 0) this.sinceLook = 0;
    this.yaw -= dx * rate * sensitivity;
    this.pitch = MathUtils.clamp(this.pitch - dy * rate * sensitivity, -PITCH_LIMIT, PITCH_LIMIT);
  }

  private lockPointer(): void {
    if (this.locked) return;
    this.spikes.reset();
    // Raw mouse movement where the browser has it (unadjustedMovement): Chrome on Windows otherwise now and then
    // reports one wildly wrong move during a fast flick, and the view jumps back. Older browsers take no options, and
    // newer ones return a promise that rejects if they can't give raw movement, so it asks again plainly.
    const plain = () => {
      try {
        const asked = this.canvas.requestPointerLock() as unknown;
        if (asked instanceof Promise) asked.catch(() => undefined);
      } catch {
        // No pointer lock: right-drag still looks around.
      }
    };
    try {
      const request = this.canvas.requestPointerLock as (options?: { unadjustedMovement?: boolean }) => unknown;
      const asked = request.call(this.canvas, { unadjustedMovement: true });
      if (asked instanceof Promise) asked.catch(plain);
    } catch {
      plain();
    }
  }

  private freePointer(): void {
    if (this.locked) document.exitPointerLock();
  }

  /** Before game.update: tells the walk which way the camera looks. */
  steer(dt: number): void {
    const { moveView } = this.game;
    if (!this.active) {
      moveView.yaw = 0;
      moveView.faceView = false;
      moveView.gentleTurn = false;
      // A menu, a conversation or a staged shot wants the pointer back.
      this.freePointer();
      this.turn = null;
      return;
    }
    if (this.fresh) {
      // Start behind her, looking the way she faces.
      this.yaw = this.game.player.facing;
      this.eyeHeight = null;
      this.follow = null;
      this.fresh = false;
    }
    this.easeTurn(dt);
    if (this.view === "third" && !this.orbit) this.recenter(dt);
    moveView.yaw = this.yaw;
    moveView.faceView = this.view === "first";
    moveView.gentleTurn = this.view === "third";
  }

  /**
   * Turns the camera round to look at a point in the room over `seconds`, eased in and out, but only when the point is
   * more than `minAngle` radians off where it looks now; returns whether it turns. The mouse still turns the camera
   * meanwhile (the eased turn is added on top), and once it's done the camera is free again. Used when a guest starts
   * talking to her out on the floor (livetalk.ts), so she sees who's speaking without being yanked round.
   */
  turnToward(point: Vector3, seconds: number, minAngle = 0): boolean {
    if (!this.active) return false;
    const her = this.game.player.position;
    const by = yawOff(this.yaw, yawToward(her.x, her.z, point.x, point.z));
    if (Math.abs(by) <= minAngle) return false;
    this.turn = { by, time: Math.max(1e-3, seconds), done: 0 };
    // Third person: the drift back behind her waits, so it doesn't pull against the turn.
    this.sinceLook = 0;
    return true;
  }

  /**
   * Holds the camera on an orbit round a scene in the room (livescene.ts), easing round onto `focus` from wherever it
   * is now; called again (a new pose), it eases onto the new framing. The mouse and the wheel move it from there.
   */
  orbitAround(focus: OrbitFocus): void {
    const to = { ...focus, center: focus.center.clone(), radius: MathUtils.clamp(focus.radius, ORBIT_NEAREST, ORBIT_FARTHEST) };
    // Turned round to a clear view if the room blocks the pose's own.
    this.collider.use(this.game.room, 0);
    const dir = new Vector3();
    to.yaw = clearOrbitYaw(to.yaw, Math.min(to.radius, ORBIT_CLEAR), (yaw) => {
      const cosPitch = Math.cos(to.pitch);
      dir.set(Math.sin(yaw) * cosPitch, -Math.sin(to.pitch), Math.cos(yaw) * cosPitch);
      return this.roomAlong(to.center, dir, to.radius, to.floor, true);
    });
    if (!this.orbit) {
      // From where the camera is now: behind her, looking the way it looks.
      const from: OrbitFocus = {
        center: to.center.clone(),
        yaw: this.yaw,
        pitch: this.pitch,
        radius: MathUtils.clamp(this.camera.position.distanceTo(to.center), ORBIT_NEAREST, ORBIT_FARTHEST),
        floor: to.floor,
      };
      this.orbit = { now: { ...from, center: from.center.clone() }, from, to, ease: 0, lookYaw: 0, lookPitch: 0 };
      return;
    }
    const now = this.orbit.now;
    this.orbit.from = { ...now, center: now.center.clone() };
    // The short way round.
    to.yaw = now.yaw + yawOff(now.yaw, to.yaw);
    this.orbit.to = to;
    this.orbit.ease = 0;
  }

  /** Moves the point the orbit turns round (the bodies settling into a pose, breathing), keeping its angle. */
  orbitCenter(center: Vector3): void {
    if (!this.orbit) return;
    this.orbit.to.center.copy(center);
  }

  /** Lets the orbit go: back behind her, as she stands now. */
  endOrbit(): void {
    if (!this.orbit) return;
    this.orbit = null;
    this.fresh = true;
    this.pitch = DEFAULT_PITCH[this.view];
  }

  /** Whether the camera's on an orbit round a scene. */
  get orbiting(): boolean {
    return this.orbit !== null;
  }

  /** Carries an eased turn (turnToward) on by this frame's share: smoothstep, so it starts and stops softly. */
  private easeTurn(dt: number): void {
    const turn = this.turn;
    if (!turn) return;
    const smooth = (t: number) => t * t * (3 - 2 * t);
    const before = smooth(turn.done / turn.time);
    turn.done = Math.min(turn.time, turn.done + dt);
    this.yaw += turn.by * (smooth(turn.done / turn.time) - before);
    if (turn.done >= turn.time) this.turn = null;
  }

  /** Third person: moving with the mouse left alone, the camera drifts round behind her and its tilt back to level. */
  private recenter(dt: number): void {
    this.sinceLook += dt;
    const player = this.game.player;
    const moving = player.moveAmount;
    if (this.sinceLook < RECENTER_DELAY || moving < 0.5) return;
    const off = Math.atan2(Math.sin(player.facing - this.yaw), Math.cos(player.facing - this.yaw));
    if (Math.abs(off) > RECENTER_SPAN) return;
    const ease = 1 - Math.exp(-RECENTER_RATE * moving * dt);
    this.yaw += off * ease;
    this.pitch += (DEFAULT_PITCH.third - this.pitch) * ease * 0.5;
  }

  /** After game.update: places the camera. Returns false when the top view (main.ts) should place it instead. */
  place(dt: number): boolean {
    this.applyLens();
    // Indoors, the close views get a ceiling and full-height front walls (closeview.ts).
    showCloseView(this.placing && !this.game.outdoors);
    this.dot.classList.toggle("on", this.active && !this.orbit);
    if (!this.placing || this.view !== "third") {
      this.rush = 0;
      this.dash = 0;
    }
    if (!this.active) this.game.aim = null;
    if (!this.placing) return false;
    this.steadyEye(dt);
    if (this.orbit) {
      this.placeOrbit(this.orbit, dt);
      // Nothing for E to use while the camera's on a scene.
      this.game.aim = null;
      return true;
    }
    const cosPitch = Math.cos(this.pitch);
    this.ahead.set(-Math.sin(this.yaw) * cosPitch, Math.sin(this.pitch), -Math.cos(this.yaw) * cosPitch);

    if (this.view === "third") {
      const { colliders } = this.game;
      this.collider.use(this.game.room, dt);
      // Trailing her across the floor (FOLLOW_RATE): eased toward her, never too far behind, and straight onto her
      // when she's moved further than a step could take her (a door, a scene).
      const run = this.game.player.runAmount;
      this.rush += (run - this.rush) * Math.min(1, (run > this.rush ? RUN_EASE_IN : RUN_EASE_OUT) * dt);
      const sprint = this.game.player.sprintAmount;
      this.dash += (sprint - this.dash) * Math.min(1, (sprint > this.dash ? RUN_EASE_IN : RUN_EASE_OUT) * dt);
      if (!this.follow || Math.hypot(this.eye.x - this.follow.x, this.eye.z - this.follow.z) > 2) {
        this.follow = { x: this.eye.x, z: this.eye.z, vx: 0, vz: 0 };
      }
      const time = MathUtils.lerp(FOLLOW_TIME, FOLLOW_TIME_RUN, this.rush);
      [this.follow.x, this.follow.vx] = smoothDamp(this.follow.x, this.eye.x, this.follow.vx, time, dt);
      [this.follow.z, this.follow.vz] = smoothDamp(this.follow.z, this.eye.z, this.follow.vz, time, dt);
      const lagX = this.follow.x - this.eye.x;
      const lagZ = this.follow.z - this.eye.z;
      const lag = Math.hypot(lagX, lagZ);
      if (lag > FOLLOW_MAX) {
        this.follow.x = this.eye.x + (lagX / lag) * FOLLOW_MAX;
        this.follow.z = this.eye.z + (lagZ / lag) * FOLLOW_MAX;
      }
      this.pivot.set(this.follow.x, this.eye.y + THIRD_RAISE - RUN_DROP * this.rush - SPRINT_DROP * this.dash, this.follow.z);
      // Over a shoulder: whichever side has room, the right first; no further out than the room there allows.
      this.sideDir.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      const roomTo = (sign: number) => {
        this.backDir.copy(this.sideDir).multiplyScalar(sign);
        const shapes = this.collider.clearance(this.pivot, this.backDir, THIRD_SHOULDER + CAMERA_RADIUS, CAMERA_RADIUS);
        const walls = wallClearance(colliders, this.eye.x, this.eye.z, this.backDir.x * THIRD_SHOULDER, this.backDir.z * THIRD_SHOULDER) *
          THIRD_SHOULDER;
        return Math.max(0, Math.min(shapes - CAMERA_RADIUS, walls - CAMERA_GAP));
      };
      const right = roomTo(1);
      const left = right < THIRD_SHOULDER * 0.6 ? roomTo(-1) : 0;
      const wanted = right < THIRD_SHOULDER * 0.6 && left > right + 0.1 ? -1 : 1;
      this.shoulder += (wanted - this.shoulder) * Math.min(1, SHOULDER_SWAP_RATE * dt);
      const room = this.shoulder >= 0 ? right : left;
      const out = Math.sign(this.shoulder || 1) * Math.min(Math.abs(this.shoulder) * THIRD_SHOULDER, room);
      this.pivot.addScaledVector(this.sideDir, out);
      // Pulled in short of the room behind (its real shapes and its walls), the ceiling (indoors) and the floor.
      // Running, it stands further back (and widens, applyLens).
      const back = THIRD_DISTANCE + RUN_PULLBACK * this.rush + SPRINT_PULLBACK * this.dash;
      this.backDir.copy(this.ahead).negate();
      let reach = this.roomAlong(this.pivot, this.backDir, back, this.game.player.position.y);
      reach = MathUtils.clamp(reach, THIRD_NEAREST, back);
      this.distance = reach < this.distance ? reach : this.distance + (reach - this.distance) * Math.min(1, 4 * dt);
      this.camera.position.copy(this.pivot).addScaledVector(this.ahead, -this.distance);
      // Nudged off anything running alongside it, which the line back from her doesn't cross: short probes to each
      // side push it away from what's within CAMERA_RADIUS, never through it.
      for (const sign of [1, -1]) {
        this.backDir.copy(this.sideDir).multiplyScalar(sign);
        const near = this.collider.clearance(this.camera.position, this.backDir, CAMERA_RADIUS, 0.0001);
        if (near < CAMERA_RADIUS) this.camera.position.addScaledVector(this.backDir, near - CAMERA_RADIUS);
      }
      // Last, nothing solid may stand between her and the camera: if it does, the camera comes in to this side of it.
      const blocked = this.keepInSight(this.pivot);
      if (blocked !== null) this.distance = Math.min(this.distance, Math.max(THIRD_NEAREST, blocked));
      // Never right up against her body: with the room pulling it in (a stool, a table, a wall behind) and her
      // turned towards it (to a guest behind the camera), it stood at her chest, inside her as she moved
      // (2026-12-04). Closer to her than BODY_CLEAR, it rises, up to BODY_LIFT, and looks down over her head.
      const her = this.game.player.position;
      const across = Math.hypot(this.camera.position.x - her.x, this.camera.position.z - her.z);
      if (across < BODY_CLEAR) {
        const lift = BODY_LIFT * (1 - across / BODY_CLEAR);
        const top = this.game.outdoors ? Infinity : CEILING_HEIGHT - BEAM_DEPTH - CAMERA_GAP;
        this.camera.position.y = Math.min(this.camera.position.y + lift, Math.max(this.camera.position.y, top));
      }
      // Looking straight ahead past her shoulder, not at her.
      this.camera.lookAt(this.lookAt.copy(this.camera.position).add(this.ahead));
      if (this.active) this.updateAim();
      return true;
    }

    // First person: from just ahead of her eyes.
    this.camera.position.set(
      this.eye.x - Math.sin(this.yaw) * EYE_AHEAD,
      this.eye.y + EYE_RAISE,
      this.eye.z - Math.cos(this.yaw) * EYE_AHEAD,
    );
    this.pivot.copy(this.camera.position).add(this.ahead);
    this.camera.lookAt(this.pivot);
    if (this.active) this.updateAim();
    return true;
  }

  /**
   * How far from `from` along the unit `dir` the camera can stand, up to `far`: short of the room's real shapes and its
   * walls (by CAMERA_RADIUS, CAMERA_GAP), under the ceiling's beams indoors and over the floor (`floorY`) by as much.
   */
  private roomAlong(from: Vector3, dir: Vector3, far: number, floorY: number, thin = false): number {
    // `thin`: a line of sight rather than the camera's ball, for a start (an orbit's centre) that may be right by a
    // table's top or a body's bench, which the ball would touch at once.
    let reach = Math.min(
      wallClearance(this.game.colliders, from.x, from.z, dir.x * far, dir.z * far) * far - CAMERA_GAP,
      this.collider.clearance(from, dir, far + CAMERA_RADIUS, thin ? 0.0001 : CAMERA_RADIUS) - CAMERA_RADIUS,
    );
    const roof = CEILING_HEIGHT - BEAM_DEPTH - CAMERA_GAP;
    if (!this.game.outdoors && dir.y > 0) reach = Math.min(reach, (roof - from.y) / dir.y);
    const floor = floorY + CAMERA_GAP;
    if (dir.y < 0) reach = Math.min(reach, (from.y - floor) / -dir.y);
    return reach;
  }

  /**
   * Nothing solid may stand between `from` and the camera: if it does, the camera comes in to this side of it.
   * Returns how far from `from` it now stands, or null if it didn't have to move.
   */
  private keepInSight(from: Vector3): number | null {
    this.backDir.subVectors(this.camera.position, from);
    const span = this.backDir.length();
    if (span <= 1e-3) return null;
    this.backDir.divideScalar(span);
    const blocked = Math.min(
      this.collider.clearance(from, this.backDir, span + CAMERA_GAP, 0.0001),
      wallClearance(this.game.colliders, from.x, from.z, this.backDir.x * span, this.backDir.z * span) * span + CAMERA_GAP,
    );
    if (blocked >= span + CAMERA_GAP) return null;
    this.camera.position.copy(from).addScaledVector(this.backDir, Math.max(0, blocked - CAMERA_GAP));
    return blocked - CAMERA_GAP;
  }

  /**
   * The orbit round a scene: eased onto its framing, then turned by the mouse, out at its radius but kept out of the
   * room as the third-person camera is (roomAlong, keepInSight). In first person, from her eyes in the pose.
   */
  private placeOrbit(orbit: NonNullable<ViewMode["orbit"]>, dt: number): void {
    const { now, from, to } = orbit;
    orbit.ease = Math.min(1, orbit.ease + dt / ORBIT_EASE);
    const k = MathUtils.smoothstep(orbit.ease, 0, 1);
    now.yaw = MathUtils.lerp(from.yaw, to.yaw, k);
    now.pitch = MathUtils.lerp(from.pitch, to.pitch, k);
    now.radius = MathUtils.lerp(from.radius, to.radius, k);
    now.center.lerpVectors(from.center, to.center, k);
    now.floor = to.floor;
    this.collider.use(this.game.room, dt);
    if (this.view === "first") {
      // Out of her eyes, wherever the pose has her head: just ahead of the head bone, turned as it's turned, and the
      // mouse's look on top.
      const player = this.game.player;
      player.eyePoint(this.head);
      player.headTurn(this.headTurn);
      this.ahead.set(0, EYE_RAISE, -EYE_AHEAD).applyQuaternion(this.headTurn);
      this.camera.position.copy(this.head).add(this.ahead);
      this.camera.quaternion.copy(this.headTurn).multiply(new Quaternion().setFromEuler(new Euler(orbit.lookPitch, orbit.lookYaw, 0, "YXZ")));
      return;
    }
    const cosPitch = Math.cos(now.pitch);
    this.ahead.set(-Math.sin(now.yaw) * cosPitch, Math.sin(now.pitch), -Math.cos(now.yaw) * cosPitch);
    this.backDir.copy(this.ahead).negate();
    const reach = MathUtils.clamp(this.roomAlong(now.center, this.backDir, now.radius, now.floor, true), THIRD_NEAREST, now.radius);
    this.camera.position.copy(now.center).addScaledVector(this.backDir, reach);
    this.keepInSight(now.center);
    this.camera.lookAt(now.center);
    this.distance = THIRD_DISTANCE;
  }

  /** Around the frame's render: in first person her head is shrunk away so the camera isn't inside her hair. */
  beforeRender(): void {
    // In third person too, once a wall has brought the camera right up behind her head.
    this.headHidden = this.placing && (this.view === "first" || (this.view === "third" && this.distance < HEAD_HIDE_DISTANCE));
    // On an orbit, once it's right up at her head.
    if (this.placing && this.orbit && this.view === "third") {
      this.headHidden = this.game.player.eyePoint(this.head).distanceTo(this.camera.position) < ORBIT_HEAD_HIDE;
    }
    if (this.headHidden) this.game.player.hideHead(true);
  }

  afterRender(): void {
    if (this.headHidden) this.game.player.hideHead(false);
    this.headHidden = false;
  }

  /** Where the camera follows: over her feet at her eased eye height, without the head's stride sway. */
  private steadyEye(dt: number): void {
    const player = this.game.player;
    const feet = player.position;
    player.eyePoint(this.head);
    const height = this.head.y - feet.y;
    const heading = player.facing;
    const ahead = -(this.head.x - feet.x) * Math.sin(heading) - (this.head.z - feet.z) * Math.cos(heading);
    if (this.eyeHeight === null) {
      this.eyeHeight = height;
      this.eyeAhead = ahead;
    }
    const ease = 1 - Math.exp(-EYE_EASE_RATE * dt);
    this.eyeHeight += (height - this.eyeHeight) * ease;
    this.eyeAhead += (ahead - this.eyeAhead) * ease;
    const bob = (height - this.eyeHeight) * BOB_KEPT[this.view];
    this.eye.set(
      feet.x - Math.sin(heading) * this.eyeAhead,
      feet.y + this.eyeHeight + bob,
      feet.z - Math.cos(heading) * this.eyeAhead,
    );
  }

  /** Tells the game where the dot points, for what E uses. */
  private updateAim(): void {
    const { aim } = this;
    // First person: straight out along the dot. Third person: from her, the way the camera faces, so what's at her feet
    // counts as much as what's across the room.
    aim.flat = this.view === "third";
    this.camera.getWorldDirection(aim.dir);
    if (aim.flat) aim.origin.copy(this.game.player.position);
    else aim.origin.copy(this.camera.position);
    this.game.aim = aim;
  }

  private applyLens(): void {
    const view = this.placing ? this.view : "top";
    const fov = FOV[view] + (view === "third" ? RUN_WIDEN * this.rush + SPRINT_WIDEN * this.dash : 0);
    if (Math.abs(this.camera.fov - fov) < 0.01 && this.camera.near === NEAR[view]) return;
    this.camera.fov = fov;
    this.camera.near = NEAR[view];
    this.camera.updateProjectionMatrix();
  }
}

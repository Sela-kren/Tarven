import { MathUtils, Vector3, type Object3D } from "three";
import {
  blendScene, SCENE_JOINS, SCENE_MAN_SCALE, SCENE_POSES, TABLE_TOP, type Body as SceneBody, type Place, type ScenePose, type ScenePoseName,
} from "./sexpose";
import { addExtra, moveBody, PACE_STEPS, RHYTHMS, strokeAt, strokeRate, struck } from "./scenerhythm";
import { sceneBreath, sceneSway, type Staged } from "./stagepose";
import { toRoom, type StageAnchor, type StageKind } from "./stagespot";
import type { OrbitFocus } from "./viewmode";

/**
 * A scene played live in the room (LIVE_PLAN.md, S0/S3): her and whoever's with her, on their real models where they
 * stand, posed with the scene poses the big picture used (sexpose.ts) through the staged pose layer (stagepose.ts,
 * Body.setStaged), at an anchor found in the room (stagespot.ts), the camera on an orbit round them (viewmode.ts). The
 * rest of the tavern keeps going round them.
 *
 * It eases in (EASE_IN: she steps from where she stood into the pose, he from where he stood), holds (breathing, a
 * tremble on the edge), changes pose with a blend (SNAP, as the picture's did), and eases out (EASE_OUT) before it lets
 * go of them. Clothes are acted out on the model (her top pulled, her skirt held up), never taken away: that's the
 * game's side (game.ts), as it owns her Dresser.
 *
 * **The men's size.** The poses were made with the men drawn SCENE_MAN_SCALE (1.1) times their size, on an empty
 * stage. Played in the room, a man's model is grown to that size as the scene eases in and back as it eases out
 * (`manScale`), so every hand, hip and mouth lands where the pose was tuned; per-scene offsets would mean retuning all
 * of them. A tenth taller while he's in the pose with her reads as the pose, not as him changing. ROOM_TUNE holds the
 * few offsets the room itself needs (a real table's height).
 *
 * **For other features** (the phone camera, watchers, the room meanwhile): `game.liveScene` is this scene's `info`, or
 * null with none playing:
 *   { active, kind, scene, anchor, participants: [{ role: "her" | "lead" | "join", slot, name, root, body, guestId }] }
 * `active` is false while it's easing out. `anchor` is where it is in the room ({ x, y, z, yaw, at, top }); a
 * participant's `root` is the group stood at the anchor, its `body` the posed model (bones under it by name:
 * `${name}_Head`, `${name}_Hips`...). Read it each frame; don't keep it.
 */

/**
 * How high her bed's mattress is (a scene on it is raised to it: stagespot.ts "upstairs"). A first measure off the bed
 * model; check it against the bed (tools/posepreview/livescene.preview.ts).
 */
export const BED_TOP = 0.55;

/** Seconds to ease into the scene, out of it, and from one pose to the next. */
export const EASE_IN = 0.8;
export const EASE_OUT = 0.6;
export const SNAP = 0.5;

/** Someone in the scene, as other features see them (LiveSceneInfo). */
export interface LiveParticipant {
  role: "her" | "lead" | "join";
  /** A join's slot in the scene (SCENE_JOINS's index); null for her and the lead. */
  slot: number | null;
  name: "Female" | "Male";
  /** The group stood at the anchor: her Sibling's, a guest's Walker's. */
  root: Object3D;
  /** The model the staged pose places (its root bone object, named `name`). */
  body: Object3D;
  /** The guest it is, or null for her (or a body made up for the scene). */
  guestId: number | null;
}

export interface LiveSceneInfo {
  /** False once it's easing out. */
  active: boolean;
  kind: StageKind;
  scene: ScenePoseName;
  anchor: StageAnchor;
  participants: readonly LiveParticipant[];
}

/**
 * How fast her own build goes up a second at no pace and at full pace (the stroke's, scenerhythm.ts), to her peak at 1;
 * a rhythm's own `heat` scales it (a kiss builds slower than being taken).
 */
export const BUILD_RATE = { slow: 0.012, fast: 0.07 } as const;
/** How long her peak lasts (seconds): held deep, trembling; and where her build drops back to after it. */
export const CLIMAX_TIME = 3.2;
export const AFTER_CLIMAX = 0.3;
/** How big the stroke is at no pace and at full pace, against the rhythm's own motion. */
const STROKE_SIZE = { slow: 0.75, fast: 1.15 } as const;
/** Seconds the stroke takes to ease to a new pace, and to start once the scene is in. */
const PACE_EASE = 0.6;

/** What a scene's rhythm does this frame, for the game to answer (a sound on a beat, a word at her peak). */
export interface SceneBeat {
  /** A stroke reached its deep end this frame. */
  struck: boolean;
  /** Her peak began this frame. */
  climax: boolean;
}

/** A participant as the scene drives them. */
export interface LiveCastMember extends LiveParticipant {
  /** Holds (or with null lets go of) a staged pose on their body (Body.setStaged). */
  stage(staged: Staged | null): void;
  /** Stands their group at the anchor, turned to its yaw. */
  standAt(x: number, y: number, z: number, yaw: number): void;
  /** Poses them this frame, for a body nothing else poses (a Walker made for the scene); others are posed already. */
  tick?(dt: number): void;
  /** Where they stood in the room before the scene (feet, and heading), to step into the pose from. */
  from?: { x: number; y: number; z: number; heading: number };
}

/**
 * Per-scene offsets the room needs on top of the poses (in the scene's units; `y` is added, the rest replace), beyond
 * a real table's height. The picture had no floor to show it: on its hands and knees a body's shins and shoes go
 * through the room's floor (measured in tools/posepreview/livescene.preview.ts). Where both of them kneel, both are
 * raised together, so they still meet where the pose meets; where only one does, the pose needs retuning instead
 * (LIVE_PLAN.md).
 */
const ROOM_TUNE: Partial<Record<ScenePoseName, { her?: Partial<Place>; them?: Partial<Place> }>> = {
  doggy: { her: { y: 0.17 }, them: { y: 0.17 } },
};

/** Where a join waits when the pose has no slot for them: off to the side, watching. */
const WAITING_PLACE = (i: number): Place => ({ x: 1.0 + 0.5 * i, y: 0, z: -0.8, yaw: Math.PI / 2 + 0.4, pitch: 0, roll: 0 });

/**
 * How far back the orbit stands for a pose, against how far it needs to for all of them to fit (the picture's
 * SCENE_FILL cropped them for a tall card; in the room the whole of them, with a little of the room round them).
 */
const ORBIT_FILL = 1.05;

/** How tall a body is laid out, for framing the camera on it (scene units, before a man's scale). */
const FRAME_HEIGHT = 1.65;

export class LiveScene {
  private sceneName: ScenePoseName;
  private fromScene: ScenePose | null = null;
  private snap = SNAP;
  private time = 0;
  private weight = 0;
  private leaving = false;
  /** How worked up she is (0 to 1) and whether she's on the edge, for her breathing; a flinch fading. */
  private heat = 0.3;
  private edge = false;
  private flinch = 0;
  /** The pace the player picked (0 to 1), and the one the stroke is at, eased to it. */
  private paceWanted: number = PACE_STEPS[1];
  private paceNow = 0;
  /** How far through its strokes the scene is (cycles); 0 to 1 of how big the stroke is, faded in after easing in. */
  private phase = 0;
  private motion = 0;
  /** Her own build to her peak (0 to 1), from the strokes; seconds left of her peak; how many she's had. */
  private build = 0;
  private climaxLeft = 0;
  private peaks = 0;
  /** This frame's beat (SceneBeat). */
  private beatNow: SceneBeat = { struck: false, climax: false };

  constructor(
    readonly kind: StageKind,
    readonly anchor: StageAnchor,
    scene: ScenePoseName,
    private readonly cast: readonly LiveCastMember[],
    /** How big the men are grown for the scene (see the module's note); her size is the scene's unit. */
    private readonly manScale = SCENE_MAN_SCALE,
    private readonly stageScale = 1,
  ) {
    this.sceneName = scene;
  }

  /** The pose they're in (or going into). */
  get scene(): ScenePoseName {
    return this.sceneName;
  }

  /** Changes pose, blending from the one they're in over SNAP seconds. */
  setScene(scene: ScenePoseName): void {
    if (scene === this.sceneName) return;
    this.fromScene = this.current();
    this.sceneName = scene;
    this.snap = 0;
  }

  /** How worked up she is, 0 to 1, and whether she's on the edge (she trembles). */
  setHeat(heat: number, edge: boolean): void {
    this.heat = MathUtils.clamp(heat, 0, 1);
    this.edge = edge;
  }

  /** A jolt: a flinch through the pose. */
  jolt(): void {
    this.flinch = 1;
  }

  /** The pace the player has picked, 0 (slow) to 1 (frantic). */
  get pace(): number {
    return this.paceWanted;
  }

  /** Sets the pace, 0 to 1; the stroke eases to it. */
  setPace(pace: number): void {
    this.paceWanted = MathUtils.clamp(pace, 0, 1);
  }

  /** Steps the pace up (1) or down (-1) one of PACE_STEPS; returns its index. */
  stepPace(by: 1 | -1): number {
    const at = PACE_STEPS.reduce((best, p, i) => (Math.abs(p - this.paceWanted) < Math.abs(PACE_STEPS[best] - this.paceWanted) ? i : best), 0);
    const next = MathUtils.clamp(at + by, 0, PACE_STEPS.length - 1);
    this.paceWanted = PACE_STEPS[next];
    return next;
  }

  /** Her own build to her peak, 0 to 1. */
  get climaxBuild(): number {
    return this.build;
  }

  /** Whether she's at her peak right now, and how many she's had this scene. */
  get climaxing(): boolean {
    return this.climaxLeft > 0;
  }

  get climaxes(): number {
    return this.peaks;
  }

  /** This frame's beat: a stroke landing, her peak starting. */
  get beat(): SceneBeat {
    return this.beatNow;
  }

  /** Starts easing out; once `finished`, the game lets go of them (`release`). */
  stop(): void {
    this.leaving = true;
  }

  /** Whether it has eased all the way out. */
  get finished(): boolean {
    return this.leaving && this.weight <= 0;
  }

  /** How far in it is, 0 to 1 (eased). */
  get amount(): number {
    return MathUtils.smoothstep(this.weight, 0, 1);
  }

  get info(): LiveSceneInfo {
    return {
      active: !this.leaving,
      kind: this.kind,
      scene: this.sceneName,
      anchor: this.anchor,
      participants: this.cast.map(({ role, slot, name, root, body, guestId }) => ({ role, slot, name, root, body, guestId })),
    };
  }

  /** The pose as it stands now: partway through blending into the new one. */
  current(): ScenePose {
    const to = SCENE_POSES[this.sceneName];
    return this.fromScene ? blendScene(this.fromScene, to, MathUtils.smoothstep(this.snap / SNAP, 0, 1)) : to;
  }

  /** Each frame: eases in or out, blends the pose, and holds everyone in it at the anchor. */
  update(dt: number): void {
    this.time += dt;
    this.weight = MathUtils.clamp(this.weight + (this.leaving ? -dt / EASE_OUT : dt / EASE_IN), 0, 1);
    this.snap = Math.min(SNAP, this.snap + dt);
    if (this.snap >= SNAP) this.fromScene = null;
    this.flinch = Math.max(0, this.flinch - dt * 2.2);
    const w = this.amount;
    const rhythm = RHYTHMS[this.sceneName];
    // The stroke: faded in once they're in the pose, out as they leave it; at her peak it slows and holds deep.
    this.motion = MathUtils.clamp(this.motion + (this.leaving || w < 1 ? -dt : dt) / PACE_EASE, 0, 1);
    const peak = this.climaxLeft > 0;
    const paceTarget = peak ? 0.15 : this.paceWanted;
    this.paceNow += (paceTarget - this.paceNow) * Math.min(1, dt / PACE_EASE);
    const before = this.phase;
    this.phase += dt * strokeRate(rhythm, this.paceNow) * this.motion;
    const beat = !this.leaving && this.motion > 0.5 && struck(before, this.phase, rhythm.style);
    let climax = false;
    if (peak) {
      this.climaxLeft = Math.max(0, this.climaxLeft - dt);
      if (this.climaxLeft === 0) {
        this.build = AFTER_CLIMAX;
        this.paceWanted = PACE_STEPS[0];
      }
    } else if (this.motion > 0) {
      this.build += dt * MathUtils.lerp(BUILD_RATE.slow, BUILD_RATE.fast, this.paceNow) * (rhythm.heat ?? 1) * this.motion;
      if (this.build >= 1) {
        this.build = 1;
        this.climaxLeft = CLIMAX_TIME;
        this.peaks++;
        this.flinch = 1;
        climax = true;
      }
    }
    this.beatNow = { struck: beat, climax };
    if (beat && !peak) this.flinch = Math.max(this.flinch, 0.25 + 0.35 * this.paceNow);
    // Her peak: held deep, shuddering.
    const shudder = peak ? 0.5 + 0.5 * Math.sin(this.time * 31) : 0;
    const size = MathUtils.lerp(STROKE_SIZE.slow, STROKE_SIZE.fast, this.paceNow) * this.motion * (peak ? 0.25 : 1);
    const away = (lag = 0) => (1 - (peak ? 1 - 0.3 * shudder : strokeAt(this.phase - lag, rhythm.style))) * size;
    const heat = Math.max(this.heat, this.build);
    const edge = this.edge || peak || this.build > 0.85;
    const scene = this.current();
    const spots = SCENE_JOINS[this.sceneName] ?? [];
    const { anchor } = this;
    // Her arm or head turned to whoever's joined her at a slot.
    let herBody: SceneBody = scene.her.body;
    for (const member of this.cast) {
      const spot = member.role === "join" && member.slot !== null ? spots[member.slot] : undefined;
      if (spot?.reach) herBody = { ...herBody, ...spot.reach };
    }
    const tune = ROOM_TUNE[this.sceneName] ?? {};
    // On a real table (or the bar, or her bed) whose top isn't the picture's table's: her raised or lowered by the
    // difference, so she lies on it rather than in it or over it.
    const lift = scene.table && anchor.top !== null && anchor.kind !== "upstairs" ? (anchor.top - TABLE_TOP) / this.stageScale : 0;
    let waiting = 0;
    for (const member of this.cast) {
      member.standAt(anchor.x, anchor.y, anchor.z, anchor.yaw);
      let body: SceneBody;
      let place: Place;
      if (member.role === "her") {
        body = herBody;
        place = { ...scene.her.place, ...tune.her, y: scene.her.place.y + lift + (tune.her?.y ?? 0) };
      } else if (member.role === "lead" && scene.them) {
        body = scene.them.body;
        place = { ...scene.them.place, ...tune.them, y: scene.them.place.y + (tune.them?.y ?? 0) };
      } else {
        const spot = member.slot !== null ? spots[member.slot] : undefined;
        if (spot) {
          body = spot.body;
          place = spot.place;
        } else {
          // No place for them in this pose: they stand by and watch.
          body = SCENE_POSES.strip.them!.body;
          place = WAITING_PLACE(waiting++);
        }
      }
      const male = member.name === "Male";
      // The rhythm on top: each body moved from the pose by its share of the stroke (scenerhythm.ts).
      const motion = member.role === "her" ? rhythm.her : member.role === "lead" ? rhythm.them : spots[member.slot ?? -1] ? rhythm.joins : undefined;
      const moved = moveBody(body, place, motion, away(motion?.lag));
      const breath = member.role === "her" ? sceneBreath(this.time, heat, edge, this.flinch) : sceneBreath(this.time + 1.3, 0.3 + 0.4 * this.paceNow, false, 0);
      member.stage({
        pose: moved.body,
        place: moved.place,
        weight: w,
        extra: addExtra(breath, moved.extra),
        sway: member.role === "her" ? sceneSway(this.time, heat) : 0,
        scale: male ? this.manScale : 1,
        stageScale: this.stageScale,
        from: member.from ? this.placeOf(member.from) : place,
      });
      member.tick?.(dt);
    }
  }

  /** Lets go of everyone: their staged poses off (their roots go back to rest on their next pose). */
  release(): void {
    for (const member of this.cast) member.stage(null);
  }

  /** A spot in the room (feet and heading) in the scene's own space, as a place. */
  private placeOf(at: { x: number; y: number; z: number; heading: number }): Place {
    const { anchor } = this;
    const dx = at.x - anchor.x;
    const dz = at.z - anchor.z;
    const c = Math.cos(-anchor.yaw);
    const s = Math.sin(-anchor.yaw);
    const u = this.stageScale;
    return { x: (dx * c + dz * s) / u, y: (at.y - anchor.y) / u, z: (-dx * s + dz * c) / u, yaw: at.heading - anchor.yaw, pitch: 0, roll: 0 };
  }

  /**
   * The camera's framing for the pose (viewmode.ts orbitAround): round the middle of them from the pose's own view
   * (sexpose.ts ScenePose.view: its yaw from the picture's camera side and its pitch, turned into the room by the
   * anchor's yaw), back far enough that they fill `fov` degrees as the picture did (sceneFraming), or at the view's own
   * focus and distance for a pose the picture cropped in on.
   */
  orbitFocus(fov: number, aspect: number): OrbitFocus {
    const scene = SCENE_POSES[this.sceneName];
    const { anchor } = this;
    const u = this.stageScale;
    // Everyone's length, from their feet to their head as the pose lays them.
    const min = new Vector3(Infinity, Infinity, Infinity);
    const max = new Vector3(-Infinity, -Infinity, -Infinity);
    const spots = SCENE_JOINS[this.sceneName] ?? [];
    const placed: { place: Place; height: number }[] = [{ place: scene.her.place, height: FRAME_HEIGHT }];
    for (const member of this.cast) {
      if (member.role === "her") continue;
      const place = member.role === "lead" ? scene.them?.place : member.slot !== null ? spots[member.slot]?.place : undefined;
      if (place) placed.push({ place, height: FRAME_HEIGHT * (member.name === "Male" ? this.manScale : 1) });
    }
    const point = new Vector3();
    for (const { place, height } of placed) {
      const up = { x: -Math.sin(place.roll), y: Math.cos(place.roll) * Math.cos(place.pitch), z: Math.cos(place.roll) * Math.sin(place.pitch) };
      for (const t of [0, 0.5, 1]) {
        const x = place.x + (up.x * Math.cos(place.yaw) + up.z * Math.sin(place.yaw)) * height * t;
        const z = place.z + (-up.x * Math.sin(place.yaw) + up.z * Math.cos(place.yaw)) * height * t;
        const at = toRoom(anchor, x * u, z * u);
        point.set(at.x, anchor.y + (place.y + up.y * height * t) * u, at.z);
        min.min(point);
        max.max(point);
      }
    }
    // A shot from inside someone's eyes (its own wide lens: the picture's footjob from his) would stand the camera in
    // his head in the room: it's framed on all of them instead, from the same side.
    const view = scene.view.fov !== undefined ? { yaw: scene.view.yaw, pitch: Math.max(0.15, scene.view.pitch) } : scene.view;
    const center = view.focus
      ? (() => {
          const at = toRoom(anchor, view.focus[0] * u, view.focus[2] * u);
          return new Vector3(at.x, anchor.y + view.focus[1] * u, at.z);
        })()
      : min.clone().add(max).multiplyScalar(0.5);
    const half = MathUtils.degToRad(fov) / 2;
    const across = Math.min(half, Math.atan(Math.tan(half) * aspect));
    const size = max.clone().sub(min).length() / 2 + 0.25;
    const radius = view.distance !== undefined ? view.distance * u : (size / Math.sin(across)) * ORBIT_FILL * (view.zoom ?? 1);
    // The floor under them: the room's, even on her bed.
    const floor = anchor.kind === "upstairs" && anchor.top !== null ? anchor.y - anchor.top : anchor.y;
    return { center, yaw: view.yaw + anchor.yaw, pitch: -view.pitch, radius, floor };
  }
}

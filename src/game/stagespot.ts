import type { Rect, Vec2 } from "./collision";
import type { Place, ScenePose } from "./sexpose";

/**
 * Where in the room a scene plays (LIVE_PLAN.md, S2): its anchor, a point on the floor and a yaw, which the scene's
 * own space (sexpose.ts: her feet at the middle, y up, the picture's camera on +z) is laid over. The bodies' places in
 * the scene are then where they stand in the room. Pure: the room is passed in as rectangles on the floor plan (the
 * game's colliders, its tables, the bar's counter, her bed), so it can be tested.
 *
 * - **floor**: built round where she's standing and the way she faces, so she doesn't jump; slid (and turned) to the
 *   nearest place both bodies fit if the room's in the way.
 * - **table**: at the nearest real table, the scene's table (its open end, where he stands) laid over one of the real
 *   one's ends (or, failing those, its sides), whichever is clear.
 * - **bar**: against the customers' side of the bar counter, along it to the nearest clear spot.
 * - **wall**: her back (or front) to the nearest wall, where the scene's own wall or post stood.
 * - **upstairs**: on her bed, along it, raised to its top.
 */
export type StageKind = "floor" | "table" | "bar" | "wall" | "upstairs";

/** A circle on the floor plan, metres. */
export interface Circle {
  x: number;
  z: number;
  r: number;
}

/** A scene's place in the room: its middle on the floor (raised by `y`), and its turn (0: the scene's -z is -Z). */
export interface StageAnchor {
  kind: StageKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** What it's at: the table's name, "Bar", "Wall", "Bed", or null out on the floor. */
  at: string | null;
  /** The top of what she's on (a table, the bar, her bed), metres, or null on the floor. */
  top: number | null;
}

/** A real table in the room: its rectangle on the floor plan and how high its top is. */
export interface StageTable {
  name: string;
  rect: Rect;
  top: number;
}

/** The room as the anchor finder sees it. */
export interface StageRoom {
  /** Everything in the way: walls, furniture (tables included), the bar. */
  colliders: readonly Rect[];
  tables: readonly StageTable[];
  /** The bar's counter, and the way out from its customers' side (a unit vector on the floor). */
  bar: { rect: Rect; front: Vec2; top: number } | null;
  /** Her bed, and how high its mattress is. */
  bed: { rect: Rect; top: number } | null;
}

/** What a scene needs of its spot, in the scene's own space (stageNeeds). */
export interface StageNeeds {
  /** Where the bodies take up the floor (and anything up to a table's height). */
  feet: readonly Circle[];
  /** Her own place, so a floor scene builds round her. */
  her: { x: number; z: number; yaw: number };
  /** The scene's table, if it has one: its middle, length (along x) and width. */
  table?: { x: number; z: number; length: number; width: number };
  /** The face of the wall or post the scene has her against, along x (it's on the -x side). */
  wallX?: number;
}

/** How tall a body is laid out, for its footprint, in the scene's units. */
const BODY_LENGTH = 1.6;
/** How wide a body is on the floor, as a circle round each point down its length. */
const BODY_RADIUS = 0.2;
/** Points of a body higher than this are over the furniture (on the table, up on the bar), not in its way. */
const OVER_FURNITURE = 1.2;
/** How far a spot may slide from where it was wanted, and in what steps. */
const SLIDE_MAX = 1.5;
const SLIDE_STEP = 0.15;
/** How far a scene at a table's edge, a wall or the bar may slide along it. */
const EDGE_SLIDE = 0.6;

/** A point in the scene's space turned by `yaw` (three.js's rotation about y). */
function turn(x: number, z: number, yaw: number): Vec2 {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: x * c + z * s, z: -x * s + z * c };
}

/** Where a point of the scene (its x and z) is in the room, at an anchor. */
export function toRoom(anchor: Pick<StageAnchor, "x" | "z" | "yaw">, x: number, z: number): Vec2 {
  const p = turn(x, z, anchor.yaw);
  return { x: anchor.x + p.x, z: anchor.z + p.z };
}

/** The yaw that turns the scene's +x to point along `dir` in the room. */
function yawAlong(dir: Vec2): number {
  return Math.atan2(-dir.z, dir.x);
}

/**
 * A body's footprint: circles down its length from its feet (its place) to its head, as it's laid (stood, knelt,
 * lain on its back or front), leaving out what's higher than a table. A kneeling body takes its knees' room too.
 */
export function bodyFootprint(place: Place, drop = 0): Circle[] {
  // Its up, turned as the root is (rotation order YXZ: roll, then pitch, then yaw).
  const { pitch: p, roll: r, yaw } = place;
  const local = { x: -Math.sin(r), y: Math.cos(r) * Math.cos(p), z: Math.cos(r) * Math.sin(p) };
  const flat = turn(local.x, local.z, yaw);
  const out: Circle[] = [];
  for (const t of [0, 1 / 3, 2 / 3, 1]) {
    const y = place.y + local.y * BODY_LENGTH * t;
    if (y > OVER_FURNITURE) continue;
    const spot = { x: place.x + flat.x * BODY_LENGTH * t, z: place.z + flat.z * BODY_LENGTH * t, r: BODY_RADIUS };
    // Stood up, its length is all over the one spot.
    const last = out[out.length - 1];
    if (last && Math.hypot(spot.x - last.x, spot.z - last.z) < BODY_RADIUS / 2) continue;
    out.push(spot);
  }
  if (drop > 0.3 && place.y < 0.3) {
    // Knees out in front, the way it faces (-z turned by its yaw).
    const ahead = turn(0, -0.3, yaw);
    out.push({ x: place.x + ahead.x, z: place.z + ahead.z, r: BODY_RADIUS });
  }
  return out;
}

/**
 * What a scene pose needs of its spot: both bodies' footprints (and those of anyone joined in at its slots, `joins`:
 * sexpose.ts SCENE_JOINS), her place, its table or wall.
 */
export function stageNeeds(scene: ScenePose, joins: readonly { place: Place; body: { drop: number } }[] = []): StageNeeds {
  const feet = [
    ...bodyFootprint(scene.her.place, scene.her.body.drop),
    ...(scene.them ? bodyFootprint(scene.them.place, scene.them.body.drop) : []),
    ...joins.flatMap((j) => bodyFootprint(j.place, j.body.drop)),
  ];
  const needs: StageNeeds = { feet, her: { x: scene.her.place.x, z: scene.her.place.z, yaw: scene.her.place.yaw } };
  if (scene.table) needs.table = { x: scene.table.x, z: scene.table.z, length: scene.table.length, width: scene.table.width };
  // A wall, or a post she's against (a wall does for it in the room): its face nearest the middle.
  const wall = scene.props?.find((p) => p.kind === "wall" || p.kind === "post");
  if (wall) needs.wallX = wall.x + wall.length / 2;
  return needs;
}

/** How far a point is from a rectangle (0 inside it). */
function gap(x: number, z: number, r: Rect): number {
  return Math.hypot(x - Math.min(Math.max(x, r.minX), r.maxX), z - Math.min(Math.max(z, r.minZ), r.maxZ));
}

/** Whether every footprint circle, at the anchor, is clear of the room (but for what the scene is on or against). */
export function feetClear(anchor: Pick<StageAnchor, "x" | "z" | "yaw">, feet: readonly Circle[], colliders: readonly Rect[], ignore: readonly Rect[] = []): boolean {
  return feet.every((c) => {
    const p = toRoom(anchor, c.x, c.z);
    return colliders.every((rect) => ignore.includes(rect) || gap(p.x, p.z, rect) >= c.r);
  });
}

/** A wall among the colliders: long and thin (as closeview.ts isWall). */
function wallLike(rect: Rect): boolean {
  const w = rect.maxX - rect.minX;
  const d = rect.maxZ - rect.minZ;
  return Math.min(w, d) <= 0.5 && Math.max(w, d) >= 0.8;
}

/** One edge of a rectangle: its middle, the way out from it, and which way it runs and how long it is. */
interface Edge {
  mid: Vec2;
  out: Vec2;
  along: Vec2;
  length: number;
}

function edges(r: Rect): Edge[] {
  const cx = (r.minX + r.maxX) / 2;
  const cz = (r.minZ + r.maxZ) / 2;
  const w = r.maxX - r.minX;
  const d = r.maxZ - r.minZ;
  return [
    { mid: { x: r.maxX, z: cz }, out: { x: 1, z: 0 }, along: { x: 0, z: 1 }, length: d },
    { mid: { x: r.minX, z: cz }, out: { x: -1, z: 0 }, along: { x: 0, z: 1 }, length: d },
    { mid: { x: cx, z: r.maxZ }, out: { x: 0, z: 1 }, along: { x: 1, z: 0 }, length: w },
    { mid: { x: cx, z: r.minZ }, out: { x: 0, z: -1 }, along: { x: 1, z: 0 }, length: w },
  ];
}

/** Slides along an edge, nearest the middle first: 0, then a step either way, out to `max`. */
function slides(max: number): number[] {
  const out = [0];
  for (let s = SLIDE_STEP; s <= max + 1e-9; s += SLIDE_STEP) out.push(s, -s);
  return out;
}

/**
 * Stands a scene with a fixed point (`stage`, in its own space: the open end of its table, the face of its wall) on a
 * point of the room's `edge`, its +x pointing out from it, slid along the edge as far as `slide` to find room.
 */
function onEdge(
  kind: StageKind, edge: Edge, stage: Vec2, needs: StageNeeds, colliders: readonly Rect[], ignore: readonly Rect[], slide: number, at: string, top: number | null,
  near: Vec2,
): StageAnchor | null {
  const yaw = yawAlong(edge.out);
  const offsets = slides(slide).sort((a, b) => {
    // Nearest her first, along the edge.
    const da = Math.hypot(edge.mid.x + edge.along.x * a - near.x, edge.mid.z + edge.along.z * a - near.z);
    const db = Math.hypot(edge.mid.x + edge.along.x * b - near.x, edge.mid.z + edge.along.z * b - near.z);
    return da - db;
  });
  for (const s of offsets) {
    const point = { x: edge.mid.x + edge.along.x * s, z: edge.mid.z + edge.along.z * s };
    const shift = turn(stage.x, stage.z, yaw);
    const anchor = { kind, x: point.x - shift.x, y: 0, z: point.z - shift.z, yaw, at, top };
    if (feetClear(anchor, needs.feet, colliders, ignore)) return anchor;
  }
  return null;
}

/**
 * Finds a scene's anchor, or null if there's nowhere it fits. `her` is where she stands and the way she faces (her
 * heading, player.ts: 0 faces -Z).
 */
export function findStageSpot(kind: StageKind, her: { x: number; z: number; facing: number }, room: StageRoom, needs: StageNeeds): StageAnchor | null {
  const near = { x: her.x, z: her.z };
  const byDistance = <T>(items: readonly T[], rect: (item: T) => Rect) =>
    [...items].sort((a, b) => gap(her.x, her.z, rect(a)) - gap(her.x, her.z, rect(b)));

  if (kind === "table") {
    const table = needs.table ?? { x: -0.5, z: 0, length: 1, width: 0.75 };
    // Its open end, where he stands: the stage's table's +x end.
    const stage = { x: table.x + table.length / 2, z: table.z };
    for (const t of byDistance(room.tables, (t) => t.rect)) {
      // The table's ends first (she lies along it), the end nearest her first, then its long sides; on each, sliding
      // no further than its length.
      const toHer = (e: Edge) => Math.hypot(e.mid.x - her.x, e.mid.z - her.z);
      const sides = edges(t.rect).sort((a, b) => a.length - b.length || toHer(a) - toHer(b));
      for (const edge of sides) {
        const slide = Math.max(0, (edge.length - table.width) / 2);
        const anchor = onEdge("table", edge, stage, needs, room.colliders, [t.rect], Math.min(slide, EDGE_SLIDE), t.name, t.top, near);
        if (anchor) return anchor;
      }
    }
    return null;
  }

  if (kind === "bar") {
    const bar = room.bar;
    if (!bar) return null;
    const edge = edges(bar.rect).find((e) => e.out.x === Math.sign(bar.front.x) && e.out.z === Math.sign(bar.front.z));
    if (!edge) return null;
    // Her back (or front) to the counter: the scene's table end if it has one, else just in front of its middle.
    const stage = needs.table ? { x: needs.table.x + needs.table.length / 2, z: needs.table.z } : { x: -0.45, z: 0 };
    return onEdge("bar", edge, stage, needs, room.colliders, [bar.rect], edge.length / 2, "Bar", bar.top, near);
  }

  if (kind === "wall") {
    const stage = { x: needs.wallX ?? -0.5, z: 0 };
    for (const wall of byDistance(room.colliders.filter(wallLike), (r) => r)) {
      // The face of it on her side.
      const facing = edges(wall)
        .filter((e) => e.length >= 0.8)
        .sort((a, b) => Math.hypot(a.mid.x - her.x, a.mid.z - her.z) - Math.hypot(b.mid.x - her.x, b.mid.z - her.z))[0];
      if (!facing) continue;
      // Nearest her along it.
      const toHer = (her.x - facing.mid.x) * facing.along.x + (her.z - facing.mid.z) * facing.along.z;
      const half = facing.length / 2;
      const along = Math.max(-half, Math.min(half, toHer));
      const edge = { ...facing, mid: { x: facing.mid.x + facing.along.x * along, z: facing.mid.z + facing.along.z * along } };
      const anchor = onEdge("wall", edge, stage, needs, room.colliders, [wall], Math.min(EDGE_SLIDE * 2, half), "Wall", null, near);
      if (anchor) return anchor;
    }
    return null;
  }

  if (kind === "upstairs") {
    const bed = room.bed;
    if (!bed) return null;
    const r = bed.rect;
    const w = r.maxX - r.minX;
    const d = r.maxZ - r.minZ;
    // Along the bed's length, its middle; the whole scene raised onto the mattress.
    const yaw = yawAlong(w >= d ? { x: 1, z: 0 } : { x: 0, z: 1 });
    return { kind, x: (r.minX + r.maxX) / 2, y: bed.top, z: (r.minZ + r.maxZ) / 2, yaw, at: "Bed", top: bed.top };
  }

  // Out on the floor: round where she stands, turned so she faces as she does now; then the nearest spot both fit,
  // turning the scene a little first, then sliding it.
  const base = her.facing - needs.her.yaw;
  const turns = [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2, (3 * Math.PI) / 4, (-3 * Math.PI) / 4, Math.PI];
  const tries: { x: number; z: number; yaw: number; cost: number }[] = [];
  for (const t of turns) {
    const yaw = base + t;
    const shift = turn(needs.her.x, needs.her.z, yaw);
    const ox = her.x - shift.x;
    const oz = her.z - shift.z;
    for (let r = 0; r <= SLIDE_MAX + 1e-9; r += SLIDE_STEP) {
      const steps = r === 0 ? 1 : 16;
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        tries.push({ x: ox + Math.cos(a) * r, z: oz + Math.sin(a) * r, yaw, cost: r + Math.abs(t) * 0.25 });
      }
    }
  }
  tries.sort((a, b) => a.cost - b.cost);
  for (const t of tries) {
    if (feetClear(t, needs.feet, room.colliders)) return { kind: "floor", x: t.x, y: 0, z: t.z, yaw: t.yaw, at: null, top: null };
  }
  return null;
}

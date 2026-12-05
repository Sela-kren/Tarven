/**
 * The tavern's front door as a real doorway (2026-12-04: the game is played live, with no fades between the tavern
 * and the town). The high street (street.ts) stands right outside the taproom's north wall, lined up so its tavern's
 * front is that wall and its door is this doorway: she walks out of the door and is in her yard, and back in.
 *
 * Which side of the doorway she's on decides `Game.outdoors` (the town's talk, its prompts, what's heard); near the
 * doorway both sides' walls count, so walking through it and the camera trailing her through it never meet a wall
 * that isn't there or miss one that is. Everything here that can be tested without a scene is.
 */
import { Box3, type Camera, Frustum, type Material, Matrix4, Mesh, type Object3D, Vector3 } from "three";
import type { Rect, Vec2 } from "./collision";
import { box, Piece } from "./furnishings";
import { LOT_BOUNDS, OUTER_WALL } from "./house";

/**
 * The front doorway in the taproom's north wall (world.glb's Wall_N; the door's leaf is world.glb's Door): its middle
 * across, the opening's sides and height, and the wall's outer (street) and inner (room) faces.
 */
export const FRONT_DOOR = { x: -1.5, minX: -2.15, maxX: -0.85, height: 2.25, outerZ: -5.4, innerZ: -5.0 } as const;

/**
 * The taproom's window in the same wall, west of the door (world.glb's Window, tools/blender/build_taproom.py): its
 * glass, across and up. Real glass since 2026-12-04: the wall and the street's tavern front are cut through here
 * (openFrontDoorway, street.ts), and the street outside shows through it.
 */
export const FRONT_WINDOW = { minX: -5.2, maxX: -4.0, minY: 1.0, maxY: 2.5 } as const;

/**
 * The ground the house can ever stand on (house.ts LOT_BOUNDS, with its outer walls), from the front wall's outer face
 * back. The street keeps all of it clear, and its tavern is built round all of it, so whatever she builds on later
 * is inside.
 */
export const HOUSE_FOOTPRINT: Rect = {
  minX: LOT_BOUNDS.minX - OUTER_WALL,
  maxX: LOT_BOUNDS.maxX + OUTER_WALL,
  minZ: FRONT_DOOR.outerZ,
  maxZ: LOT_BOUNDS.maxZ + OUTER_WALL,
};

/** The doorway's gap in the wall, blocked while the door is shut or she may not go out. */
export const FRONT_DOOR_BLOCK: Rect = { minX: FRONT_DOOR.minX, maxX: FRONT_DOOR.maxX, minZ: FRONT_DOOR.outerZ, maxZ: FRONT_DOOR.innerZ };

/** The line she crosses: the middle of the wall. */
export const THRESHOLD_Z = (FRONT_DOOR.outerZ + FRONT_DOOR.innerZ) / 2;
/**
 * How far past the line she has to step before she counts as through, metres. Standing in the doorway (it's
 * 0.4 m deep) she stays on the side she came from, so a sway on the spot never flips her in and out.
 */
export const THRESHOLD_MARGIN = 0.15;
/** Within this of the doorway's middle both sides' walls count; she has to get this far away again to drop one. */
export const DOOR_NEAR = 5;
export const DOOR_FAR = 6.5;

export type Side = "inside" | "outside";
/** Which walls count: the room's, the street's, or both (near the doorway). */
export type Zone = "inside" | "door" | "outside";

/** Which side of the front wall she's on, standing `z` deep: the side she was on until she's clearly past the line. */
export function sideOf(z: number, was: Side): Side {
  if (z < THRESHOLD_Z - THRESHOLD_MARGIN) return "outside";
  if (z > THRESHOLD_Z + THRESHOLD_MARGIN) return "inside";
  return was;
}

/**
 * Which walls count where she stands: both near the doorway, her own side's otherwise. `was` is the last answer
 * (null if something else has set the walls since), so the edge of "near" doesn't flicker either.
 */
export function zoneOf(at: Vec2, side: Side, was: Zone | null): Zone {
  const distance = Math.hypot(at.x - FRONT_DOOR.x, at.z - THRESHOLD_Z);
  return distance < (was === "door" ? DOOR_FAR : DOOR_NEAR) ? "door" : side;
}

/** What's left of `rect` with `hole` cut out of it: none, itself, or up to four pieces. */
export function subtractRect(rect: Rect, hole: Rect): Rect[] {
  const overlaps = rect.minX < hole.maxX && rect.maxX > hole.minX && rect.minZ < hole.maxZ && rect.maxZ > hole.minZ;
  if (!overlaps) return [rect];
  const pieces: Rect[] = [];
  // The strips north and south of the hole, full width; then west and east of it, between those.
  if (rect.minZ < hole.minZ) pieces.push({ ...rect, maxZ: hole.minZ });
  if (rect.maxZ > hole.maxZ) pieces.push({ ...rect, minZ: hole.maxZ });
  const minZ = Math.max(rect.minZ, hole.minZ);
  const maxZ = Math.min(rect.maxZ, hole.maxZ);
  if (rect.minX < hole.minX) pieces.push({ minX: rect.minX, maxX: hole.minX, minZ, maxZ });
  if (rect.maxX > hole.maxX) pieces.push({ minX: hole.maxX, maxX: rect.maxX, minZ, maxZ });
  return pieces;
}

/** Every rectangle with `hole` cut out of it. */
export function clipOut(rects: readonly Rect[], hole: Rect): Rect[] {
  return rects.flatMap((rect) => subtractRect(rect, hole));
}

/**
 * Cuts the front doorway through the taproom's north wall, which world.glb has solid (until 2026-12-04 a dark panel
 * behind the door stood in for the hole, and the street was a fade away). The wall comes back as two pieces either
 * side of the opening, the stone over it, and a step in it, in the wall's own material. The window's hole is cut
 * too (FRONT_WINDOW): the west piece is built round it, and still blocks as one piece, as the whole wall did.
 */
export function openFrontDoorway(root: Object3D): void {
  const wall = root.getObjectByName("Wall_N");
  if (!(wall instanceof Mesh)) throw new Error('world.glb is missing the front wall "Wall_N"');
  // The door leaf swings (game.ts hangs it on a hinge), and the game blocks the doorway itself while it's shut
  // (FRONT_DOOR_BLOCK). Its own collider from Blender would be a box across the doorway, there even with the door
  // wide open: she couldn't walk out (found 2026-12-04).
  const leaf = root.getObjectByName("Door");
  if (leaf) delete leaf.userData.collide;
  root.updateMatrixWorld(true);
  const { min, max } = new Box3().setFromObject(wall);
  const material = wall.material as Material;
  wall.removeFromParent();
  const stone = { tile: 0.5 };
  const { minX, maxX, height } = FRONT_DOOR;
  const w = FRONT_WINDOW;
  new Piece("Wall_N_West", true)
    .add(box([min.x, 0, min.z], [w.minX, max.y, max.z], stone), material)
    .add(box([w.minX, 0, min.z], [w.maxX, w.minY, max.z], stone), material)
    .add(box([w.minX, w.maxY, min.z], [w.maxX, max.y, max.z], stone), material)
    .add(box([w.maxX, 0, min.z], [minX, max.y, max.z], stone), material)
    .into(root);
  new Piece("Wall_N_East", true).add(box([maxX, 0, min.z], [max.x, max.y, max.z], stone), material).into(root);
  new Piece("Front_Lintel").add(box([minX, height, min.z], [maxX, max.y, max.z], stone), material).into(root);
  // The floor through the wall, so the ground outside doesn't show in the doorway.
  new Piece("Front_Step").add(box([minX, -0.2, min.z], [maxX, 0, max.z], stone), material).into(root);
}

/**
 * The glass in the street front, as boxes a little bigger than it: the window, and the doorway (the door's glass panel
 * when it's shut, the way out when it's open). A little bigger, so the street is drawn a moment before the glass turns
 * into view rather than a frame after.
 */
const STREET_GLASS_MARGIN = 0.6;
const STREET_GLASS: readonly Box3[] = [
  { minX: FRONT_WINDOW.minX, maxX: FRONT_WINDOW.maxX, minY: FRONT_WINDOW.minY, maxY: FRONT_WINDOW.maxY },
  { minX: FRONT_DOOR.minX, maxX: FRONT_DOOR.maxX, minY: 0, maxY: FRONT_DOOR.height },
].map((g) => new Box3(
  new Vector3(g.minX - STREET_GLASS_MARGIN, g.minY - STREET_GLASS_MARGIN, FRONT_DOOR.outerZ),
  new Vector3(g.maxX + STREET_GLASS_MARGIN, g.maxY + STREET_GLASS_MARGIN, FRONT_DOOR.innerZ),
));

/** The taproom, inside its walls: from in here the street front's glass faces the camera. */
export const TAPROOM_INSIDE = { minX: -7, maxX: 7, minZ: FRONT_DOOR.innerZ, maxZ: 5 } as const;

const frustum = new Frustum();
const viewProjection = new Matrix4();

/**
 * Whether the street can be seen through the street front's glass from where the camera stands: it's in the taproom
 * and the window or the door is in its view. From anywhere else (her bedroom, the stair hall, upstairs, the yard) the
 * walls are between, so the street isn't drawn for it. The camera's matrices are the last frame's, which is why the
 * glass is looked for with a margin.
 */
export function streetSeenThroughGlass(camera: Camera): boolean {
  const { x, z } = camera.position;
  const room = TAPROOM_INSIDE;
  if (x < room.minX || x > room.maxX || z < room.minZ || z > room.maxZ) return false;
  camera.updateMatrixWorld();
  viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(viewProjection);
  return STREET_GLASS.some((glass) => frustum.intersectsBox(glass));
}

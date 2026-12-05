import { Box3, Group, Material, Mesh, Object3D, Vector3 } from "three";
import type { Rect } from "./collision";
import { box } from "./furnishings";
import { HOUSE_FOOTPRINT } from "./threshold";

/**
 * What the rooms need when the camera is down at her level (viewmode.ts, third and first person) and the top-down view
 * would rather not have: a ceiling over every room (painted plaster and dark beams, as the pub's), and the
 * south walls built up to full height, which the top-down view keeps cut down to a sill so it can see in.
 * All of it is hidden in the top-down view and out of doors, except by the front door (holdCloseView): through the
 * open doorway the street sees into the taproom, ceiling and all.
 */

/** The rooms' walls are this tall; the ceiling sits on them. */
export const CEILING_HEIGHT = 3.2;
const CEILING_THICKNESS = 0.12;
/** Beams across the ceiling, running east-west, this far apart and this deep. */
const BEAM_SPACING = 2.4;
export const BEAM_DEPTH = 0.22;
const BEAM_WIDTH = 0.2;
/** A wall lower than this is a sill wall cut down for the top-down view. */
const SILL_TALLEST = 1;
const STONE_TILE = 0.5;
/** How far past the upper floor's walls its ceiling reaches, metres. */
const CEILING_MARGIN = 0.5;
/** Anything standing this far east of the house's ground is on the upper floor (upstairs.ts, far off east). */
const UPSTAIRS_PAST = 5;

/** Everything shown only in the close views; the house's own upper walls join as the plan is rebuilt (houseview.ts). */
const parts = new Set<Object3D>();
let shown = false;
/** Shown whatever the view asks: she's out by the front door, seeing in. */
let held = false;
/** The ceiling and upper walls, once built (buildCloseShell). */
let builtShell: Group | null = null;

/** Adds something that shows only in the close views. */
export function addCloseViewPart(part: Object3D): void {
  part.visible = shown || held;
  parts.add(part);
}

export function removeCloseViewPart(part: Object3D): void {
  parts.delete(part);
}

/** Whether the close views' ceiling and full-height walls are up (third and first person indoors). */
export function closeViewShown(): boolean {
  return shown;
}

/** Shows or hides the ceiling and the full-height walls. */
export function showCloseView(on: boolean): void {
  if (on === shown) return;
  shown = on;
  for (const part of parts) part.visible = shown || held;
}

/**
 * Keeps the ceiling and the full-height walls shown however the view is set: while she's outside by the front door,
 * where the doorway shows the taproom (threshold.ts). Without them the street would see the sky through its roof.
 */
export function holdCloseView(on: boolean): void {
  if (on === held) return;
  held = on;
  for (const part of parts) part.visible = shown || held;
}

/** The ceiling and upper walls (buildCloseShell), for the camera to keep under by the front door; null until built. */
export function closeShell(): Object3D | null {
  return builtShell;
}

/** The upper part of a sill wall, from its top up to the ceiling. */
export function upperWall(rect: Rect, from: number, material: Material, tile = STONE_TILE): Mesh {
  const mesh = new Mesh(box([rect.minX, from, rect.minZ], [rect.maxX, CEILING_HEIGHT, rect.maxZ], { tile }), material);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Builds the ceiling over the whole building and the upper parts of its sill walls. Call before setupWorld merges the
 * room's meshes, while the walls still have their names; add the result to the scene afterwards.
 */
export function buildCloseShell(root: Object3D): Group {
  const shell = new Group();
  shell.name = "CloseViewShell";
  root.updateMatrixWorld(true);
  const bounds = new Box3();
  const size = new Vector3();

  // The cut-down walls: named ..._Wall_S or ..._Front_W/E, and low.
  root.traverse((object) => {
    if (!/Wall|_Front_/.test(object.name) || !(object.children.length > 0 || object instanceof Mesh)) return;
    if (object.parent && /Wall|_Front_/.test(object.parent.name)) return;
    bounds.setFromObject(object);
    if (bounds.isEmpty()) return;
    bounds.getSize(size);
    if (bounds.max.y > SILL_TALLEST || bounds.min.y < -0.1) return;
    let material: Material | null = null;
    object.traverse((child) => {
      if (!material && child instanceof Mesh) material = child.material as Material;
    });
    if (!material) return;
    shell.add(upperWall(
      { minX: bounds.min.x, maxX: bounds.max.x, minZ: bounds.min.z, maxZ: bounds.max.z },
      bounds.max.y,
      material,
    ));
  });

  // The ceiling over all the ground the house can ever cover, so the rooms she builds on later have one too
  // (houseview.ts), and no further: past the front wall is the street, and the street's tavern is built round
  // exactly this (street.ts). The upper floor, far off east, gets its own over its walls.
  const upstairs = new Box3();
  const piece = new Box3();
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    piece.setFromObject(object);
    if (!piece.isEmpty() && piece.min.x > HOUSE_FOOTPRINT.maxX + UPSTAIRS_PAST) upstairs.union(piece);
  });
  const ceilings: Rect[] = [HOUSE_FOOTPRINT];
  if (!upstairs.isEmpty()) {
    const { min, max } = upstairs.expandByVector(new Vector3(CEILING_MARGIN, 0, CEILING_MARGIN));
    ceilings.push({ minX: min.x, maxX: max.x, minZ: min.z, maxZ: max.z });
  }
  // Since the taproom became a modern pub (2026-12-04) the rest of the building is too: painted plaster between dark
  // oak beams, the pub's own (world.glb's TP_ceiling and TP_beam), else the old planks and beams.
  const planks = findMaterial(root, "TP_ceiling") ?? findMaterial(root, "T_floor");
  const wood = findMaterial(root, "TP_beam") ?? findMaterial(root, "T_wood") ?? planks;
  for (const { minX, maxX, minZ, maxZ } of planks ? ceilings : []) {
    const ceiling = new Mesh(
      box([minX, CEILING_HEIGHT, minZ], [maxX, CEILING_HEIGHT + CEILING_THICKNESS, maxZ], { tile: STONE_TILE }),
      planks!,
    );
    ceiling.receiveShadow = true;
    shell.add(ceiling);
    if (!wood) continue;
    for (let z = minZ + BEAM_SPACING / 2; z < maxZ; z += BEAM_SPACING) {
      const beam = new Mesh(box([minX, CEILING_HEIGHT - BEAM_DEPTH, z - BEAM_WIDTH / 2], [maxX, CEILING_HEIGHT, z + BEAM_WIDTH / 2]), wood);
      beam.receiveShadow = true;
      shell.add(beam);
    }
  }
  shell.traverse((object) => (object.castShadow = false));
  addCloseViewPart(shell);
  builtShell = shell;
  return shell;
}

/** A wall, among the colliders: long and thin. Tables, barrels and the like aren't. */
export function isWall(rect: Rect): boolean {
  const w = rect.maxX - rect.minX;
  const d = rect.maxZ - rect.minZ;
  return Math.min(w, d) <= 0.5 && Math.max(w, d) >= 0.8;
}

function findMaterial(root: Object3D, name: string): Material | null {
  let found: Material | null = null;
  root.traverse((object) => {
    if (found || !(object instanceof Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    found = materials.find((material: Material) => material.name === name) ?? null;
  });
  return found;
}

/**
 * How far along the ground from (x, z) towards (x + dx, z + dz) the camera can go before a wall, as a fraction 0 to 1.
 * Walls are the long thin colliders; tables, barrels and the like don't stop it.
 */
export function wallClearance(colliders: readonly Rect[], x: number, z: number, dx: number, dz: number): number {
  let nearest = 1;
  for (const rect of colliders) {
    if (!isWall(rect)) continue;
    // Slab test of the segment against the rectangle.
    let t0 = 0;
    let t1 = nearest;
    for (const [p, v, lo, hi] of [[x, dx, rect.minX, rect.maxX], [z, dz, rect.minZ, rect.maxZ]] as const) {
      if (Math.abs(v) < 1e-9) {
        if (p < lo || p > hi) t0 = Infinity;
        continue;
      }
      let a = (lo - p) / v;
      let b = (hi - p) / v;
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a);
      t1 = Math.min(t1, b);
    }
    // Starting inside a wall (she's brushing it) doesn't count.
    if (t0 <= t1 && t0 > 0 && t0 < nearest) nearest = t0;
  }
  return nearest;
}

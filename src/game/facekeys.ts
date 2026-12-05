/**
 * Her face's shape keys, as the game plays them: morph targets on her face's meshes. They're sculpted in Blender
 * (art/female_face_keys.blend: "Brow_angry", "Eye_tired", "Mouth_panting", "Blink"...; see face.ts FACE_KEY_NAMES) and
 * written out by tools/blender/tarven_bridge/face_keys_out.py to public/models/female_face.json, next to her model.
 *
 * The file holds, for each Blender object of her face, only the points the keys move: where each sits at rest (in the
 * object's own space, turned Y-up as the GLB has it) and, per key, how far each of them moves. The game finds those
 * points on the GLB's meshes by where they sit (a point split at a seam in the GLB is found once per copy, and both move
 * together), so the file doesn't depend on the order the exporter wrote the GLB's points in.
 */
import { BufferAttribute, type Mesh } from "three";

/** How many rest points a key object has. */
export function restCount(entry: FaceKeyObject): number {
  return floats(entry.rest).length / 3;
}

/** One Blender object's keys: its moved points at rest (x, y, z each) and, per key, which of them move and how far. */
export interface FaceKeyObject {
  rest: string;
  keys: Record<string, { points: string; deltas: string }>;
  /**
   * (Version 2, 2026-12-05) Its points that share a spot with another (twins: down the middle of the inside of her
   * mouth its upper and lower halves meet; her lash lines' little spikes start on the lines), each with where its
   * neighbours sit: point `points[k]`'s are `near[first[k]..first[k + 1])` (x, y, z each). Finding points by where they
   * sit can't tell twins apart, and one twin's move on both had dragged a dark bar across her front teeth.
   */
  twins?: { points: string; first: string; near: string };
}
export interface FaceKeysFile {
  /** 1, or 2 with `twins` (a version 1 file loads as before). */
  version: 1 | 2;
  /** Every key the file is for, moving anything or not yet (a key not sculpted yet moves nothing). */
  names?: string[];
  objects: Record<string, FaceKeyObject>;
}

/** The loaded keys, by body ("Female"); null until loaded, or when there's no file. */
const loaded = new Map<string, FaceKeysFile>();

export function setFaceKeys(body: string, file: FaceKeysFile | null): void {
  if (file) loaded.set(body, file);
  else loaded.delete(body);
}

export function faceKeysOf(body: string): FaceKeysFile | null {
  return loaded.get(body) ?? null;
}

/** Fetches a body's face keys (models/<body>_face.json); the game runs without them, her face then still. */
export async function loadFaceKeys(base: string, body: string, file = body.toLowerCase()): Promise<void> {
  try {
    const response = await fetch(`${base}models/${file}_face.json`, { cache: "no-store" });
    if (!response.ok) return;
    setFaceKeys(body, (await response.json()) as FaceKeysFile);
  } catch {
    // No keys: her face stays at rest.
  }
}

export function bytes(text: string): Uint8Array {
  if (typeof atob === "function") {
    const raw = atob(text);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }
  // Node (the bridge server, tests).
  const g = globalThis as unknown as { Buffer: { from(s: string, e: string): Uint8Array } };
  return Uint8Array.from(g.Buffer.from(text, "base64"));
}
export const floats = (text: string) => new Float32Array(bytes(text).buffer);
export const ints = (text: string) => new Uint32Array(bytes(text).buffer);

/**
 * How near (metres) a GLB point must sit to a key file's point to be it: the exporter's sums move points by about
 * 1e-7 m from where Blender has them, so they're looked up in a grid of cells this size and the ones round it.
 */
const NEAR = 2e-6;
const CELL = 1e-5;

/** The key file's points filed by grid cell, to find the one at a spot (within NEAR), or -1. */
export function pointFinder(rest: Float32Array): (x: number, y: number, z: number) => number {
  const all = pointsFinder(rest);
  return (x, y, z) => {
    const found = all(x, y, z);
    return found.length ? found[found.length - 1] : -1;
  };
}

/** The key file's points filed by grid cell, to find every one at a spot (within NEAR), nearest last; none, empty. */
export function pointsFinder(rest: Float32Array): (x: number, y: number, z: number) => number[] {
  const cells = new Map<string, number[]>();
  const cell = (x: number, y: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)},${Math.floor(z / CELL)}`;
  for (let i = 0; i < rest.length / 3; i++) {
    const at = cell(rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]);
    const list = cells.get(at);
    if (list) list.push(i);
    else cells.set(at, [i]);
  }
  return (x, y, z) => {
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL), cz = Math.floor(z / CELL);
    const found: [number, number][] = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      for (const i of cells.get(`${cx + a},${cy + b},${cz + c}`) ?? []) {
        const d = (rest[i * 3] - x) ** 2 + (rest[i * 3 + 1] - y) ** 2 + (rest[i * 3 + 2] - z) ** 2;
        if (d <= NEAR * NEAR) found.push([d, i]);
      }
    }
    // Nearest last; at one distance, the later point last (as the single finder always picked it).
    return found.sort((p, q) => q[0] - p[0] || p[1] - q[1]).map(([, i]) => i);
  };
}

/** How near (metres) a twin's recorded neighbour must be to one of a mesh point's neighbours to count as it. */
const NEIGHBOUR_NEAR = 1e-5;

/**
 * Which of several key points at one spot (twins, FaceKeyObject.twins) a mesh's point is: the one most of whose
 * recorded neighbours are among the mesh point's own (its triangles' other corners). Null without twins to go by.
 */
export function twinPicker(entry: FaceKeyObject, geometry: Mesh["geometry"]): ((v: number, candidates: number[]) => number) | null {
  if (!entry.twins) return null;
  const who = ints(entry.twins.points);
  const first = ints(entry.twins.first);
  const near = floats(entry.twins.near);
  const ring = new Map<number, Float32Array>();
  who.forEach((p, k) => ring.set(p, near.subarray(first[k] * 3, first[k + 1] * 3)));
  const position = geometry.getAttribute("position");
  const index = geometry.getIndex();
  let around: number[][] | null = null;
  const neighbours = (v: number): number[] => {
    if (!around) {
      around = Array.from({ length: position.count }, () => []);
      const count = index ? index.count : position.count;
      for (let t = 0; t + 2 < count; t += 3) {
        const tri = [0, 1, 2].map((k) => (index ? index.getX(t + k) : t + k));
        for (const a of tri) for (const b of tri) if (a !== b) around[a].push(b);
      }
    }
    return around[v];
  };
  return (v, candidates) => {
    let best = candidates[candidates.length - 1];
    let bestScore = -1;
    const mine = neighbours(v);
    for (const c of candidates) {
      const theirs = ring.get(c);
      if (!theirs) continue;
      let score = 0;
      for (let k = 0; k < theirs.length / 3; k++) {
        const x = theirs[k * 3], y = theirs[k * 3 + 1], z = theirs[k * 3 + 2];
        if (mine.some((n) => (position.getX(n) - x) ** 2 + (position.getY(n) - y) ** 2 + (position.getZ(n) - z) ** 2 <= NEIGHBOUR_NEAR ** 2)) score++;
      }
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    return best;
  };
}

/** The Blender object a GLB mesh came from: a multi-material object loads as a group of one mesh per material. */
export function blenderObjectOf(mesh: Mesh): string {
  const parent = mesh.parent;
  const grouped = parent && !(parent as Mesh).isMesh && mesh.name.startsWith(`${parent.name}_`);
  return grouped ? parent.name : mesh.name;
}

/**
 * Gives a mesh the keys that move any of its points, as morph targets (relative, in the mesh's own space), each named
 * for its key; the mesh's morphTargetDictionary then finds them. Returns how many keys it took. `seen`, one byte per
 * rest point of the object, is marked for each point found, so the caller can tell after all its meshes whether some
 * weren't found anywhere (the model changed since the keys were made).
 */
export function attachFaceKeys(mesh: Mesh, entry: FaceKeyObject, only?: ReadonlySet<string>, seen?: Uint8Array): number {
  const geometry = mesh.geometry;
  const position = geometry.getAttribute("position");
  const rest = floats(entry.rest);
  const restPoints = rest.length / 3;
  const findAll = pointsFinder(rest);
  const pickTwin = twinPicker(entry, geometry);
  // Which rest point each of the mesh's points is, or -1; at a spot with twins, the twin whose neighbours are its own.
  const of = new Int32Array(position.count).fill(-1);
  let found = 0;
  for (let v = 0; v < position.count; v++) {
    const all = findAll(position.getX(v), position.getY(v), position.getZ(v));
    const i = !all.length ? -1 : all.length > 1 && pickTwin ? pickTwin(v, all) : all[all.length - 1];
    if (i >= 0) {
      of[v] = i;
      found++;
      if (seen) seen[i] = 1;
    }
  }
  if (!found) return 0;
  const targets: BufferAttribute[] = [];
  const moved = new Float32Array(restPoints * 3);
  for (const [name, key] of Object.entries(entry.keys)) {
    if (only && !only.has(name)) continue;
    moved.fill(0);
    const points = ints(key.points);
    const deltas = floats(key.deltas);
    for (let k = 0; k < points.length; k++) moved.set(deltas.subarray(k * 3, k * 3 + 3), points[k] * 3);
    const array = new Float32Array(position.count * 3);
    let any = false;
    for (let v = 0; v < position.count; v++) {
      const i = of[v];
      if (i < 0) continue;
      const x = moved[i * 3], y = moved[i * 3 + 1], z = moved[i * 3 + 2];
      if (x === 0 && y === 0 && z === 0) continue;
      array[v * 3] = x;
      array[v * 3 + 1] = y;
      array[v * 3 + 2] = z;
      any = true;
    }
    if (!any) continue;
    const target = new BufferAttribute(array, 3);
    target.name = name;
    targets.push(target);
  }
  if (!targets.length) return 0;
  // The mesh's own morph targets from the GLB (her eyes' Pupil and Iris keys, at the weights the model has them) stay
  // as they are, first; the face keys come after, with no normals of their own where the mesh's have them.
  const own = geometry.morphAttributes.position ?? [];
  const ownNormals = geometry.morphAttributes.normal;
  const ownNames = Object.entries(mesh.morphTargetDictionary ?? {}).sort((a, b) => a[1] - b[1]).map(([name]) => name);
  const ownWeights = Array.from(mesh.morphTargetInfluences ?? []);
  geometry.morphAttributes.position = [...own, ...targets];
  if (ownNormals) {
    geometry.morphAttributes.normal = [...ownNormals, ...targets.map(() => new BufferAttribute(new Float32Array(position.count * 3), 3))];
  }
  geometry.morphTargetsRelative = true;
  mesh.updateMorphTargets();
  // updateMorphTargets names them by their attributes and zeroes them: the mesh's own get their names and weights back,
  // and the face keys are known by theirs (faceTargetsOf), as one can share a name with one of the mesh's own.
  const dictionary: Record<string, number> = {};
  own.forEach((_, i) => (dictionary[ownNames[i] ?? `own${i}`] = i));
  ownWeights.forEach((w, i) => (mesh.morphTargetInfluences![i] = w));
  const faceTargets = new Map<string, number>();
  targets.forEach((target, k) => {
    faceTargets.set(target.name, own.length + k);
    if (!(target.name in dictionary)) dictionary[target.name] = own.length + k;
  });
  mesh.morphTargetDictionary = dictionary;
  mesh.userData.faceTargets = faceTargets;
  return targets.length;
}

/** A mesh's face key morph targets (attachFaceKeys), by key name. */
function faceTargetsOf(mesh: Mesh): Map<string, number> | undefined {
  return mesh.userData.faceTargets as Map<string, number> | undefined;
}

/**
 * Sets a mesh's face key weights in place (the outline shares the array): the named ones, every other face key at 0.
 * The mesh's own morph targets from the GLB keep their weights.
 */
export function setFaceKeyWeights(mesh: Mesh, weights: ReadonlyMap<string, number>): void {
  const targets = faceTargetsOf(mesh);
  const influences = mesh.morphTargetInfluences;
  if (!targets || !influences) return;
  for (const [name, i] of targets) influences[i] = weights.get(name) ?? 0;
}

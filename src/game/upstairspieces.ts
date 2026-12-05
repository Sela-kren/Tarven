/**
 * The furniture of the tavern's upper floor and of the stair hall that climbs to it, one builder per piece.
 * Each piece is built at the origin, standing on y = 0 and facing the camera (+Z, south), in real metres, as a
 * named group the floor plan places (upstairs.ts). They use the room's own materials, so they match the bedroom.
 *
 * Two pieces don't stand on the floor: the stair well reaches down below it, and the door lamp hangs on a wall.
 * UPSTAIRS_PIECES gives each piece's measured box (min corner and size) so the plan can place it exactly.
 */
import {
  ConeGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  LatheGeometry,
  Material,
  MeshStandardMaterial,
  Object3D,
  Shape,
  Vector2,
  Vector3,
  type BufferGeometry,
} from "three";
import { box, candle, flat, Piece } from "./furnishings";

type Materials = (name: string) => Material;

/** How high the stairs climb, and how far north they run doing it. */
export const STAIRS_RISE = 3.2;
export const STAIRS_RUN = 4.0;
/** Steps in the flight; the last one is level with the floor above. */
export const STAIRS_STEPS = 16;
export const STAIRS_WIDTH = 1.0;
const RISER = STAIRS_RISE / STAIRS_STEPS;
const GOING = STAIRS_RUN / STAIRS_STEPS;
/** The foot of the stairs is at +Z (south), the top at -Z. */
const FOOT_Z = STAIRS_RUN / 2;

/** The height of the tread she stands on at this distance along the stairs (local Z): 0 at the foot, the full rise at the top. */
export function stairsHeightAt(localZ: number): number {
  const steps = Math.ceil((FOOT_Z - localZ) / GOING - 1e-6);
  return Math.min(STAIRS_STEPS, Math.max(0, steps)) * RISER;
}

// Plain colours made once, so every bed shares one material and the room still merges into few meshes.
const made = new Map<string, MeshStandardMaterial>();
function own(name: string, color: number): MeshStandardMaterial {
  let material = made.get(name);
  if (!material) {
    material = flat(name, color);
    made.set(name, material);
  }
  return material;
}

/** A room material other furnishings make for themselves (linen, straw, copper...), or a match for it if they haven't yet. */
function soft(m: Materials, name: string, color: number): Material {
  try {
    return m(name);
  } catch {
    return own(name, color);
  }
}

/** A shape turned round the upright axis, from (radius, height) pairs listed bottom to top. */
function turned(profile: [number, number][], sides: number): LatheGeometry {
  return new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), sides);
}

/** Stretches a shape's texture coordinates, so a texture wrapped round a curve keeps its scale. */
function scaleUv(geometry: BufferGeometry, u: number, v: number): BufferGeometry {
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v);
  return geometry;
}

/** A flat outline in the side view (pairs of Z, Y) given thickness from x0 to x1: stringers, rails, braces. */
function prism(outline: [number, number][], x0: number, x1: number): BufferGeometry {
  const shape = new Shape(outline.map(([z, y]) => new Vector2(-z, y)));
  return new ExtrudeGeometry(shape, { depth: x1 - x0, bevelEnabled: false }).rotateY(Math.PI / 2).translate(x0, 0, 0);
}

/** A band of the given upright height running along a slope y = y0 + slope * (from - z), cut off at the floor and at a ceiling. */
function slopedBand(from: number, to: number, y0: number, slope: number, depth: number, floor: number, ceiling: number): [number, number][] {
  const top = (z: number) => y0 + slope * (from - z);
  const zAt = (y: number) => from - (y - y0) / slope;
  const points: [number, number][] = [];
  // Up the top edge, from the foot to the far end, levelled off at the ceiling.
  const zTopCut = Math.max(to, zAt(ceiling));
  points.push([from, Math.max(floor, top(from) - depth)], [from, top(from)], [zTopCut, Math.min(ceiling, top(zTopCut))]);
  if (zTopCut > to) points.push([to, ceiling]);
  // Back down the bottom edge, levelled off at the floor.
  points.push([to, top(to) - depth]);
  const zBottomCut = zAt(floor + depth);
  if (zBottomCut < from) points.push([zBottomCut, floor]);
  if (points[0][1] > floor) points.push([from, floor]);
  return points;
}

/* ------------------------------------------------------------------------------------------------ stairs */

/**
 * A straight staircase climbing north, open on the west side with a handrail, the space under it boarded in. Modern
 * since 2026-12-04, as the pub: oak treads with a striped wool runner up the middle, white-painted risers, boarding
 * and stringers, oak newels and handrail on slim black steel balusters.
 */
export function buildStairsUp(m: Materials): Object3D {
  const wood = m("TP_oak");
  const boards = m("TP_paint_white");
  const runner = m("TP_runner");
  const iron = m("TP_brass");
  const steel = m("TP_black");
  const half = STAIRS_WIDTH / 2;
  const stringer = 0.06;
  const strip = 0.32;
  const piece = new Piece("Stairs_Up");

  for (let i = 0; i < STAIRS_STEPS; i++) {
    const top = (i + 1) * RISER;
    const front = FOOT_Z - i * GOING;
    const back = front - GOING;
    // The boarded column under each tread; its south face is the riser, set back under the tread's nosing.
    piece.add(box([-half + 0.01, 0, back], [half - 0.01, top - 0.04, front - 0.03], { tile: 1, swap: true }), boards);
    piece.add(box([-half + stringer, top - 0.04, back], [half - stringer, top, front], { tile: 1 / 1.2 }), wood);
    // The runner over the tread (set back from its back edge) and down the riser under its nosing.
    piece.add(box([-strip, top, back + 0.02], [strip, top + 0.008, front], { fit: true, swap: true }), runner);
    piece.add(box([-strip, top - RISER, front - 0.03], [strip, top - 0.04, front - 0.022], { fit: true }), runner);
  }

  // Stringers both sides, their top edge just over the nosings, cut level at the floor and at the floor above.
  const slope = RISER / GOING;
  const band = slopedBand(FOOT_Z, -FOOT_Z, RISER + 0.05, slope, 0.38, 0, STAIRS_RISE);
  piece.add(prism(band, -half, -half + stringer), boards);
  piece.add(prism(band, half - stringer, half), boards);

  // A low cupboard door in the boarding under the high end, painted, with a brass knob.
  piece
    .add(box([-half, 0.03, -0.95], [-half + 0.015, 1.45, -0.27], { tile: 1, swap: true }), boards)
    .add(box([-half - 0.006, 0.09, -0.9], [-half, 1.39, -0.89]), boards)
    .add(box([-half - 0.006, 0.09, -0.33], [-half, 1.39, -0.32]), boards)
    .add(box([-half - 0.03, 0.7, -0.4], [-half, 0.74, -0.36]), iron);

  // The handrail on the open west side, on newel posts at the foot and the top, with a baluster on every tread.
  const railX: [number, number] = [-half, -half + stringer];
  const nosing = (z: number) => RISER + slope * (FOOT_Z - z);
  const railHeight = 0.86;
  const [footPost, topPost] = [FOOT_Z - 0.1, -FOOT_Z + 0.1];
  piece.add(
    prism(
      [
        [footPost, nosing(footPost) + railHeight - 0.035],
        [footPost, nosing(footPost) + railHeight + 0.035],
        [topPost, nosing(topPost) + railHeight + 0.035],
        [topPost, nosing(topPost) + railHeight - 0.035],
      ],
      railX[0] - 0.005,
      railX[1] + 0.005,
    ),
    wood,
  );
  for (const [z, base] of [[footPost, 0], [topPost, STAIRS_RISE - 0.3]]) {
    const capY = nosing(z) + railHeight + 0.12;
    piece
      .add(box([-half, base, z - 0.045], [-half + 0.08, capY, z + 0.045], { swap: true }), wood)
      .add(box([-half - 0.005, capY, z - 0.05], [-half + 0.085, capY + 0.04, z + 0.05]), wood);
  }
  for (let i = 1; i < STAIRS_STEPS - 1; i++) {
    const z = FOOT_Z - (i + 0.5) * GOING;
    const foot = nosing(z) + 0.05 - 0.04;
    piece.add(box([-half + 0.022, foot, z - 0.009], [-half + 0.038, nosing(z) + railHeight - 0.03, z + 0.009]), steel);
  }
  return piece.group;
}

/** The top of the stairs as seen from the floor above: an opening, the top treads going down south into the dark, a banister round it. */
export function buildStairWell(m: Materials): Object3D {
  const wood = m("TP_oak");
  const boards = m("TP_paint_white");
  const floor = m("TP_floor");
  const steel = m("TP_black");
  const shadow = own("T_well_shadow", 0x2b1d14);
  const deep = own("T_well_tread", 0x3a2818);
  const dark = own("T_void", 0x0c0806);
  const half = STAIRS_WIDTH / 2;
  const [outer, north, south] = [half + 0.1, -FOOT_Z - 0.1, FOOT_Z + 0.1];
  // The opening runs from the nosing of the last tread (which is level with this floor) to the south end of the flight.
  const lip = -FOOT_Z + GOING;
  const bottom = -1.85;
  const piece = new Piece("Stair_Well");

  // Floorboards round the opening, filling the well's footprint, with the top tread's nosing trim at the lip.
  piece
    .add(box([-outer, -0.2, north], [outer, 0, lip], { tile: 0.5 }), floor)
    .add(box([-outer, -0.2, FOOT_Z], [outer, 0, south], { tile: 0.5 }), floor)
    .add(box([-outer, -0.2, lip], [-half, 0, FOOT_Z], { tile: 0.5 }), floor)
    .add(box([half, -0.2, lip], [outer, 0, FOOT_Z], { tile: 0.5 }), floor)
    .add(box([-half, -0.06, lip - 0.06], [half, 0.01, lip + 0.02]), wood);
  // The sides of the well, fading into the dark, and the dark it goes down into.
  piece
    .add(box([-outer, bottom, lip], [-half, -0.2, FOOT_Z], { tile: 0.9, swap: true }), shadow)
    .add(box([half, bottom, lip], [outer, -0.2, FOOT_Z], { tile: 0.9, swap: true }), shadow)
    .add(box([-half, bottom, FOOT_Z], [half, -0.2, south]), shadow)
    .add(box([-half, bottom - 0.05, lip], [half, bottom, FOOT_Z]), dark);
  // The treads going down, the first four in plain wood and the next four darkening into the well.
  for (let k = 1; k <= 8; k++) {
    const top = -k * RISER;
    const back = lip + (k - 1) * GOING;
    const front = back + GOING;
    const lit = k <= 4;
    piece
      .add(box([-half, bottom, back], [half, top - 0.04, front - 0.03], { tile: 0.9, swap: true }), lit ? boards : shadow)
      .add(box([-half, top - 0.04, back], [half, top, front], { tile: 0.8 }), lit ? wood : deep);
  }

  // A banister along the open west side and across the south end; she steps on at the north end.
  const post = (x: number, z: number) => box([x - 0.045, 0, z - 0.045], [x + 0.045, 1.0, z + 0.045], { swap: true });
  const [railX, railZ] = [-half - 0.05, FOOT_Z + 0.05];
  piece
    .add(post(railX, lip - 0.08), wood)
    .add(post(railX, railZ), wood)
    .add(post(half + 0.05, railZ), wood)
    .add(box([railX - 0.035, 0.9, lip - 0.08], [railX + 0.035, 0.96, railZ]), wood)
    .add(box([railX, 0.9, railZ - 0.035], [half + 0.05, 0.96, railZ + 0.035]), wood)
    .add(box([railX - 0.03, 0, lip - 0.08], [railX + 0.03, 0.06, railZ]), wood)
    .add(box([railX, 0, railZ - 0.03], [half + 0.05, 0.06, railZ + 0.03]), wood);
  for (let z = lip + 0.25; z < railZ - 0.15; z += 0.32) {
    piece.add(box([railX - 0.009, 0.06, z - 0.009], [railX + 0.009, 0.9, z + 0.009]), steel);
  }
  for (const x of [-0.25, 0, 0.25]) {
    piece.add(box([x - 0.009, 0.06, railZ - 0.009], [x + 0.009, 0.9, railZ + 0.009]), steel);
  }
  return piece.group;
}

/* ------------------------------------------------------------------------------------------------ beds */

/**
 * A single bed for a rented room, head to the north, modern since 2026-12-04: a velvet headboard, an oak frame, a
 * linen duvet turned down over the pillow, and a knitted throw across the foot.
 */
export function buildBedPlain(m: Materials): Object3D {
  const linen = m("TP_linen");
  const duvet = m("TP_duvet");
  const knit = m("TP_knit");
  const oak = m("TP_oak");
  return new Piece("Bed_Plain", true)
    .add(box([-0.5, 0, -1.0], [0.5, 0.92, -0.92], { tile: 1 / 0.6 }), m("TP_velvet"))
    .add(box([-0.46, 0, -0.92], [0.46, 0.05, 0.95]), m("TP_black"))
    .add(box([-0.48, 0.05, -0.92], [0.48, 0.3, 1.0], { tile: 1 / 1.2 }), oak)
    .add(box([-0.44, 0.3, -0.92], [0.44, 0.46, 0.96]), linen)
    .add(box([-0.3, 0.46, -0.88], [0.3, 0.58, -0.6]), linen)
    .add(box([-0.47, 0.28, -0.5], [0.47, 0.52, 0.97]), duvet)
    .add(box([-0.46, 0.46, -0.58], [0.46, 0.55, -0.44]), duvet)
    .add(box([-0.48, 0.52, 0.45], [0.48, 0.545, 0.8], { tile: 2 }), knit)
    .add(box([-0.495, 0.25, 0.45], [-0.475, 0.545, 0.8], { tile: 2 }), knit)
    .add(box([0.475, 0.25, 0.45], [0.495, 0.545, 0.8], { tile: 2 }), knit).group;
}

/**
 * The Lantern's bed: wide, under a red velvet cover with cushions, on a slim black steel four-poster whose canopy has
 * a short valance and its curtains gathered at the posts (2026-12-04: the old carved wood bed made modern).
 */
export function buildBedLantern(m: Materials): Object3D {
  const steel = m("TP_black");
  const linen = m("TP_linen");
  const curtain = soft(m, "T_curtain", 0x6a2a24);
  const red = m("TP_velvet_red");
  const gold = own("T_cushion_gold", 0xc8962e);
  const plum = own("T_cushion_plum", 0x5a2446);
  const brass = m("TP_brass");
  const [hx, hz, top] = [0.7, 1.0, 1.84];
  const bed = new Piece("Bed_Lantern", true);

  // Four slim steel posts carrying the canopy frame, a tall velvet headboard and a low oak footrail.
  for (const x of [-hx + 0.02, hx - 0.06]) {
    for (const z of [-hz + 0.02, hz - 0.06]) bed.add(box([x, 0, z], [x + 0.04, top, z + 0.04]), steel);
  }
  bed
    .add(box([-hx + 0.08, 0.2, -hz + 0.01], [hx - 0.08, 1.15, -hz + 0.07], { tile: 1 / 0.6 }), red)
    .add(box([-hx + 0.08, 0.2, hz - 0.07], [hx - 0.08, 0.4, hz - 0.01], { tile: 1 / 1.2 }), m("TP_oak"))
    .add(box([-hx + 0.04, 0.15, -hz + 0.08], [hx - 0.04, 0.38, hz - 0.08], { tile: 1 / 1.2 }), m("TP_oak"))
    .add(box([-hx + 0.06, 0.38, -hz + 0.08], [hx - 0.06, 0.56, hz - 0.1]), linen);
  // The red cover over the lower two thirds, turned back at the top, hanging over the sides.
  bed
    .add(box([-hx - 0.02, 0.33, -0.35], [hx + 0.02, 0.6, hz - 0.08]), red)
    .add(box([-hx - 0.02, 0.6, -0.42], [hx + 0.02, 0.63, -0.28]), red);
  // Pillows against the headboard and cushions leaning on them.
  bed
    .add(box([-0.6, 0.56, -0.9], [-0.06, 0.68, -0.6]), linen)
    .add(box([0.06, 0.56, -0.9], [0.6, 0.68, -0.6]), linen);
  const cushion = (x: number, turn: number, material: Material) =>
    bed.add(box([-0.17, -0.12, -0.06], [0.17, 0.12, 0.06]).rotateX(-0.45).rotateY(turn).translate(x, 0.74, -0.62), material);
  cushion(-0.36, 0.12, red);
  cushion(0, 0, gold);
  cushion(0.36, -0.12, plum);

  // The canopy: a steel rail round the top with a short valance, and the curtains gathered and tied at each post.
  bed
    .add(box([-hx, top - 0.04, -hz], [hx, top, -hz + 0.04]), steel)
    .add(box([-hx, top - 0.04, hz - 0.04], [hx, top, hz]), steel)
    .add(box([-hx, top - 0.04, -hz], [-hx + 0.04, top, hz]), steel)
    .add(box([hx - 0.04, top - 0.04, -hz], [hx, top, hz]), steel);
  bed
    .add(box([-hx, top - 0.2, hz - 0.005], [hx, top - 0.04, hz + 0.015]), curtain)
    .add(box([-hx - 0.015, top - 0.2, -hz], [-hx + 0.005, top - 0.04, hz]), curtain)
    .add(box([hx - 0.005, top - 0.2, -hz], [hx + 0.015, top - 0.04, hz]), curtain);
  const drape = turned([[0, 0], [0.05, 0], [0.07, 0.3], [0.04, 0.68], [0.065, 0.9], [0.05, 1.32], [0, 1.32]], 6);
  for (const x of [-hx, hx]) {
    for (const z of [-hz + 0.15, hz - 0.17]) {
      bed
        .add(drape.clone().translate(x, top - 0.2 - 1.32, z), curtain)
        .add(new CylinderGeometry(0.045, 0.045, 0.04, 6).translate(x, top - 0.2 - 1.32 + 0.68, z), brass);
    }
  }
  return bed.group;
}

/* ------------------------------------------------------------------------------------------------ small furniture */

/** A washstand made modern: an oak top on a black steel frame, a white basin with a black tap, towels on the shelf. */
export function buildWashstand(m: Materials): Object3D {
  const oak = m("TP_oak");
  const steel = m("TP_black");
  const porcelain = m("TP_porcelain");
  const stand = new Piece("Washstand", true)
    .add(box([-0.3, 0.76, -0.225], [0.3, 0.8, 0.225], { tile: 1 / 1.2 }), oak)
    .add(box([-0.3, 0.8, -0.225], [0.3, 0.94, -0.2]), m("TP_tile_wall"))
    .add(box([-0.27, 0.16, -0.2], [0.27, 0.19, 0.2], { tile: 1 / 1.2 }), oak);
  for (const x of [-0.28, 0.25]) {
    for (const z of [-0.205, 0.175]) stand.add(box([x, 0, z], [x + 0.03, 0.76, z + 0.03]), steel);
  }
  stand
    .add(turned([[0.0, 0], [0.1, 0.005], [0.14, 0.04], [0.15, 0.1], [0.135, 0.1], [0.12, 0.05], [0.08, 0.02], [0, 0.015]], 14).translate(-0.06, 0.8, 0.02), porcelain)
    .add(new CylinderGeometry(0.12, 0.12, 0.008, 12).translate(-0.06, 0.86, 0.02), m("TP_water"))
    .add(new CylinderGeometry(0.012, 0.012, 0.22, 8).translate(-0.06, 0.91, -0.17), steel)
    .add(new CylinderGeometry(0.01, 0.01, 0.12, 8).rotateX(Math.PI / 2).translate(-0.06, 1.01, -0.11), steel)
    .add(turned([[0.035, 0], [0.04, 0.12], [0.015, 0.16], [0.013, 0.2], [0, 0.2]], 8).translate(0.2, 0.8, -0.08), m("TP_glass_amber"))
    .add(box([0.13, 0.8, 0.1], [0.22, 0.83, 0.17]), own("T_soap", 0xe9dcae))
    .add(box([-0.2, 0.19, -0.13], [0.12, 0.24, 0.14]), m("TP_towel_white"))
    .add(box([-0.19, 0.24, -0.12], [0.11, 0.29, 0.13]), m("TP_towel_sage"));
  return stand.group;
}

/** A small oak bedside cabinet with a drawer and a brass knob, and a candle in a jar (which makes its own light anchor). */
export function buildNightstand(m: Materials): Object3D {
  const stand = new Piece("Nightstand", true)
    .add(box([-0.21, 0.08, -0.2], [0.21, 0.55, 0.2], { tile: 1 / 1.2 }), m("TP_oak"))
    .add(box([-0.225, 0.55, -0.215], [0.225, 0.6, 0.215], { tile: 1 }), m("TP_walnut"))
    .add(box([-0.17, 0.36, 0.2], [0.17, 0.5, 0.215], { tile: 1 / 1.2 }), m("TP_oak"))
    .add(box([-0.02, 0.41, 0.215], [0.02, 0.45, 0.24]), m("TP_brass"));
  for (const x of [-0.19, 0.16]) {
    for (const z of [-0.18, 0.15]) stand.add(box([x, 0, z], [x + 0.03, 0.08, z + 0.03]), m("TP_black"));
  }
  candle(stand.group, "Candle_Nightstand", new Vector3(0.05, 0.6, -0.03), m);
  return stand.group;
}

/** An ottoman for the foot of a bed: an oak box on black feet, its lid upholstered in channelled velvet. */
export function buildChest(m: Materials): Object3D {
  const chest = new Piece("Chest", true)
    .add(box([-0.42, 0.06, -0.23], [0.42, 0.4, 0.23], { tile: 1 / 1.2 }), m("TP_oak"))
    .add(box([-0.455, 0.4, -0.255], [0.455, 0.54, 0.255], { tile: 1 / 0.6 }), m("TP_velvet"));
  for (const x of [-0.39, 0.35]) {
    for (const z of [-0.2, 0.16]) chest.add(box([x, 0, z], [x + 0.04, 0.06, z + 0.04]), m("TP_black"));
  }
  return chest.group;
}

const SACK: [number, number][] = [
  [0.2, 0], [0.25, 0.12], [0.26, 0.32], [0.22, 0.48], [0.12, 0.56], [0.06, 0.6], [0.08, 0.66], [0.03, 0.7], [0, 0.7],
];

/** One crate centred on the origin, standing on y = 0: plank sides, corner battens and a band round the middle. */
function crateParts(w: number, d: number, h: number): BufferGeometry[][] {
  const [x, z] = [w / 2, d / 2];
  const body = [box([-x + 0.01, 0, -z + 0.01], [x - 0.01, h, z - 0.01], { tile: 1.2 })];
  const battens: BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const [cx, cz] = [sx * (x - 0.025), sz * (z - 0.025)];
      battens.push(box([cx - 0.025, 0, cz - 0.025], [cx + 0.025, h, cz + 0.025], { swap: true }));
    }
  }
  battens.push(box([-x + 0.005, h - 0.05, -z + 0.005], [x - 0.005, h, z - 0.005]));
  battens.push(box([-x + 0.005, h / 2 - 0.03, -z + 0.005], [x - 0.005, h / 2 + 0.03, z - 0.005]));
  return [body, battens];
}

/**
 * Stacked boxes and a couple of laundry bags: the Lantern's room before it's furnished. Cardboard and parcel tape
 * since the house went modern (2026-12-04), stacked as the crates were.
 */
export function buildCrates(m: Materials): Object3D {
  const [planks, wood] = [m("TP_cardboard"), m("TP_tape")];
  const burlap = m("TP_linen");
  const twine = m("TP_black");
  const pile = new Piece("Crates", true);
  const place = (w: number, d: number, h: number, x: number, y: number, z: number, turn = 0) => {
    const [body, battens] = crateParts(w, d, h);
    for (const g of body) pile.add(g.rotateY(turn).translate(x, y, z), planks);
    for (const g of battens) pile.add(g.rotateY(turn).translate(x, y, z), wood);
  };
  place(0.66, 0.56, 0.58, -0.36, 0, -0.2);
  place(0.48, 0.42, 0.42, -0.34, 0.58, -0.2, 0.18);
  place(0.52, 0.5, 0.48, 0.38, 0, -0.22, -0.08);
  for (const [x, z, height] of [[-0.06, 0.3, 0.9], [0.4, 0.3, 0.72]]) {
    pile
      .add(scaleUv(turned(SACK, 8), 2, 1).scale(0.8, height, 0.8).translate(x, 0, z), burlap)
      .add(new CylinderGeometry(0.06, 0.06, 0.03, 6).translate(x, 0.6 * height, z), twine);
  }
  return pile.group;
}

/* ------------------------------------------------------------------------------------------------ doors */

/**
 * The leaf of an interior door, built round its hinge: it runs from x = 0 to 0.9 along z = 0, so turning it swings it.
 * A panelled door painted cream with brass hinges and a brass lever each side (2026-12-04: the plank door made modern).
 */
export function buildDoorPlain(m: Materials): Object3D {
  const paint = m("TP_paint_white");
  const brass = m("TP_brass");
  const [width, height] = [0.9, 2.1];
  const door = new Piece("Door_Plain").add(box([0.01, 0.01, -0.022], [width - 0.01, height - 0.02, 0.022]), paint);
  // Four raised panels on each face, two over two.
  for (const [a, b] of [[-0.03, -0.022], [0.022, 0.03]]) {
    for (const [y0, y1] of [[0.16, 0.92], [1.1, 1.94]]) {
      for (const [x0, x1] of [[0.11, 0.42], [0.48, 0.79]]) door.add(box([x0, y0, a], [x1, y1, b]), paint);
    }
  }
  for (const y of [0.38, 1.68]) door.add(new CylinderGeometry(0.018, 0.018, 0.12, 8).translate(0, y, 0), brass);
  door
    .add(box([0.78, 0.99, -0.04], [0.82, 1.05, 0.04]), brass)
    .add(box([0.66, 1.0, 0.04], [0.8, 1.035, 0.07]), brass)
    .add(box([0.66, 1.0, -0.07], [0.8, 1.035, -0.04]), brass);
  return door.group;
}

/** Painted jambs and head for a 0.9 m doorway through a 0.2 m wall, centred on the opening. The door hinges at x = -0.45. */
export function buildDoorFrame(m: Materials): Object3D {
  const wood = m("TP_paint_white");
  const [half, side, height, z] = [0.45, 0.1, 2.1, 0.12];
  return new Piece("Door_Frame")
    .add(box([-half - side, 0, -z], [-half, height, z], { swap: true }), wood)
    .add(box([half, 0, -z], [half + side, height, z], { swap: true }), wood)
    .add(box([-half - side, height, -z], [half + side, height + 0.15, z]), wood).group;
}

/* ------------------------------------------------------------------------------------------------ the door lamp */

/**
 * A small red lantern hung out from the wall on an iron bracket, lit while a Lantern booking is upstairs. Its origin
 * is on the floor at the face of the wall (z = 0); the bracket stands out south from there, the lamp about 2 m up.
 * Starts unlit; setDoorLampLit switches it.
 */
export function buildDoorLamp(m: Materials): Object3D {
  const iron = m("T_iron");
  const [z, y] = [0.3, 1.78];
  const lamp = new Piece("Door_Lamp");

  // The wall plate, the arm out from it with a brace underneath, and the hook the lantern hangs from.
  lamp
    .add(box([-0.05, 1.95, 0], [0.05, 2.27, 0.02]), iron)
    .add(box([-0.015, 2.18, 0.02], [0.015, 2.21, 0.37]), iron)
    .add(prism([[0.02, 1.98], [0.02, 2.03], [0.27, 2.18], [0.22, 2.18]], -0.012, 0.012), iron)
    .add(new ConeGeometry(0.018, 0.05, 4).rotateX(Math.PI).translate(0, 2.17, 0.37), iron)
    .add(new CylinderGeometry(0.008, 0.008, 0.08, 4).translate(0, 2.14, z), iron);
  // The lantern: a pointed cap with a ring, top and bottom plates, corner posts and the red glass between them.
  lamp
    .add(new CylinderGeometry(0.02, 0.02, 0.015, 6).translate(0, 2.1, z), iron)
    .add(new ConeGeometry(0.115, 0.08, 4).rotateY(Math.PI / 4).translate(0, y + 0.29, z), iron)
    .add(box([-0.08, y + 0.21, z - 0.08], [0.08, y + 0.25, z + 0.08]), iron)
    .add(box([-0.08, y, z - 0.08], [0.08, y + 0.03, z + 0.08]), iron)
    .add(new ConeGeometry(0.045, 0.05, 4).rotateY(Math.PI / 4).rotateX(Math.PI).translate(0, y - 0.025, z), iron);
  for (const dx of [-0.07, 0.07]) {
    for (const dz of [-0.07, 0.07]) lamp.add(box([dx - 0.0085, y + 0.03, z + dz - 0.0085], [dx + 0.0085, y + 0.21, z + dz + 0.0085]), iron);
  }
  const glass = (material: Material, lit: boolean) => {
    lamp.add(box([-0.066, y + 0.03, z - 0.066], [0.066, y + 0.21, z + 0.066]), material);
    lamp.group.children[lamp.group.children.length - 1].userData.lampLit = lit;
  };
  glass(own("T_lamp_glass", 0x4a1416), false);
  glass(lampGlow(), true);
  // The candle inside and its flame, which only burns while the lamp is lit.
  lamp.add(new CylinderGeometry(0.022, 0.022, 0.07, 5).translate(0, y + 0.065, z), m("T_wax"));
  lamp.add(new ConeGeometry(0.02, 0.07, 4).translate(0, y + 0.135, z), m("T_flame"));
  lamp.group.children[lamp.group.children.length - 1].userData.lampLit = true;

  const light = new Object3D();
  light.name = "Light_Door_Lamp";
  light.position.set(0, y + 0.12, z);
  light.userData.light = "lantern";
  lamp.group.add(light);

  setDoorLampLit(lamp.group, false);
  return lamp.group;
}

let glow: MeshStandardMaterial | null = null;
/** Red glass with the candle behind it: glows on its own, and lets a little of the flame show through. */
function lampGlow(): MeshStandardMaterial {
  glow ??= new MeshStandardMaterial({
    name: "T_lamp_glow",
    color: 0xff5a48,
    emissive: 0xd8201a,
    emissiveIntensity: 1.6,
    roughness: 0.6,
    transparent: true,
    opacity: 0.85,
  });
  return glow;
}

/**
 * Lights the door lamp or puts it out: swaps the dark glass for the glowing glass, shows or hides the flame, and
 * shows or hides any light hung on the lamp's anchor. The lamp must be kept whole (not merged into the room).
 */
export function setDoorLampLit(lamp: Object3D, lit: boolean): void {
  lamp.userData.lit = lit;
  lamp.traverse((object) => {
    if (typeof object.userData.lampLit === "boolean") object.visible = object.userData.lampLit === lit;
    if ((object as Object3D & { isLight?: boolean }).isLight) object.visible = lit;
  });
}

/* ------------------------------------------------------------------------------------------------ the table */

export interface UpstairsPiece {
  build: (m: Materials) => Object3D;
  /** The measured size of the piece's box: width (x), depth (z) and height (y), in metres. */
  footprint: { w: number; d: number; h: number };
  /** The box's lowest corner (x, y, z) relative to the piece's origin; most are centred on x and z and stand on y = 0. */
  min: [number, number, number];
}

/** Every piece by its id, with its measured box (tests/upstairspieces.test.ts checks these against the builders). */
export const UPSTAIRS_PIECES: Record<string, UpstairsPiece> = {
  stairsUp: { build: buildStairsUp, footprint: { w: 1.03, d: 4.0, h: 4.34 }, min: [-0.53, 0, -2] },
  stairWell: { build: buildStairWell, footprint: { w: 1.2, d: 4.2, h: 2.9 }, min: [-0.6, -1.9, -2.1] },
  bedPlain: { build: buildBedPlain, footprint: { w: 1.0, d: 2.0, h: 0.92 }, min: [-0.5, 0, -1] },
  bedLantern: { build: buildBedLantern, footprint: { w: 1.53, d: 2.02, h: 1.84 }, min: [-0.76, 0, -1] },
  washstand: { build: buildWashstand, footprint: { w: 0.6, d: 0.45, h: 1.06 }, min: [-0.3, 0, -0.225] },
  nightstand: { build: buildNightstand, footprint: { w: 0.45, d: 0.45, h: 0.83 }, min: [-0.225, 0, -0.225] },
  chest: { build: buildChest, footprint: { w: 0.91, d: 0.51, h: 0.54 }, min: [-0.455, 0, -0.255] },
  crates: { build: buildCrates, footprint: { w: 1.35, d: 1.0, h: 1.0 }, min: [-0.69, 0, -0.49] },
  doorPlain: { build: buildDoorPlain, footprint: { w: 0.91, d: 0.14, h: 2.07 }, min: [-0.02, 0.01, -0.07] },
  doorFrame: { build: buildDoorFrame, footprint: { w: 1.1, d: 0.24, h: 2.25 }, min: [-0.55, 0, -0.12] },
  doorLamp: { build: buildDoorLamp, footprint: { w: 0.17, d: 0.39, h: 0.54 }, min: [-0.08, 1.73, 0] },
};

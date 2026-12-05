/**
 * Parts of the tavern built in code rather than in Blender: the service bell on the bar, the bedroom through the
 * east wall, and the helpers the stair hall and the floor upstairs are built with (upstairs.ts). They use the room's
 * own materials, so they look like the rest of it, and are added before the room is set up, so they are merged, lit
 * and collided with like everything else.
 *
 * Positions are in game space: +X east, -Z north (the window wall), Y up.
 */
import {
  Box3,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  ConeGeometry,
  CylinderGeometry,
  Group,
  LatheGeometry,
  Material,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Object3D,
  SRGBColorSpace,
  Vector2,
  Vector3,
} from "three";
import type { Rect } from "./collision";

/**
 * The Open/Closed sign's hook, on the north wall just left (west) of the front door, clear of the door's swing.
 * The sign hangs from it and spins round on it to show the other side.
 */
export const SIGN_HOOK = new Vector3(-2.66, 1.86, -4.93);
/** Where she stands to turn the sign: on the floor in front of it. */
export const SIGN_SPOT = new Vector3(SIGN_HOOK.x, 0, -4.45);
/** The middle of the bed, which the player stands beside to sleep. */
export const BED_SPOT = new Vector3(10.17, 0, -1.35);
/** The player counts as in the bedroom once past this line, and the camera moves to look at it. */
export const BEDROOM_FROM_X = 7.25;
/** Where the camera looks while the player is in the bedroom. */
export const BEDROOM_VIEW = new Vector3(8.6, 0.8, 0);
/** South of here is a bought wing, even if it's as far east as the bedroom. */
export const BEDROOM_SOUTH_Z = 3;
/** The bed is left as its own object so it can be outlined. */
export const BED_NAME = "Bed";
/** The bedroom door, left as its own object so it can swing. Its origin is the hinge. */
export const BEDROOM_DOOR_NAME = "Bedroom_Door";
/** The middle of the doorway, where the player opens and closes the door. */
export const BEDROOM_DOOR_SPOT = new Vector3(7.2, 0, 0);
/** How far the door turns to open, swinging into the bedroom so it lies against the south side. */
export const BEDROOM_DOOR_OPEN_ANGLE = -Math.PI / 2;
/** What the door blocks when shut, and when open. */
export const BEDROOM_DOOR_SHUT: Rect = { minX: 7.0, maxX: 7.4, minZ: -0.6, maxZ: 0.6 };
export const BEDROOM_DOOR_OPEN: Rect = { minX: 7.4, maxX: 8.38, minZ: 0.55, maxZ: 0.66 };

/** The drafting desk, kept whole so it can be outlined. */
export const DESK_NAME = "Drafting_Desk";
/** The middle of the desk, which the player stands near to open the plans. */
export const DESK_SPOT = new Vector3(10.15, 0, 1.82);
/** Your journal, lying on the chest at the foot of the bed: read it to see how you stand. */
export const JOURNAL_NAME = "Journal";
export const JOURNAL_SPOT = new Vector3(10.08, 0, 0.08);
/** Her closet, against the bedroom's west wall north of the door, kept whole so it can be outlined. */
export const CLOSET_NAME = "Closet";
/** The middle of the closet, which she stands in front of to change. */
export const CLOSET_SPOT = new Vector3(7.68, 0, -1.35);
/** Her bath, under the window of her own bathroom east of the bedroom, kept whole so it can be outlined. */
export const BATH_NAME = "Bath";
/** The middle of the bath, which she stands beside to wash. */
export const BATH_SPOT = new Vector3(12.35, 0, -1.95);
/** Past this line she is in the bathroom, and the camera moves over to look at it. */
export const BATHROOM_FROM_X = 11.0;
/** Where the camera looks while she is in the bathroom. */
export const BATHROOM_VIEW = new Vector3(12.4, 0.8, 0);
/** Where the doorway from the bedroom runs, north to south, between the chest and the desk. */
const BATHROOM_DOOR_Z: [number, number] = [0.45, 1.25];

const WALL_HEIGHT = 3.2;
const WALL = 0.4;
/** The tavern's east wall, which the bedroom doorway is cut through. */
const EAST_WALL_X = 7.0;
const TAVERN_HALF_DEPTH = 5;
/** South of here the east wall belongs to the building plan, since new floor can open it. */
const EAST_WALL_PLANNED_FROM_Z = 3;
/** Inside of the bedroom. */
const ROOM = { minX: EAST_WALL_X + WALL, maxX: 10.8, minZ: -2.4, maxZ: 2.4 };
const DOOR_HALF_WIDTH = 0.6;
const DOOR_HEIGHT = 2.3;
/** The south wall is a low sill, like the tavern's, so it never hides the player. */
const SILL_HEIGHT = 0.35;

/** Each face gets texture coordinates from its own size, so a texture tiles at the same scale everywhere. */
export interface Surface {
  /** Repeats of the texture per metre. */
  tile?: number;
  /** Stretch the whole texture once across each face instead, for pictures like the rug and window. */
  fit?: boolean;
  /** Turn the texture a quarter, so planks run upright on posts. */
  swap?: boolean;
}

/** A box from one corner to the other. */
export function box(min: [number, number, number], max: [number, number, number], surface: Surface = {}): BufferGeometry {
  const size = new Vector3(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  const geometry = new BoxGeometry(size.x, size.y, size.z);
  geometry.translate((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);

  const { tile = 1, fit = false, swap = false } = surface;
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const uv = geometry.getAttribute("uv");
  const local = (axis: 0 | 1 | 2, value: number) => (fit ? (value - min[axis]) / size.getComponent(axis) : value * tile);
  for (let i = 0; i < position.count; i++) {
    const [x, y, z] = [local(0, position.getX(i)), local(1, position.getY(i)), local(2, position.getZ(i))];
    const [nx, ny, nz] = [Math.abs(normal.getX(i)), Math.abs(normal.getY(i)), Math.abs(normal.getZ(i))];
    let [u, v] = ny >= nx && ny >= nz ? [x, z] : nx >= nz ? [z, y] : [x, y];
    if (swap) [u, v] = [v, u];
    uv.setXY(i, u, v);
  }
  return geometry;
}

/** One named object of the room, made of shapes that may use different materials. */
export class Piece {
  readonly group = new Group();

  constructor(name: string, collide = false) {
    this.group.name = name;
    if (collide) this.group.userData.collide = 1;
  }

  add(geometry: BufferGeometry, material: Material): this {
    const mesh = new Mesh(geometry, material);
    mesh.name = `${this.group.name}_${this.group.children.length}`;
    this.group.add(mesh);
    return this;
  }

  into(parent: Object3D): Object3D {
    parent.add(this.group);
    return this.group;
  }
}

export function flat(name: string, color: number): MeshStandardMaterial {
  return new MeshStandardMaterial({ name, color, roughness: 0.95 });
}

/** The materials already in the room, by name. */
export function roomMaterials(root: Object3D): (name: string) => Material {
  const found = roomMaterialsIfAny(root);
  return (name) => {
    const material = found(name);
    if (!material) throw new Error(`world.glb has no material "${name}"`);
    return material;
  };
}

/** The materials in the room by name, or null for one it hasn't got (such as the pub's, in an older world.glb). */
export function roomMaterialsIfAny(root: Object3D): (name: string) => Material | null {
  const found = new Map<string, Material>();
  root.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      found.set(material.name, material);
    }
  });
  return (name) => found.get(name) ?? null;
}

/** A material the room may not have (an older world.glb), or null. */
function optional(m: (name: string) => Material, name: string): Material | null {
  try {
    return m(name);
  } catch {
    return null;
  }
}

/**
 * A candle with the anchor its light is hung from: in an amber glass jar, as on the pub's tables (since the rooms past
 * the taproom went modern with it, 2026-12-04), or in an iron dish with a world.glb that hasn't the pub's glass.
 */
export function candle(root: Object3D, name: string, at: Vector3, m: (name: string) => Material): void {
  const piece = new Piece(name);
  const jar = optional(m, "TP_glass_amber");
  if (jar) {
    piece.add(turned([[0.042, 0], [0.048, 0.02], [0.05, 0.085], [0.046, 0.09], [0, 0.09]], 8).translate(at.x, at.y, at.z), jar);
    piece.add(new CylinderGeometry(0.035, 0.035, 0.012, 8).translate(at.x, at.y + 0.066, at.z), optional(m, "TP_wax") ?? m("T_wax"));
    piece.add(new ConeGeometry(0.016, 0.07, 5).translate(at.x, at.y + 0.107, at.z), m("T_flame"));
  } else {
    piece.add(new CylinderGeometry(0.07, 0.07, 0.015, 6).translate(at.x, at.y + 0.0075, at.z), m("T_iron"));
    piece.add(new CylinderGeometry(0.03, 0.03, 0.13, 5).translate(at.x, at.y + 0.08, at.z), m("T_wax"));
    piece.add(new ConeGeometry(0.024, 0.09, 4).translate(at.x, at.y + 0.19, at.z), m("T_flame"));
  }
  piece.into(root);

  const light = new Object3D();
  light.name = `Light_${name}`;
  light.position.set(at.x, at.y + 0.55, at.z);
  light.userData.light = "candle";
  root.add(light);
}

/** A light anchor for a lamp (world.ts LIGHT_STYLES "lamp"): steady and warm, where a candle was. */
function lampLight(root: Object3D, name: string, at: Vector3): void {
  const light = new Object3D();
  light.name = `Light_${name}`;
  light.position.copy(at);
  light.userData.light = "lamp";
  root.add(light);
}

// ------------------------------------------------------------------------------------------ the owner's home kit

/** One shape of a kit piece, in the room's frame. */
interface KitPart {
  geometry: BufferGeometry;
  material: Material;
}

/** The kit pieces each loaded room carries, taken out of it the first time any is asked for. */
const kits = new WeakMap<Object3D, Map<string, KitPart[]>>();

/**
 * The owner's home kit's pieces that world.glb carries for the rooms built here (tools/blender/build_taproom.py
 * TEMPLATES: Tpl_Wardrobe, Tpl_Nightstand...), far under the floor. All of them are taken out of the room the first
 * time any is asked for, so none is ever drawn or merged where it waits.
 */
function kitOf(root: Object3D): Map<string, KitPart[]> {
  let kit = kits.get(root);
  if (kit) return kit;
  kit = new Map();
  root.updateMatrixWorld(true);
  const templates: Object3D[] = [];
  root.traverse((object) => {
    if (object.name.startsWith("Tpl_") && !object.parent?.name.startsWith("Tpl_")) templates.push(object);
  });
  for (const template of templates) {
    const parts: KitPart[] = [];
    template.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      const materials: Material[] = Array.isArray(object.material) ? object.material : [object.material];
      parts.push({ geometry: object.geometry.clone().applyMatrix4(object.matrixWorld), material: materials[0] });
    });
    kit.set(template.name.slice("Tpl_".length), parts);
    template.removeFromParent();
  }
  kits.set(root, kit);
  return kit;
}

/**
 * Adds a kit piece to `piece`, turned `turn` radians about the upright (the kit's pieces face south, +Z, as they
 * come) and stretched to fill the box from `min` to `max`. A null top keeps its height in proportion to its width
 * and depth. False if world.glb hasn't got the piece.
 */
function addKit(
  piece: Piece,
  root: Object3D,
  name: string,
  min: [number, number, number],
  max: [number, number | null, number],
  turn = 0,
): boolean {
  const parts = kitOf(root).get(name);
  if (!parts || parts.length === 0) return false;
  const shapes = parts.map(({ geometry, material }) => ({ geometry: geometry.clone().rotateY(turn), material }));
  const bounds = new Box3();
  for (const { geometry } of shapes) {
    geometry.computeBoundingBox();
    bounds.union(geometry.boundingBox!);
  }
  const size = bounds.getSize(new Vector3());
  const sx = (max[0] - min[0]) / size.x;
  const sz = (max[2] - min[2]) / size.z;
  const sy = max[1] === null ? (sx + sz) / 2 : (max[1] - min[1]) / size.y;
  for (const { geometry, material } of shapes) {
    geometry.translate(-bounds.min.x, -bounds.min.y, -bounds.min.z).scale(sx, sy, sz).translate(min[0], min[1], min[2]);
    piece.add(geometry, material);
  }
  return true;
}

// ------------------------------------------------------------------------------------------ the bedroom

/** The pub wall's picture (and the rooms' own, in its style) runs from the floor to the ceiling: one to a wall-height. */
const WALL_PICTURE = { tile: 1 / 3.2 };

/**
 * Cuts a doorway through the tavern's east wall and builds her bedroom behind it, and her bathroom past that.
 *
 * Since the taproom became a modern pub (2026-12-04) they are modern too, cosy and in the pub's family: painted
 * panelling and warm plaster, the pub's herringbone oak, a velvet bed under a linen duvet, a kit wardrobe and bedside
 * lamp, framed prints and sheer curtains. Everything she uses stands where it stood and blocks what it blocked.
 */
export function addBedroom(root: Object3D): void {
  const m = roomMaterials(root);
  const wall = m("TP_wall_bed");
  const oak = m("TP_oak");
  const walnut = m("TP_walnut");
  const black = m("TP_black");
  const brass = m("TP_brass");
  const paint = m("TP_paint_white");
  const linen = m("TP_linen");

  // The old east wall is one solid block; it comes back as two pieces either side of the doorway. Their taproom side
  // is under the pub's lining (world.glb's Pub_Lining); the bedroom side takes the bedroom's wall.
  root.getObjectByName("Wall_E")?.removeFromParent();
  const [x0, x1] = [EAST_WALL_X, EAST_WALL_X + WALL];
  new Piece("Wall_E_North", true)
    .add(box([x0, 0, -TAVERN_HALF_DEPTH], [x1, WALL_HEIGHT, -DOOR_HALF_WIDTH], WALL_PICTURE), wall)
    .into(root);
  new Piece("Wall_E_South", true)
    .add(box([x0, 0, DOOR_HALF_WIDTH], [x1, WALL_HEIGHT, EAST_WALL_PLANNED_FROM_Z], WALL_PICTURE), wall)
    .into(root);
  // The doorway: painted linings inside it, the wall over it, and a walnut casing on the bedroom side to match the
  // taproom's (world.glb's Door_Casing).
  new Piece("Doorway")
    .add(box([x0, DOOR_HEIGHT, -DOOR_HALF_WIDTH], [x1, WALL_HEIGHT, DOOR_HALF_WIDTH], WALL_PICTURE), wall)
    .add(box([x0, 0, -DOOR_HALF_WIDTH], [x1, DOOR_HEIGHT, -DOOR_HALF_WIDTH + 0.015]), paint)
    .add(box([x0, 0, DOOR_HALF_WIDTH - 0.015], [x1, DOOR_HEIGHT, DOOR_HALF_WIDTH]), paint)
    .add(box([x0, DOOR_HEIGHT - 0.015, -DOOR_HALF_WIDTH], [x1, DOOR_HEIGHT, DOOR_HALF_WIDTH]), paint)
    .add(box([x1, 0, -0.8], [x1 + 0.03, DOOR_HEIGHT + 0.2, -DOOR_HALF_WIDTH], { swap: true }), walnut)
    .add(box([x1, 0, DOOR_HALF_WIDTH], [x1 + 0.03, DOOR_HEIGHT + 0.2, 0.8], { swap: true }), walnut)
    .add(box([x1, DOOR_HEIGHT, -0.8], [x1 + 0.03, DOOR_HEIGHT + 0.2, 0.8]), walnut)
    .into(root);

  // A panelled door painted cream, hung on the south post, with a brass lever each side. Built round its hinge, so
  // turning it swings it open.
  const leaf = 2 * DOOR_HALF_WIDTH - 0.03;
  const door = new Piece(BEDROOM_DOOR_NAME).add(box([-0.022, 0.02, -leaf], [0.022, DOOR_HEIGHT - 0.04, -0.01]), paint);
  // Four raised panels on each face, two over two.
  for (const side of [-1, 1]) {
    const [a, b] = side < 0 ? [-0.03, -0.022] : [0.022, 0.03];
    for (const [y0, y1] of [[0.18, 0.98], [1.18, 2.1]]) {
      for (const [z0, z1] of [[-leaf + 0.12, -leaf / 2 - 0.05], [-leaf / 2 + 0.05, -0.12]]) {
        door.add(box([a, y0, z0], [b, y1, z1]), paint);
      }
    }
  }
  const hung = door
    .add(box([-0.04, 1.02, -leaf + 0.07], [0.04, 1.06, -leaf + 0.11]), brass)
    .add(box([0.04, 1.03, -leaf + 0.07], [0.06, 1.05, -leaf + 0.22]), brass)
    .add(box([-0.06, 1.03, -leaf + 0.07], [-0.04, 1.05, -leaf + 0.22]), brass)
    .into(root);
  hung.position.set(BEDROOM_DOOR_SPOT.x, 0, DOOR_HALF_WIDTH);

  // The room itself: the pub's oak floor, painted panelling under warm plaster, a dark beam along the window wall.
  const { minX, maxX, minZ, maxZ } = ROOM;
  new Piece("Bedroom_Floor").add(box([x0, -0.2, minZ - WALL], [maxX + WALL, 0, maxZ + WALL], { tile: 0.5 }), m("TP_floor")).into(root);
  new Piece("Bedroom_Wall_N", true)
    .add(box([minX, 0, minZ - WALL], [maxX + WALL, WALL_HEIGHT, minZ], WALL_PICTURE), wall)
    .into(root);
  // The east wall has a doorway through to the bathroom, between the ottoman and the desk.
  const [bathDoorMin, bathDoorMax] = BATHROOM_DOOR_Z;
  new Piece("Bedroom_Wall_E_North", true)
    .add(box([maxX, 0, minZ], [maxX + WALL, WALL_HEIGHT, bathDoorMin], WALL_PICTURE), wall)
    .into(root);
  new Piece("Bedroom_Wall_E_South", true)
    .add(box([maxX, 0, bathDoorMax], [maxX + WALL, WALL_HEIGHT, maxZ + WALL], WALL_PICTURE), wall)
    .into(root);
  new Piece("Bathroom_Doorway")
    .add(box([maxX, DOOR_HEIGHT, bathDoorMin], [maxX + WALL, WALL_HEIGHT, bathDoorMax], WALL_PICTURE), wall)
    .add(box([maxX, 0, bathDoorMin], [maxX + WALL, DOOR_HEIGHT, bathDoorMin + 0.015]), paint)
    .add(box([maxX, 0, bathDoorMax - 0.015], [maxX + WALL, DOOR_HEIGHT, bathDoorMax]), paint)
    .add(box([maxX, DOOR_HEIGHT - 0.015, bathDoorMin], [maxX + WALL, DOOR_HEIGHT, bathDoorMax]), paint)
    .add(box([maxX - 0.03, 0, bathDoorMin - 0.12], [maxX, DOOR_HEIGHT + 0.12, bathDoorMin], { swap: true }), walnut)
    .add(box([maxX - 0.03, 0, bathDoorMax], [maxX, DOOR_HEIGHT + 0.12, bathDoorMax + 0.12], { swap: true }), walnut)
    .add(box([maxX - 0.03, DOOR_HEIGHT, bathDoorMin - 0.12], [maxX, DOOR_HEIGHT + 0.12, bathDoorMax + 0.12]), walnut)
    .into(root);
  new Piece("Bedroom_Wall_S", true)
    .add(box([minX, 0, maxZ], [maxX, SILL_HEIGHT, maxZ + WALL], WALL_PICTURE), wall)
    .into(root);
  new Piece("Bedroom_Beams")
    .add(box([minX, WALL_HEIGHT - 0.28, minZ], [maxX, WALL_HEIGHT, minZ + 0.2], { tile: 0.5 }), m("TP_beam"))
    .into(root);

  // The window doesn't look onto the street (the tavern's front stands between, street.ts), so it has sheer curtains
  // drawn over it, lit by the day behind them, in a black steel frame on an oak sill.
  addSheerWindow(root, "Bedroom_Window", 7.65, 8.75, 1.15, 2.45, minZ, m);
  new Piece("Bedroom_Rug").add(box([7.9, 0, -1.2], [9.3, 0.02, 1.4], { fit: true }), m("TP_rug_soft")).into(root);

  addBed(root, m);

  // The bedside: the kit's nightstand with its lamp, lit like a lamp (the candle's place).
  const nightstand = new Piece("Bedroom_Nightstand", true);
  if (addKit(nightstand, root, "Nightstand", [8.92, 0, -2.4], [9.43, null, -1.92])) {
    nightstand.into(root);
    lampLight(root, "Bedside_Lamp", new Vector3(9.18, 1.25, -2.05));
  } else {
    nightstand.add(box([8.95, 0, -2.38], [9.4, 0.55, -1.95], { tile: 0.9 }), oak).add(box([8.92, 0.55, -2.4], [9.43, 0.6, -1.92]), walnut).into(root);
    candle(root, "Candle_Bedside", new Vector3(9.18, 0.6, -2.16), m);
  }

  // At the foot of the bed, an upholstered ottoman on oak legs, a brass tray with a candle on it and the journal.
  const velvet = m("TP_velvet");
  new Piece("Bedroom_Chest", true)
    .add(box([9.75, 0.08, -0.18], [10.6, 0.4, 0.34], { tile: 1 / 0.6 }), oak)
    .add(box([9.72, 0.4, -0.21], [10.63, 0.53, 0.37], { tile: 1 / 0.6 }), velvet)
    .add(box([9.77, 0, -0.16], [9.83, 0.08, -0.1]), black)
    .add(box([10.52, 0, -0.16], [10.58, 0.08, -0.1]), black)
    .add(box([9.77, 0, 0.26], [9.83, 0.08, 0.32]), black)
    .add(box([10.52, 0, 0.26], [10.58, 0.08, 0.32]), black)
    .add(new CylinderGeometry(0.11, 0.11, 0.008, 12).translate(10.45, 0.534, 0.1), brass)
    .into(root);
  candle(root, "Candle_Chest", new Vector3(10.45, 0.538, 0.1), m);

  // The journal on the ottoman: a red leather cover, cream pages showing on three sides, and a gold ribbon.
  const leather = flat("T_journal", 0x7a2418);
  new Piece(JOURNAL_NAME)
    .add(box([9.88, 0.53, -0.07], [10.26, 0.542, 0.21]), leather)
    .add(box([9.895, 0.542, -0.06], [10.25, 0.568, 0.2]), flat("T_pages", 0xe8dcb8))
    .add(box([9.88, 0.568, -0.07], [10.26, 0.58, 0.21]), leather)
    .add(box([9.875, 0.53, -0.07], [9.895, 0.58, 0.21]), leather)
    .add(box([10.12, 0.47, 0.205], [10.15, 0.575, 0.215]), flat("T_ribbon", 0xd9a93a))
    .into(root);

  // Her wardrobe against the west wall, doors facing into the room (the kit's, in walnut with brass pulls). Open it
  // to change her clothes.
  const closet = new Piece(CLOSET_NAME, true);
  if (!addKit(closet, root, "Wardrobe", [7.4, 0, -1.95], [8.0, 1.93, -0.75], Math.PI / 2)) {
    closet.add(box([7.42, 0, -1.92], [7.98, 1.93, -0.78], { tile: 0.9, swap: true }), walnut);
  }
  closet.into(root);

  // The desk in the south-east corner, an oak top on black steel legs, with the plans for the house spread out on it.
  const plans = new MeshStandardMaterial({ name: "T_blueprint", map: blueprintTexture(), roughness: 0.95 });
  const desk = new Piece(DESK_NAME, true)
    .add(box([9.5, 0.74, 1.32], [10.8, 0.8, 2.34], { tile: 1 / 1.2 }), oak)
    .add(box([9.72, 0.8, 1.45], [10.62, 0.812, 2.2], { fit: true }), plans);
  for (const [x, z] of [[9.56, 1.38], [10.68, 1.38], [9.56, 2.22], [10.68, 2.22]]) {
    desk.add(box([x + 0.02, 0, z + 0.02], [x + 0.06, 0.74, z + 0.06], { swap: true }), black);
  }
  desk.add(box([9.58, 0.68, 1.4], [10.72, 0.72, 1.44]), black).add(box([9.58, 0.68, 2.24], [10.72, 0.72, 2.28]), black);
  const roll = (z: number) => new CylinderGeometry(0.035, 0.035, 0.62, 6).rotateZ(Math.PI / 2).translate(10.16, 0.84, z);
  desk.add(roll(1.39), linen).add(roll(1.34), plans);
  desk.add(new CylinderGeometry(0.05, 0.045, 0.09, 8).translate(9.62, 0.845, 2.2), black);
  desk.into(root);

  // A floor lamp and a plant in the free south-west corner, and framed prints: over the bed, and by the door.
  const corner = new Piece("Bedroom_Corner");
  addKit(corner, root, "FloorLamp", [7.55, 0, 1.92], [7.98, null, 2.35]);
  addKit(corner, root, "Plant", [8.55, 0, 2.02], [8.9, null, 2.37]);
  corner.into(root);
  const prints = new Piece("Bedroom_Prints");
  framedPrint(prints, m("TP_poster_castle"), black, "north", 10.17, 1.62, minZ, 0.62, 0.78);
  framedPrint(prints, m("TP_poster_hops"), black, "east", 1.65, 1.6, minX, 0.5, 0.66);
  prints.into(root);

  addBathroom(root, m);
}

/** A picture in a thin black frame, hung on a wall facing into the room ("north": on a north wall, facing south). */
function framedPrint(piece: Piece, picture: Material, frame: Material, wall: "north" | "east", along: number, y: number, at: number, w: number, h: number): void {
  const [a0, a1, y0, y1] = [along - w / 2, along + w / 2, y - h / 2, y + h / 2];
  if (wall === "north") {
    piece.add(box([a0, y0, at], [a1, y1, at + 0.025]), frame);
    piece.add(box([a0 + 0.035, y0 + 0.035, at + 0.025], [a1 - 0.035, y1 - 0.035, at + 0.028], { fit: true }), picture);
  } else {
    piece.add(box([at, y0, a0], [at + 0.025, y1, a1]), frame);
    piece.add(box([at + 0.025, y0 + 0.035, a0 + 0.035], [at + 0.028, y1 - 0.035, a1 - 0.035], { fit: true }), picture);
  }
}

/**
 * A window in a north wall that doesn't look onto the street: sheer curtains drawn over its glass, glowing with the
 * day behind them (TP_sheer glows with the sky, main.ts), or frosted glass (TP_frosted) in a bathroom; a black steel
 * frame with a bar across, and a sill. Facing south into the room from the wall's face at `wallZ`.
 */
export function addSheerWindow(
  root: Object3D, name: string, minX: number, maxX: number, minY: number, maxY: number, wallZ: number,
  m: (name: string) => Material, glass = "TP_sheer", sill = "TP_oak",
): Object3D {
  const black = m("TP_black");
  const mid = (minY + maxY) / 2;
  return new Piece(name)
    .add(box([minX, minY, wallZ - 0.02], [maxX, maxY, wallZ + 0.02], { fit: true }), m(glass))
    .add(box([minX - 0.06, minY - 0.06, wallZ], [minX, maxY + 0.06, wallZ + 0.04]), black)
    .add(box([maxX, minY - 0.06, wallZ], [maxX + 0.06, maxY + 0.06, wallZ + 0.04]), black)
    .add(box([minX, maxY, wallZ], [maxX, maxY + 0.06, wallZ + 0.04]), black)
    .add(box([minX, mid - 0.015, wallZ + 0.02], [maxX, mid + 0.015, wallZ + 0.04]), black)
    .add(box([minX - 0.1, minY - 0.09, wallZ - 0.02], [maxX + 0.1, minY - 0.06, wallZ + 0.14], { tile: 1 / 1.2 }), m(sill))
    .into(root);
}

/** Her bed, head against the north wall: a channel-tufted velvet headboard, an oak frame, a linen duvet, a knit throw. */
function addBed(root: Object3D, m: (name: string) => Material): void {
  const linen = m("TP_linen");
  const duvet = m("TP_duvet");
  const knit = m("TP_knit");
  new Piece(BED_NAME, true)
    .add(box([9.55, 0, -2.4], [10.8, 1.05, -2.3], { tile: 1 / 0.6 }), m("TP_velvet"))
    .add(box([9.6, 0, -2.3], [10.75, 0.06, -0.35]), m("TP_black"))
    .add(box([9.56, 0.06, -2.3], [10.79, 0.3, -0.3], { tile: 1 / 1.2 }), m("TP_oak"))
    .add(box([9.63, 0.3, -2.3], [10.72, 0.48, -0.36]), linen)
    // The duvet, turned down at the top and falling over the sides.
    .add(box([9.58, 0.3, -1.92], [10.77, 0.55, -0.33]), duvet)
    .add(box([9.6, 0.48, -2.0], [10.75, 0.58, -1.84]), duvet)
    // Two pillows, and a rust cushion leaning on them.
    .add(box([9.68, 0.48, -2.27], [10.14, 0.63, -1.96]), linen)
    .add(box([10.21, 0.48, -2.27], [10.67, 0.63, -1.96]), linen)
    .add(box([-0.16, -0.12, -0.05], [0.16, 0.12, 0.05]).rotateX(-0.4).translate(10.17, 0.7, -1.9), m("TP_pillow_rust"))
    // The throw across the foot, hanging down both sides.
    .add(box([9.565, 0.55, -0.95], [10.785, 0.575, -0.55], { tile: 2 }), knit)
    .add(box([9.555, 0.28, -0.95], [9.575, 0.575, -0.55], { tile: 2 }), knit)
    .add(box([10.775, 0.28, -0.95], [10.795, 0.575, -0.55], { tile: 2 }), knit)
    .into(root);
}

// ------------------------------------------------------------------------------------------ the bathroom

/** Inside of the bathroom, through the bedroom's east wall. */
const BATHROOM = { minX: ROOM.maxX + WALL, maxX: 13.6, minZ: ROOM.minZ, maxZ: ROOM.maxZ };

/**
 * Her own bathroom, through a doorway in the bedroom's east wall, modern since 2026-12-04: white metro tiles under
 * sage plaster, a black and white checkerboard floor, the kit's bath under a frosted window with a shower over it, a
 * walnut vanity with a round mirror on the east wall, a toilet in the corner, a teak bench with towels along the sill,
 * and an oak barn door slid back beside the doorway. Only the bath is the outlined, solid bath; the rest blocks as
 * the old fittings did.
 */
function addBathroom(root: Object3D, m: (name: string) => Material): void {
  const tiles = m("TP_tile_wall");
  const { minX, maxX, minZ, maxZ } = BATHROOM;

  new Piece("Bathroom_Floor").add(box([minX, -0.2, minZ - WALL], [maxX + WALL, 0, maxZ + WALL], { tile: 1 / 1.2 }), m("TP_tile_floor")).into(root);
  new Piece("Bathroom_Wall_N", true)
    .add(box([minX, 0, minZ - WALL], [maxX + WALL, WALL_HEIGHT, minZ], WALL_PICTURE), tiles)
    .into(root);
  new Piece("Bathroom_Wall_E", true)
    .add(box([maxX, 0, minZ], [maxX + WALL, WALL_HEIGHT, maxZ + WALL], WALL_PICTURE), tiles)
    .into(root);
  new Piece("Bathroom_Wall_S", true)
    .add(box([minX, 0, maxZ], [maxX, SILL_HEIGHT, maxZ + WALL], WALL_PICTURE), tiles)
    .into(root);
  // The bedroom's wall seen from in here: tiled, a lining over it either side of the doorway and above it.
  const [doorMin, doorMax] = BATHROOM_DOOR_Z;
  const lining = 0.012;
  new Piece("Bathroom_Lining")
    .add(box([minX, 0, minZ], [minX + lining, WALL_HEIGHT, doorMin], WALL_PICTURE), tiles)
    .add(box([minX, 0, doorMax], [minX + lining, WALL_HEIGHT, maxZ], WALL_PICTURE), tiles)
    .add(box([minX, DOOR_HEIGHT, doorMin], [minX + lining, WALL_HEIGHT, doorMax], WALL_PICTURE), tiles)
    .into(root);
  new Piece("Bathroom_Beams")
    .add(box([minX, WALL_HEIGHT - 0.28, minZ], [maxX, WALL_HEIGHT, minZ + 0.2], { tile: 0.5 }), m("TP_beam"))
    .into(root);
  addSheerWindow(root, "Bathroom_Window", 11.8, 12.9, 1.15, 2.45, minZ, m, "TP_frosted", "TP_slate");

  root.add(addTub(root, m));
  addBathroomFittings(root, m);
}

/** The bath itself, the kit's tub, filling the old tub's footprint exactly; and a shower over it, on the wall. */
function addTub(root: Object3D, m: (name: string) => Material): Object3D {
  const bath = new Piece(BATH_NAME, true);
  if (!addKit(bath, root, "Bathtub", [11.6163, 0, -2.345], [13.452, null, -1.535])) {
    bath
      .add(box([11.62, 0, -2.345], [13.45, 0.58, -1.535]), m("TP_porcelain"))
      .add(box([11.7, 0.58, -2.27], [13.37, 0.6, -1.61]), m("TP_water"));
  }
  // The shower: a chrome riser on the north wall at the east end, a rain head on an arm, and its mixer.
  const steel = m("TP_steel");
  const [sx, wallZ] = [13.25, BATHROOM.minZ];
  new Piece("Bath_Shower")
    .add(new CylinderGeometry(0.014, 0.014, 1.35, 8).translate(sx, 1.4, wallZ + 0.05), steel)
    .add(new CylinderGeometry(0.012, 0.012, 0.3, 8).rotateX(Math.PI / 2).translate(sx, 2.06, wallZ + 0.2), steel)
    .add(new CylinderGeometry(0.12, 0.12, 0.02, 16).translate(sx, 2.04, wallZ + 0.35), steel)
    .add(box([sx - 0.09, 0.95, wallZ], [sx + 0.09, 1.05, wallZ + 0.05]), steel)
    .into(root);
  return bath.group;
}

/** Everything else in the bathroom. */
function addBathroomFittings(root: Object3D, m: (name: string) => Material): void {
  const { minX, maxX, maxZ } = BATHROOM;
  const oak = m("TP_oak");
  const walnut = m("TP_walnut");
  const black = m("TP_black");
  const brass = m("TP_brass");
  const steel = m("TP_steel");
  const porcelain = m("TP_porcelain");
  const white = m("TP_towel_white");
  const sage = m("TP_towel_sage");

  // A bath mat on the tiles where she steps out of the bath.
  new Piece("Bath_Mat").add(box([BATH_SPOT.x - 0.35, 0, -1.5], [BATH_SPOT.x + 0.35, 0.015, -1.12]), sage).into(root);

  // An oak barn door slid back on its black rail, against the wall south of the doorway.
  const [doorMin, doorMax] = BATHROOM_DOOR_Z;
  const curtain = new Piece("Bathroom_Curtain")
    .add(box([minX + 0.02, DOOR_HEIGHT + 0.04, doorMin - 0.1], [minX + 0.035, DOOR_HEIGHT + 0.08, doorMax + 0.95]), black)
    .add(box([minX + 0.035, 0.02, doorMax + 0.04], [minX + 0.07, DOOR_HEIGHT + 0.02, doorMax + 0.9], { tile: 1 / 1.2, swap: true }), oak);
  for (const y of [0.5, 1.2, 1.9]) curtain.add(box([minX + 0.07, y, doorMax + 0.06], [minX + 0.075, y + 0.04, doorMax + 0.88]), oak);
  curtain.add(box([minX + 0.075, 0.95, doorMax + 0.08], [minX + 0.095, 1.25, doorMax + 0.11]), black);
  curtain.into(root);

  // In the south-east corner (the old stove's place, and its footprint): a toilet against the east wall, a tiled
  // ledge boxing in its cistern with a plant on it, a chrome pedal bin beside it. A warm wall light over it.
  const stove = { minX: 12.92, maxX, minZ: 1.7, maxZ };
  const corner = new Piece("Bath_Stove", true)
    .add(box([13.38, 0, stove.minZ], [stove.maxX, 1.0, stove.maxZ], WALL_PICTURE), m("TP_tile_wall"))
    .add(box([13.36, 1.0, stove.minZ], [stove.maxX, 1.03, stove.maxZ], { tile: 1 }), m("TP_slate"));
  if (!addKit(corner, root, "Toilet", [stove.minX, 0, 1.94], [13.38, null, 2.36], -Math.PI / 2)) {
    corner.add(box([stove.minX, 0, 1.94], [13.38, 0.42, 2.36]), porcelain);
  }
  corner
    .add(new CylinderGeometry(0.1, 0.09, 0.3, 10).translate(13.26, 0.15, 1.8), steel)
    .add(new CylinderGeometry(0.1, 0.1, 0.02, 10).translate(13.26, 0.31, 1.8), black);
  addKit(corner, root, "Plant", [13.4, 1.03, 2.05], [13.6, null, 2.35]);
  corner.into(root);
  lampLight(root, "Bath_Stove", new Vector3(12.6, 2.2, 1.9));

  // A walnut vanity hung on the east wall, a white basin top with a chrome tap, and the kit's round mirror over it.
  const stand = new Piece("Bath_Washstand", true)
    .add(box([13.15, 0.2, -0.33], [maxX, 0.8, 0.43], { tile: 1 }), walnut)
    .add(box([13.12, 0.8, -0.35], [maxX, 0.86, 0.45]), porcelain)
    .add(box([13.14, 0.45, -0.3], [13.15, 0.48, 0.4]), brass)
    .add(turned([[0.0, 0], [0.12, 0.005], [0.16, 0.05], [0.17, 0.11], [0.155, 0.11], [0.14, 0.06], [0.1, 0.02], [0, 0.015]], 16).translate(13.35, 0.86, 0.05), porcelain)
    .add(new CylinderGeometry(0.013, 0.013, 0.24, 8).translate(13.55, 0.98, 0.05), steel)
    .add(new CylinderGeometry(0.011, 0.011, 0.14, 8).rotateZ(Math.PI / 2).translate(13.49, 1.09, 0.05), steel)
    .add(new CylinderGeometry(0.02, 0.02, 0.05, 8).translate(13.55, 0.89, 0.15), steel);
  if (!addKit(stand, root, "Mirror", [13.56, 1.12, -0.28], [maxX, 1.8, 0.38], -Math.PI / 2)) {
    stand.add(box([maxX - 0.02, 1.18, -0.16], [maxX, 1.8, 0.26]), m("TP_mirror"));
  }
  stand.into(root);

  // A slatted teak bench along the south sill on black legs, with towels folded on it and a sponge.
  const bench = new Piece("Bath_Bench", true);
  for (let i = 0; i < 5; i++) {
    const z0 = 1.98 + i * 0.075;
    bench.add(box([11.45, 0.4, z0], [12.65, 0.46, z0 + 0.06], { tile: 1 / 1.2 }), oak);
  }
  for (const x of [11.52, 12.52]) bench.add(box([x, 0, 2.0], [x + 0.06, 0.4, 2.32]), black);
  bench
    .add(box([11.6, 0.46, 2.04], [11.95, 0.52, 2.3]), white)
    .add(box([11.62, 0.52, 2.05], [11.93, 0.58, 2.29]), white)
    .add(box([11.64, 0.58, 2.06], [11.91, 0.63, 2.28]), sage)
    .add(new CylinderGeometry(0.06, 0.07, 0.07, 6).scale(1.3, 1, 1).translate(12.3, 0.495, 2.16), flat("T_sponge", 0xc9a85a))
    .into(root);

  // By the door: a brass rail of hooks with towels, and a floating oak shelf over it with oils and a candle.
  const wall = minX + 0.012;
  const pegs = new Piece("Bath_Pegs")
    .add(box([wall, 1.42, -1.45], [wall + 0.03, 1.5, -0.55]), walnut)
    .add(box([wall, 1.0, -0.42], [wall + 0.2, 1.04, 0.1], { tile: 1 / 1.2 }), oak);
  for (const pz of [-1.33, -1.0, -0.7]) {
    pegs.add(new CylinderGeometry(0.01, 0.01, 0.09, 6).rotateZ(Math.PI / 2).translate(wall + 0.07, 1.46, pz), brass);
  }
  pegs
    .add(box([wall + 0.06, 0.82, -1.44], [wall + 0.1, 1.48, -1.2]), white)
    .add(box([wall + 0.06, 0.95, -1.12], [wall + 0.1, 1.48, -0.88]), sage)
    .add(turned([[0.04, 0], [0.042, 0.12], [0.016, 0.16], [0.014, 0.21], [0, 0.21]], 8).translate(wall + 0.11, 1.04, -0.08), m("TP_glass_green"))
    .add(turned([[0.05, 0], [0.052, 0.07], [0.02, 0.1], [0.018, 0.13], [0, 0.13]], 8).translate(wall + 0.12, 1.04, 0.03), m("TP_glass_amber"))
    .into(root);
  candle(root, "Candle_Bath", new Vector3(wall + 0.12, 1.04, -0.3), m);
}

/** A blue sheet with a white grid and the outline of a floor plan on it. */
function blueprintTexture(): CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("No 2D canvas for the blueprint");
  g.fillStyle = "#17477f";
  g.fillRect(0, 0, size, size);
  g.fillStyle = "#3f77b4";
  for (let at = 8; at < size; at += 16) {
    g.fillRect(at, 0, 1, size);
    g.fillRect(0, at, size, 1);
  }
  g.strokeStyle = "#e4eefa";
  g.lineWidth = 3;
  g.strokeRect(20, 28, 88, 72);
  g.beginPath();
  g.moveTo(66, 28);
  g.lineTo(66, 62);
  g.moveTo(66, 78);
  g.lineTo(66, 100);
  g.moveTo(20, 66);
  g.lineTo(48, 66);
  g.stroke();
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** The front door, left as its own object so it can swing. */
export const FRONT_DOOR_NAME = "Door";
/** The door's hinge, on its east side, so it opens away from the tables. */
export const FRONT_DOOR_HINGE = new Vector3(-0.85, 0, -4.97);
/** How far the door turns to open, swinging into the room where the camera can see it. */
export const FRONT_DOOR_OPEN_ANGLE = Math.PI / 2;

/** The scrap bin, kept whole so it can be outlined. */
export const BIN_NAME = "Bin";
/** Where the bin stands: on the floor by the north wall, between the front door and the bar's back shelf. */
export const BIN_SPOT = new Vector3(0.2, 0, -4.45);

/**
 * A wooden scrap tub with iron hoops, for throwing away whatever you picked up by mistake. Since the taproom became a
 * modern pub (2026-12-04) world.glb has the bin itself (a steel pedal bin, tools/blender/build_taproom.py), in the
 * same spot and footprint; this builds the old tub only for a world.glb without one.
 */
export function addBin(root: Object3D): void {
  if (root.getObjectByName(BIN_NAME)) return;
  const m = roomMaterials(root);
  const scraps = flat("T_scraps", 0x2a1d12);
  const { x, z } = BIN_SPOT;
  new Piece(BIN_NAME, true)
    .add(new CylinderGeometry(0.27, 0.22, 0.6, 10, 1, true).translate(x, 0.3, z), m("T_wood"))
    .add(new CylinderGeometry(0.22, 0.22, 0.02, 10).translate(x, 0.01, z), m("T_wood"))
    .add(new CylinderGeometry(0.25, 0.25, 0.02, 10).translate(x, 0.48, z), scraps)
    .add(new CylinderGeometry(0.235, 0.235, 0.05, 10, 1, true).translate(x, 0.12, z), m("T_iron"))
    .add(new CylinderGeometry(0.275, 0.275, 0.05, 10, 1, true).translate(x, 0.56, z), m("T_iron"))
    .into(root);
}

/** The wash tub, kept whole so it can be outlined. */
export const WASH_TUB_NAME = "Wash_Tub";
/** Where the tub stands: on the floor past the east end of the bar, just south of the barrels. */
export const WASH_TUB_SPOT = new Vector3(6.4, 0, -2.2);

/**
 * A half-barrel of soapy water, where dirty cups and dishes get scrubbed. The modern pub's world.glb has its own (a
 * sink unit, tools/blender/build_taproom.py), in the same spot and footprint; this builds the tub only without one.
 */
export function addWashTub(root: Object3D): void {
  if (root.getObjectByName(WASH_TUB_NAME)) return;
  const m = roomMaterials(root);
  const water = flat("T_washwater", 0x7f9aa0);
  const suds = flat("T_suds", 0xe8e4d6);
  const { x, z } = WASH_TUB_SPOT;
  const tub = new Piece(WASH_TUB_NAME, true)
    .add(new CylinderGeometry(0.34, 0.28, 0.55, 12, 1, true).translate(x, 0.275, z), m("T_wood"))
    .add(new CylinderGeometry(0.28, 0.28, 0.02, 12).translate(x, 0.01, z), m("T_wood"))
    .add(new CylinderGeometry(0.31, 0.31, 0.02, 12).translate(x, 0.46, z), water)
    .add(new CylinderGeometry(0.295, 0.295, 0.05, 12, 1, true).translate(x, 0.12, z), m("T_iron"))
    .add(new CylinderGeometry(0.345, 0.345, 0.05, 12, 1, true).translate(x, 0.5, z), m("T_iron"));
  for (const [dx, dz, size] of [[-0.12, 0.08, 0.09], [0.1, -0.1, 0.07], [0.05, 0.13, 0.06], [-0.04, -0.03, 0.05]]) {
    tub.add(new CylinderGeometry(size, size, 0.03, 7).translate(x + dx, 0.48, z + dz), suds);
  }
  tub.into(root);
}

/** The crates the bread basket used to sit on, which the bakery corner replaces. */
const BAKERY_REPLACES = ["Crate_0", "Crate_1", "Crate_2"];
/** The bread oven's plinth in the south-west corner, against the west wall. Its top is the oven floor. */
const OVEN = { minX: -7.0, maxX: -5.85, minZ: 3.1, maxZ: 4.95, top: 0.8 };
/** The middle of the dome, and of the mouth that faces into the room. */
const OVEN_MID = { x: -6.42, z: 4.03 };
const OVEN_RADIUS = 0.56;

/** Stretches a shape's texture coordinates, so a texture wrapped round a curve keeps its scale. */
function scaleUv(geometry: BufferGeometry, u: number, v: number): BufferGeometry {
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v);
  return geometry;
}

/** A shape turned round the upright axis, from (radius, height) pairs listed bottom to top. */
export function turned(profile: [number, number][], sides: number): LatheGeometry {
  return new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), sides);
}

const LOAF: [number, number][] = [[0.07, 0], [0.1, 0.04], [0.06, 0.08], [0.012, 0.095], [0, 0.096]];
const SACK: [number, number][] = [
  [0.2, 0], [0.25, 0.12], [0.26, 0.32], [0.22, 0.48], [0.12, 0.56], [0.06, 0.6], [0.08, 0.66], [0.03, 0.7], [0, 0.7],
];

/**
 * A baker's corner where the crates stood: a domed brick bread oven with its fire showing in the mouth and
 * firewood stacked underneath, the table the bread basket sits on, flour sacks and a peel against the wall.
 * The basket itself stays in props.glb, where it was, so taking bread works as before.
 *
 * In the modern pub (2026-12-04, world.glb's TP_ materials) it's a wood-fired pizza oven: the plinth in the
 * chimney breast's brick, the dome in copper mosaic, a round steel flue, a slate ledge and a steel prep table.
 * Same shapes and footprints as before.
 */
export function addBakery(root: Object3D): void {
  const m = roomMaterials(root);
  const pub = roomMaterialsIfAny(root);
  for (const name of BAKERY_REPLACES) root.getObjectByName(name)?.removeFromParent();
  const pubBrick = pub("TP_brick");
  const brick = { tile: pubBrick ? 1 / 1.2 : 0.7 };
  const hearth = pubBrick ?? m("T_hearth");
  const mosaic = pub("TP_mosaic");
  const steel = pub("TP_steel");
  const soot = m("T_soot");
  const loaf = flat("T_loaf", 0xb8752f);
  const flour = flat("T_flour", 0xe9e3d3);
  const burlap = flat("T_burlap", 0xa88a5c);
  const twine = flat("T_twine", 0x5e4a2e);

  const { minX, maxX, minZ, maxZ, top } = OVEN;
  const store = { minX: -6.6, minZ: minZ + 0.25, maxZ: maxZ - 0.25 };
  const oven = new Piece("Bread_Oven", true)
    // The plinth, open at the front underneath to keep the firewood dry.
    .add(box([minX, 0.55, minZ], [maxX, top, maxZ], brick), hearth)
    .add(box([minX, 0, minZ], [maxX, 0.55, store.minZ], brick), hearth)
    .add(box([minX, 0, store.maxZ], [maxX, 0.55, maxZ], brick), hearth)
    .add(box([minX, 0, store.minZ], [store.minX, 0.55, store.maxZ], brick), hearth)
    .add(box([store.minX, 0, store.minZ], [store.minX + 0.02, 0.55, store.maxZ]), soot)
    .add(box([store.minX, 0, store.minZ], [maxX, 0.01, store.maxZ]), soot);
  const logs: [number, number][] = [
    [-6.48, 0.075], [-6.33, 0.075], [-6.18, 0.075], [-6.03, 0.075],
    [-6.405, 0.205], [-6.255, 0.205], [-6.105, 0.205],
    [-6.33, 0.335], [-6.18, 0.335],
  ];
  logs.forEach(([x, y], i) => {
    const shift = ((i * 37) % 7) / 7 - 0.5;
    oven.add(new CylinderGeometry(0.075, 0.075, 1.15, 6).rotateX(Math.PI / 2).translate(x, y, OVEN_MID.z + shift * 0.1), m("T_bark"));
  });

  // The dome, with a brick collar round the mouth and a ledge for the peel to rest on.
  const dome = turned([[OVEN_RADIUS, 0], [0.54, 0.17], [0.48, 0.34], [0.36, 0.48], [0.19, 0.58], [0, 0.62]], 10);
  oven.add((mosaic ? scaleUv(dome, 6, 1.3) : scaleUv(dome, 4, 1)).translate(OVEN_MID.x, top, OVEN_MID.z), mosaic ?? hearth);
  const mouthX = maxX + 0.07;
  oven
    .add(box([mouthX - 0.26, top, OVEN_MID.z - 0.3], [mouthX, top + 0.52, OVEN_MID.z + 0.3], brick), hearth)
    .add(box([maxX - 0.02, top - 0.06, OVEN_MID.z - 0.34], [maxX + 0.18, top + 0.02, OVEN_MID.z + 0.34]), pub("TP_slate") ?? m("T_stone"))
    .add(box([mouthX - 0.01, top + 0.02, OVEN_MID.z - 0.18], [mouthX + 0.01, top + 0.27, OVEN_MID.z + 0.18]), soot)
    .add(new CylinderGeometry(0.18, 0.18, 0.02, 8, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).translate(mouthX, top + 0.27, OVEN_MID.z), soot)
    // The fire glowing at the back of the mouth.
    .add(box([mouthX + 0.01, top + 0.02, OVEN_MID.z - 0.14], [mouthX + 0.02, top + 0.09, OVEN_MID.z + 0.14]), m("T_flame"))
    .add(box([mouthX + 0.01, top + 0.09, OVEN_MID.z - 0.06], [mouthX + 0.02, top + 0.14, OVEN_MID.z + 0.08]), m("T_flame"));
  // The flue, running from the back of the dome up the wall to the beams: a steel pipe in the pub, else brick.
  if (steel) {
    const length = WALL_HEIGHT - (top + 0.4);
    oven.add(new CylinderGeometry(0.13, 0.13, length, 12).translate(minX + 0.21, top + 0.4 + length / 2, OVEN_MID.z), steel);
  } else {
    oven.add(box([minX + 0.02, top + 0.4, OVEN_MID.z - 0.2], [minX + 0.4, WALL_HEIGHT, OVEN_MID.z + 0.2], brick), hearth);
  }
  // Fresh loaves cooling on the plinth in front of the dome.
  for (const [x, z] of [[-6.62, 3.27], [-6.36, 3.24], [-6.1, 3.28]]) {
    oven.add(turned(LOAF, 7).translate(x, top, z), loaf);
  }
  oven.into(root);

  const light = new Object3D();
  light.name = "Light_Oven";
  light.position.set(mouthX + 0.45, top + 0.25, OVEN_MID.z);
  light.userData.light = "oven";
  root.add(light);

  // The baker's table, with the bread basket at its west end and dough being worked at the east.
  const steelTile = { tile: 1 / 0.6 };
  const table = new Piece("Baker_Table", true)
    .add(box([-5.7, 0.74, 3.95], [-4.4, 0.8, 4.75], steel ? steelTile : { tile: 0.7 }), steel ?? m("T_tabletop"))
    .add(box([-5.66, 0.16, 3.99], [-4.44, 0.2, 4.71], steel ? steelTile : { tile: 0.8 }), steel ?? m("T_wood"));
  for (const [x, z] of [[-5.66, 3.99], [-4.52, 3.99], [-5.66, 4.63], [-4.52, 4.63]]) {
    table.add(box([x, 0, z], [x + 0.08, 0.74, z + 0.08], steel ? steelTile : { swap: true }), steel ?? m("T_wood"));
  }
  table
    .add(box([-4.82, 0.8, 4.05], [-4.45, 0.803, 4.65]), flour)
    .add(turned([[0.1, 0], [0.11, 0.03], [0.07, 0.06], [0, 0.065]], 7).translate(-4.62, 0.803, 4.45), flour)
    .add(new CylinderGeometry(0.03, 0.03, 0.26, 6).rotateZ(Math.PI / 2).translate(-4.63, 0.833, 4.16), m("T_tabletop"))
    .add(new CylinderGeometry(0.012, 0.012, 0.36, 4).rotateZ(Math.PI / 2).translate(-4.63, 0.833, 4.16), m("T_wood"))
    .add(scaleUv(turned(SACK, 8), 2, 1).scale(0.8, 0.6, 0.8).translate(-5.05, 0.2, 4.35), burlap)
    .add(new CylinderGeometry(0.06, 0.06, 0.03, 6).translate(-5.05, 0.2 + 0.6 * 0.6, 4.35), twine);
  table.into(root);

  // Flour sacks and the baker's peel, against the west wall north of the oven.
  const corner = new Piece("Bakery_Corner", true);
  for (const [x, z, height] of [[-6.66, 2.42, 1], [-6.2, 2.32, 0.82]]) {
    corner
      .add(scaleUv(turned(SACK, 8), 2, 1).scale(1, height, 1).translate(x, 0, z), burlap)
      .add(new CylinderGeometry(0.07, 0.07, 0.03, 6).translate(x, 0.6 * height, z), twine);
  }
  const lean = 0.22;
  corner
    .add(box([-0.012, 0.02, -0.15], [0.012, 0.36, 0.15], { tile: 2 }).rotateZ(lean).translate(-6.62, 0, 2.93), m("T_crate"))
    .add(new CylinderGeometry(0.022, 0.022, 1.25, 5).translate(0, 0.36 + 0.625, 0).rotateZ(lean).translate(-6.62, 0, 2.93), m("T_wood"));
  corner.into(root);
}

/** One face of the sign: a word painted on a plank, OPEN in green or CLOSED in red. */
function signFaceTexture(word: string, ink: string): CanvasTexture {
  const [w, h] = [256, 112];
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("No 2D canvas for the sign");
  g.fillStyle = "#c9a46a";
  g.fillRect(0, 0, w, h);
  // Grain, and a painted border.
  for (let y = 6; y < h; y += 9) {
    g.fillStyle = y % 2 ? "rgba(90,55,20,0.12)" : "rgba(255,235,190,0.1)";
    g.fillRect(0, y, w, 2);
  }
  g.strokeStyle = ink;
  g.lineWidth = 7;
  g.strokeRect(9, 9, w - 18, h - 18);
  g.fillStyle = ink;
  g.font = "bold 58px Georgia, 'Times New Roman', serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(word, w / 2, h / 2 + 3);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** The sign's plank, kept as its own object so it can spin round on its hook. */
export const SIGN_BOARD_NAME = "Sign_Board";

/**
 * A wooden OPEN / CLOSED sign hanging on two cords from an iron hook, with its origin at the hook. CLOSED faces the
 * room at rest; turn its board (SIGN_BOARD_NAME) half a turn about Y and OPEN faces the room.
 */
export function makeSign(): Object3D {
  const [halfW, top, bottom, depth] = [0.42, -0.18, -0.54, 0.03];
  const wood = flat("T_sign_wood", 0x6b4425);
  const iron = flat("T_sign_iron", 0x2b2b2e);
  const cord = flat("T_sign_cord", 0x8a7350);
  const face = (word: string, ink: string) =>
    new MeshStandardMaterial({ name: `T_sign_${word.toLowerCase()}`, map: signFaceTexture(word, ink), roughness: 0.9 });
  const sign = new Group();
  sign.name = "Sign";
  // The hook: a nail into the wall with a little upturned tip.
  sign.add(new Mesh(new CylinderGeometry(0.012, 0.012, 0.07, 5).rotateX(Math.PI / 2).translate(0, 0, -0.01), iron));
  sign.add(new Mesh(new CylinderGeometry(0.009, 0.009, 0.03, 5).translate(0, 0.012, 0.022), iron));

  const board = new Group();
  board.name = SIGN_BOARD_NAME;
  // The two cords, from the hook down to either top corner.
  for (const side of [-1, 1]) {
    const [x, y] = [side * (halfW - 0.05), top];
    const length = Math.hypot(x, y);
    const strand = new CylinderGeometry(0.006, 0.006, length, 4).rotateZ(Math.atan2(x, -y)).translate(x / 2, y / 2, 0);
    board.add(new Mesh(strand, cord));
  }
  board.add(new Mesh(box([-halfW, bottom, -depth / 2], [halfW, top, depth / 2], { tile: 2 }), wood));
  // The painted faces, a hair proud of the plank: CLOSED toward the room (+Z), OPEN on the back.
  const [faceW, faceH] = [halfW * 2 - 0.03, top - bottom - 0.03];
  const middle = (top + bottom) / 2;
  const closed = new Mesh(new PlaneGeometry(faceW, faceH).translate(0, middle, depth / 2 + 0.002), face("CLOSED", "#8e1f17"));
  const open = new Mesh(new PlaneGeometry(faceW, faceH).rotateY(Math.PI).translate(0, middle, -depth / 2 - 0.002), face("OPEN", "#2f6b2a"));
  board.add(closed, open);
  sign.add(board);
  sign.traverse((object) => (object.name ||= "Sign_Part"));
  return sign;
}

/**
 * The taproom as built from public/models/world.glb (since 2026-12-04 a modern pub, tools/blender/build_taproom.py),
 * set up the way main.ts sets it up. A rebuilt room must keep every place the game stands, walks and serves where it
 * was: the stations' footprints, the furniture's spots, the lights' kinds, the materials the rest of the tavern
 * borrows by name.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { Box3, Mesh, type Material, type Object3D } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { addBakery, addBedroom, addBin, addWashTub, roomMaterialsIfAny } from "../src/game/furnishings";
import { addStairHall, addUpstairs } from "../src/game/upstairs";
import { FRONT_DOOR, openFrontDoorway } from "../src/game/threshold";
import { addStoryProps, STORY_PIECES } from "../src/game/storyprops";
import { buildCloseShell } from "../src/game/closeview";
import { claimFurniture, HouseView } from "../src/game/houseview";
import { setupWorld, type World } from "../src/game/world";
import { cloneLayout, HousePlan } from "../src/game/house";
import type { Rect } from "../src/game/collision";

/** world.glb without its pictures (Node can't decode them); its materials keep their names. */
async function loadRoom(): Promise<Object3D> {
  // Node's file reading, by a name the type checker doesn't follow (the project has no Node types).
  const fs: { readFileSync(path: string): Uint8Array } = await import(/* @vite-ignore */ ["node", "fs"].join(":"));
  const file = new Uint8Array(fs.readFileSync("public/models/world.glb"));
  const view = new DataView(file.buffer);
  const length = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + length)));
  delete json.images;
  delete json.textures;
  delete json.samplers;
  for (const m of json.materials ?? []) {
    if (m.pbrMetallicRoughness) delete m.pbrMetallicRoughness.baseColorTexture;
    delete m.normalTexture;
    delete m.emissiveTexture;
  }
  let text = JSON.stringify(json);
  while (text.length % 4) text += " ";
  const jsonBytes = new TextEncoder().encode(text);
  const rest = file.subarray(20 + length);
  const out = new Uint8Array(20 + jsonBytes.length + rest.length);
  out.set(file.subarray(0, 12));
  const head = new DataView(out.buffer);
  head.setUint32(8, out.length, true);
  head.setUint32(12, jsonBytes.length, true);
  head.setUint32(16, 0x4e4f534a, true);
  out.set(jsonBytes, 20);
  out.set(rest, 20 + jsonBytes.length);
  const gltf = await new GLTFLoader().parseAsync(out.buffer, "");
  return gltf.scene;
}

/** The bits of a 2D canvas the room's painted signs and floors use, doing nothing. */
function stubCanvas(): void {
  const context = new Proxy({}, { get: () => () => undefined, set: () => true });
  vi.stubGlobal("document", {
    createElement: () => ({ width: 0, height: 0, getContext: () => context }),
  });
}

let root: Object3D;
let world: World;
let defaults: ReturnType<typeof claimFurniture>["defaults"];

beforeAll(async () => {
  stubCanvas();
  root = await loadRoom();
  addBedroom(root);
  addStairHall(root);
  addUpstairs(root);
  addBin(root);
  addWashTub(root);
  addBakery(root);
  openFrontDoorway(root);
  addStoryProps(root);
  buildCloseShell(root);
  const claimed = claimFurniture(root);
  defaults = claimed.defaults;
  world = setupWorld(root, ["Barrel_0", "Barrel_1", "Barrel_2", "Bin", "Bottles", "Wash_Tub", "Door", ...STORY_PIECES, ...claimed.whole]);
  new HouseView(world).rebuild(new HousePlan(cloneLayout({ tiles: [], walls: [], furniture: defaults, stored: [] })));
}, 60_000);

const near = (a: Rect, b: Rect) =>
  Math.abs(a.minX - b.minX) < 0.003 && Math.abs(a.maxX - b.maxX) < 0.003 &&
  Math.abs(a.minZ - b.minZ) < 0.003 && Math.abs(a.maxZ - b.maxZ) < 0.003;

describe("the taproom", () => {
  // Footprints as the room had them before it was restyled (the old room's bounding boxes).
  const FOOTPRINTS: Record<string, Rect> = {
    bar: { minX: 0.825, maxX: 5.575, minZ: -3.33, maxZ: -2.47 },
    backShelf: { minX: 0.6, maxX: 6.2, minZ: -5.01, maxZ: -4.39 },
    fireplace: { minX: -7, maxX: -5.65, minZ: -1.95, maxZ: 0.95 },
    barrel0: { minX: 5.9, maxX: 6.7, minZ: 3.9196, maxZ: 4.6804 },
    barrel1: { minX: 5.05, maxX: 5.85, minZ: 3.9696, maxZ: 4.7304 },
    barrel2: { minX: 5.95, maxX: 6.75, minZ: 3.0696, maxZ: 3.8304 },
    bin: { minX: 0.2 - 0.26154, maxX: 0.2 + 0.26154, minZ: -4.725, maxZ: -4.175 },
    washTub: { minX: 6.055, maxX: 6.745, minZ: -2.545, maxZ: -1.855 },
  };

  for (const [name, rect] of Object.entries(FOOTPRINTS)) {
    it(`keeps the ${name} where it stood`, () => {
      expect(world.colliders.some((c) => near(c, rect)), JSON.stringify(rect)).toBe(true);
    });
  }

  it("leaves the front doorway open to walk through: only the game's own door block shuts it", () => {
    // The swinging leaf's collider from Blender sat across the doorway even with the door open (2026-12-04).
    const across = (r: { minX: number; maxX: number; minZ: number; maxZ: number }) =>
      r.minX < FRONT_DOOR.x && r.maxX > FRONT_DOOR.x && r.minZ < FRONT_DOOR.innerZ && r.maxZ > FRONT_DOOR.outerZ;
    expect(world.colliders.filter(across)).toEqual([]);
  });

  it("keeps the furniture where it stood", () => {
    const spots = defaults.map(({ kind, x, z, turn }) => `${kind} ${x.toFixed(2)} ${z.toFixed(2)} ${turn}`).sort();
    expect(spots).toEqual([
      "chair -1.45 3.42 0", "chair -2.15 1.78 2", "chair -2.45 -1.38 0", "chair -3.15 -3.02 2",
      "longTable -1.80 2.60 0", "longTable -2.80 -2.20 0", "roundTable 3.00 1.40 0",
      "stool 2.00 0.85 0", "stool 2.30 -2.10 0", "stool 3.00 2.45 0", "stool 3.20 -2.10 0", "stool 4.00 0.85 0",
      "stool 4.10 -2.10 0", "stool 5.00 -2.10 0",
    ].sort());
  });

  it("has the materials the rest of the tavern borrows, and the pub's own", () => {
    const has = roomMaterialsIfAny(root);
    for (const name of ["T_stone", "T_wood", "T_iron", "T_floor", "T_crate", "T_tabletop", "T_hearth", "T_soot",
      "T_flame", "T_bark", "T_window", "T_rug", "T_wax", "TP_wall", "TP_floor", "TP_brick", "TP_mosaic", "TP_steel"]) {
      expect(has(name), name).not.toBeNull();
    }
  });

  it("keeps the pub's ceiling whole, for the close views to show and hide", () => {
    expect(world.pieces.get("Pub_Ceiling")).toBeDefined();
  });
});

describe("the rest of her building, made modern with the pub", () => {
  // Footprints as the rooms had them before they were restyled (2026-12-04): everything she walks round, uses or is
  // stopped by stands where it stood.
  const FOOTPRINTS: Record<string, Rect> = {
    // (The front door leaf has no fixed footprint: it swings, and the game blocks the doorway only while it's shut.)
    frontWallWest: { minX: -7.4, maxX: -2.15, minZ: -5.4, maxZ: -5 },
    frontWallEast: { minX: -0.85, maxX: 7.4, minZ: -5.4, maxZ: -5 },
    eastWallNorth: { minX: 7, maxX: 7.4, minZ: -5, maxZ: -0.6 },
    eastWallSouth: { minX: 7, maxX: 7.4, minZ: 0.6, maxZ: 3 },
    bedroomWallN: { minX: 7.4, maxX: 11.2, minZ: -2.8, maxZ: -2.4 },
    bedroomWallENorth: { minX: 10.8, maxX: 11.2, minZ: -2.4, maxZ: 0.45 },
    bedroomWallESouth: { minX: 10.8, maxX: 11.2, minZ: 1.25, maxZ: 2.8 },
    bedroomWallS: { minX: 7.4, maxX: 10.8, minZ: 2.4, maxZ: 2.8 },
    bed: { minX: 9.55, maxX: 10.8, minZ: -2.4, maxZ: -0.3 },
    nightstand: { minX: 8.92, maxX: 9.43, minZ: -2.4, maxZ: -1.92 },
    ottoman: { minX: 9.72, maxX: 10.63, minZ: -0.21, maxZ: 0.37 },
    closet: { minX: 7.4, maxX: 8, minZ: -1.95, maxZ: -0.75 },
    desk: { minX: 9.5, maxX: 10.8, minZ: 1.305, maxZ: 2.34 },
    bookStand: { minX: 8.25, maxX: 8.75, minZ: -2.32, maxZ: -1.975 },
    bathroomWallN: { minX: 11.2, maxX: 14, minZ: -2.8, maxZ: -2.4 },
    bathroomWallE: { minX: 13.6, maxX: 14, minZ: -2.4, maxZ: 2.8 },
    bathroomWallS: { minX: 11.2, maxX: 13.6, minZ: 2.4, maxZ: 2.8 },
    bath: { minX: 11.6163, maxX: 13.452, minZ: -2.345, maxZ: -1.535 },
    bathCorner: { minX: 12.92, maxX: 13.6, minZ: 1.7, maxZ: 2.4 },
    vanity: { minX: 13.12, maxX: 13.6, minZ: -0.35, maxZ: 0.45 },
    bathBench: { minX: 11.45, maxX: 12.65, minZ: 1.98, maxZ: 2.34 },
    hallWallN: { minX: -13, maxX: -7.4, minZ: -5.4, maxZ: -5 },
    hallWallW: { minX: -13, maxX: -12.6, minZ: -5, maxZ: -2 },
    hallWallS: { minX: -12.6, maxX: -7.4, minZ: -2.4, maxZ: -2 },
    guestBed1: { minX: 56.6, maxX: 57.6, minZ: -2.35, maxZ: -0.35 },
    guestNightstand1: { minX: 57.725, maxX: 58.175, minZ: -2.335, maxZ: -1.88 },
    guestChest1: { minX: 56.645, maxX: 57.555, minZ: -0.205, maxZ: 0.305 },
    guestWashstand1: { minX: 59.53, maxX: 59.98, minZ: -1.7, maxZ: -1.1 },
    upstairsWallN: { minX: 52.4, maxX: 67.8, minZ: -2.8, maxZ: -2.4 },
  };

  for (const [name, rect] of Object.entries(FOOTPRINTS)) {
    it(`keeps the ${name} where it stood`, () => {
      expect(world.colliders.some((c) => near(c, rect)), JSON.stringify(rect)).toBe(true);
    });
  }

  it("has the pictures and colours its rooms borrow by name", () => {
    const has = roomMaterialsIfAny(root);
    for (const name of ["TP_wall_bed", "TP_tile_wall", "TP_tile_floor", "TP_duvet", "TP_knit", "TP_velvet", "TP_sheer",
      "TP_frosted", "TP_runner", "TP_rug_soft", "TP_paint_green", "TP_paint_white", "TP_porcelain", "TP_linen",
      "TP_cardboard", "TP_tape", "TP_towel_sage", "TP_towel_white", "TP_mirror", "TP_pillow_rust", "TP_velvet_red",
      "TP_glass_pane", "TP_oak", "TP_walnut", "TP_beam", "TP_black", "TP_brass", "TP_ceiling", "TP_glass_amber"]) {
      expect(has(name), name).not.toBeNull();
    }
  });

  it("glazes the street front's window and door with see-through glass", () => {
    const glass = roomMaterialsIfAny(root)("TP_glass_pane") as Material;
    expect(glass.transparent).toBe(true);
    expect(glass.opacity).toBeLessThan(0.5);
    expect(glass.depthWrite).toBe(false);
  });

  it("has no painted sky left in its windows: the old picture is only the keeper's speck under the floor", () => {
    root.traverse((object) => {
      if (!(object instanceof Mesh) || (object.material as Material).name !== "T_window") return;
      expect(new Box3().setFromObject(object).max.y, object.name).toBeLessThanOrEqual(0);
    });
  });

  it("takes the home kit's pieces out of the room once they're fitted, so none is drawn where it waits", () => {
    root.traverse((object) => expect(object.name.startsWith("Tpl_"), object.name).toBe(false));
  });
});

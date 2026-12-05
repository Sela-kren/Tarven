import { Box3, BoxGeometry, Group, Mesh, MeshLambertMaterial, PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import type { Rect } from "../src/game/collision";
import { NavGrid } from "../src/game/path";
import { buildStreet, TAVERN_GATE } from "../src/game/street";
import {
  clipOut,
  DOOR_FAR,
  DOOR_NEAR,
  FRONT_DOOR,
  FRONT_DOOR_BLOCK,
  FRONT_WINDOW,
  HOUSE_FOOTPRINT,
  openFrontDoorway,
  sideOf,
  streetSeenThroughGlass,
  subtractRect,
  THRESHOLD_MARGIN,
  THRESHOLD_Z,
  zoneOf,
} from "../src/game/threshold";
import { isUpstairs, UPSTAIRS_ORIGIN } from "../src/game/upstairs";

const area = (r: Rect) => (r.maxX - r.minX) * (r.maxZ - r.minZ);
const overlaps = (a: Rect, b: Rect) => a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ;
/** Whether a circle of `radius` at (x, z) touches any of `rects`. */
const touches = (x: number, z: number, radius: number, rects: readonly Rect[]) =>
  rects.some((r) => Math.hypot(x - Math.min(Math.max(x, r.minX), r.maxX), z - Math.min(Math.max(z, r.minZ), r.maxZ)) < radius);

describe("which side of the front door she's on", () => {
  it("is outside past the wall to the north, inside past it to the south", () => {
    expect(sideOf(-8, "inside")).toBe("outside");
    expect(sideOf(-2, "outside")).toBe("inside");
  });

  it("stays the side she came from while she stands in the doorway, so a sway on the spot never flips it", () => {
    for (const z of [THRESHOLD_Z - THRESHOLD_MARGIN + 0.01, THRESHOLD_Z, THRESHOLD_Z + THRESHOLD_MARGIN - 0.01]) {
      expect(sideOf(z, "inside")).toBe("inside");
      expect(sideOf(z, "outside")).toBe("outside");
    }
    // Rocking back and forth across the line itself.
    let side: "inside" | "outside" = "inside";
    for (let step = 0; step < 50; step++) {
      side = sideOf(THRESHOLD_Z + Math.sin(step) * (THRESHOLD_MARGIN - 0.02), side);
      expect(side).toBe("inside");
    }
  });

  it("flips once each way walking straight through", () => {
    let side: "inside" | "outside" = "inside";
    const flips: string[] = [];
    for (let z = -3; z > -8; z -= 0.05) {
      const next = sideOf(z, side);
      if (next !== side) flips.push(next);
      side = next;
    }
    for (let z = -8; z < -3; z += 0.05) {
      const next = sideOf(z, side);
      if (next !== side) flips.push(next);
      side = next;
    }
    expect(flips).toEqual(["outside", "inside"]);
  });
});

describe("whose walls count", () => {
  const door = { x: FRONT_DOOR.x, z: THRESHOLD_Z };

  it("is both by the doorway, on either side of it", () => {
    expect(zoneOf({ x: door.x, z: door.z + 1 }, "inside", "inside")).toBe("door");
    expect(zoneOf({ x: door.x, z: door.z - 1 }, "outside", "outside")).toBe("door");
  });

  it("is her own side's away from it", () => {
    expect(zoneOf({ x: 5, z: 4 }, "inside", "door")).toBe("inside");
    expect(zoneOf({ x: door.x, z: door.z - 12 }, "outside", "door")).toBe("outside");
  });

  it("doesn't flicker at the edge of near: once both count, she walks a way further before one drops", () => {
    const between = { x: door.x, z: door.z + (DOOR_NEAR + DOOR_FAR) / 2 };
    expect(zoneOf(between, "inside", "door")).toBe("door");
    expect(zoneOf(between, "inside", "inside")).toBe("inside");
    expect(zoneOf(between, "inside", null)).toBe("inside");
  });
});

describe("cutting rectangles", () => {
  const r: Rect = { minX: 0, maxX: 10, minZ: 0, maxZ: 6 };

  it("leaves a rectangle the hole misses alone, and nothing of one it covers", () => {
    expect(subtractRect(r, { minX: 20, maxX: 30, minZ: 0, maxZ: 6 })).toEqual([r]);
    expect(subtractRect(r, { minX: 10, maxX: 30, minZ: 0, maxZ: 6 })).toEqual([r]);
    expect(subtractRect(r, { minX: -1, maxX: 11, minZ: -1, maxZ: 7 })).toEqual([]);
  });

  it("cuts a hole in the middle into four pieces round it, none in it", () => {
    const hole = { minX: 3, maxX: 5, minZ: 2, maxZ: 3 };
    const pieces = subtractRect(r, hole);
    expect(pieces).toHaveLength(4);
    expect(pieces.reduce((sum, p) => sum + area(p), 0)).toBeCloseTo(area(r) - area(hole));
    for (const p of pieces) expect(overlaps(p, hole)).toBe(false);
    for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length; j++) expect(overlaps(pieces[i], pieces[j])).toBe(false);
  });

  it("cuts every rectangle in a list", () => {
    const hole = { minX: 4, maxX: 6, minZ: -10, maxZ: 10 };
    const cut = clipOut([r, { minX: 20, maxX: 21, minZ: 0, maxZ: 1 }], hole);
    expect(cut).toHaveLength(3);
    for (const p of cut) expect(overlaps(p, hole)).toBe(false);
  });
});

describe("the street right outside the front door", () => {
  const street = buildStreet();
  // The taproom's front wall either side of its doorway, as openFrontDoorway leaves it (world.glb's Wall_N, x ±7.4).
  const frontWall: Rect[] = [
    { minX: -7.4, maxX: FRONT_DOOR.minX, minZ: FRONT_DOOR.outerZ, maxZ: FRONT_DOOR.innerZ },
    { minX: FRONT_DOOR.maxX, maxX: 7.4, minZ: FRONT_DOOR.outerZ, maxZ: FRONT_DOOR.innerZ },
  ];
  const her = 0.3;

  it("keeps nothing of its own where the house stands or will ever stand", () => {
    for (const r of street.colliders) expect(overlaps(r, HOUSE_FOOTPRINT), JSON.stringify(r)).toBe(false);
  });

  it("lets her walk straight out of the doorway, across her yard and out of the gate, and back", () => {
    const walls = [...street.colliders, ...frontWall];
    for (let z = -3.8; z > TAVERN_GATE.z; z -= 0.1) expect(touches(FRONT_DOOR.x, z, her, walls), `at z ${z.toFixed(1)}`).toBe(false);
    // With the door shut, she can't.
    expect(touches(FRONT_DOOR.x, THRESHOLD_Z, her, [...walls, FRONT_DOOR_BLOCK])).toBe(true);
  });

  it("brings her out on her own side of the door, in the yard, facing away from it", () => {
    expect(sideOf(street.spawn.z, "inside")).toBe("outside");
    expect(Math.abs(street.spawn.x - FRONT_DOOR.x)).toBeLessThan(0.01);
    expect(street.spawnHeading).toBe(0);
  });

  it("has a front with no gap but the doorway: a step along it either side of the door is a wall", () => {
    const walls = [...street.colliders, ...frontWall];
    for (const dx of [-1.2, 1.2, -4, 4, -10, 10]) {
      expect(touches(FRONT_DOOR.x + dx, THRESHOLD_Z, her, walls), `dx ${dx}`).toBe(true);
    }
  });

  it("brings her guests in from the high street, through the gate the townsfolk can reach", () => {
    const nav = new NavGrid(street.colliders, 0.3, street.walkable);
    expect(nav.findPath({ x: street.spawn.x, z: street.spawn.z }, TAVERN_GATE)).not.toBeNull();
    expect(touches(TAVERN_GATE.x, TAVERN_GATE.z, 0.3, street.colliders)).toBe(false);
  });

  it("never reaches the tavern's upper floor, far off east", () => {
    const w = street.walkable;
    for (const [x, z] of [[w.minX, w.minZ], [w.maxX, w.minZ], [w.minX, w.maxZ], [w.maxX, w.maxZ]]) expect(isUpstairs({ x, z })).toBe(false);
  });
});

describe("cutting the front doorway", () => {
  it("takes out the solid front wall and puts it back round the opening", () => {
    const root = new Group();
    const material = new MeshLambertMaterial({ name: "T_stone" });
    const wall = new Mesh(new BoxGeometry(14.8, 3.2, 0.4).translate(0, 1.6, -5.2), material);
    wall.name = "Wall_N";
    root.add(wall);
    openFrontDoorway(root);
    expect(root.getObjectByName("Wall_N")).toBeUndefined();
    const west = new Box3().setFromObject(root.getObjectByName("Wall_N_West")!);
    const east = new Box3().setFromObject(root.getObjectByName("Wall_N_East")!);
    const over = new Box3().setFromObject(root.getObjectByName("Front_Lintel")!);
    expect(west.max.x).toBeCloseTo(FRONT_DOOR.minX);
    expect(east.min.x).toBeCloseTo(FRONT_DOOR.maxX);
    expect(west.min.x).toBeCloseTo(-7.4);
    expect(east.max.x).toBeCloseTo(7.4);
    expect(over.min.y).toBeCloseTo(FRONT_DOOR.height);
    // The two sides block, as the wall did; the stone over the door doesn't need to.
    expect(root.getObjectByName("Wall_N_West")!.userData.collide).toBeTruthy();
    expect(root.getObjectByName("Wall_N_East")!.userData.collide).toBeTruthy();
    expect(root.getObjectByName("Front_Lintel")!.userData.collide).toBeFalsy();
  });
});

describe("the taproom's window onto the street", () => {
  const windowMiddle = new Vector3((FRONT_WINDOW.minX + FRONT_WINDOW.maxX) / 2, (FRONT_WINDOW.minY + FRONT_WINDOW.maxY) / 2, 0);
  /** Whether any mesh under `root` has a box holding the point. */
  const solidAt = (root: Group, at: Vector3) => {
    let hit = false;
    root.updateMatrixWorld(true);
    root.traverse((object) => {
      if (object instanceof Mesh && new Box3().setFromObject(object).containsPoint(at)) hit = true;
    });
    return hit;
  };

  it("is cut through the taproom's front wall, which still blocks as one piece either side of the door", () => {
    const root = new Group();
    const wall = new Mesh(new BoxGeometry(14.8, 3.2, 0.4).translate(0, 1.6, -5.2), new MeshLambertMaterial({ name: "T_stone" }));
    wall.name = "Wall_N";
    root.add(wall);
    openFrontDoorway(root);
    for (const z of [FRONT_DOOR.innerZ - 0.05, (FRONT_DOOR.innerZ + FRONT_DOOR.outerZ) / 2, FRONT_DOOR.outerZ + 0.05]) {
      expect(solidAt(root, windowMiddle.clone().setZ(z)), `z ${z}`).toBe(false);
    }
    // Wall all round the hole: under it, over it, either side.
    expect(solidAt(root, new Vector3(windowMiddle.x, FRONT_WINDOW.minY - 0.2, -5.2))).toBe(true);
    expect(solidAt(root, new Vector3(windowMiddle.x, FRONT_WINDOW.maxY + 0.2, -5.2))).toBe(true);
    expect(solidAt(root, new Vector3(FRONT_WINDOW.minX - 0.2, windowMiddle.y, -5.2))).toBe(true);
    expect(solidAt(root, new Vector3(FRONT_WINDOW.maxX + 0.2, windowMiddle.y, -5.2))).toBe(true);
    const west = new Box3().setFromObject(root.getObjectByName("Wall_N_West")!);
    expect(west.min.x).toBeCloseTo(-7.4);
    expect(west.max.x).toBeCloseTo(FRONT_DOOR.minX);
  });

  it("is open in the street's tavern front too, so the street is seen from inside and the taproom from the street", () => {
    const street = buildStreet();
    const front = new Group();
    front.add(street.root);
    // Through the front's skin, in front of the taproom's wall.
    expect(solidAt(front, windowMiddle.clone().setZ(FRONT_DOOR.outerZ - 0.08))).toBe(false);
    expect(solidAt(front, new Vector3(windowMiddle.x, FRONT_WINDOW.maxY + 0.6, FRONT_DOOR.outerZ - 0.08))).toBe(true);
    // And it still blocks along its whole width: no gap but the doorway.
    expect(touches(windowMiddle.x, FRONT_DOOR.outerZ - 0.3, 0.3, street.colliders)).toBe(true);
  });

  /** A camera at her eye level at (x, z), looking at (tx, tz). */
  const camera = (x: number, z: number, tx: number, tz: number) => {
    const cam = new PerspectiveCamera(70, 16 / 9, 0.05, 200);
    cam.position.set(x, 1.6, z);
    cam.lookAt(tx, 1.5, tz);
    cam.updateMatrixWorld();
    return cam;
  };

  it("shows the street when the window or the door's glass is in view from the taproom", () => {
    expect(streetSeenThroughGlass(camera(-3, -1, -4.6, -5))).toBe(true);
    expect(streetSeenThroughGlass(camera(2, 3, -1.5, -5))).toBe(true);
    // Turned the other way, at the bar or the fire: nothing of the street front's glass in view.
    expect(streetSeenThroughGlass(camera(-3, -1, -3, 5))).toBe(false);
    expect(streetSeenThroughGlass(camera(0, -2, 7, -2))).toBe(false);
  });

  it("never draws the street for rooms the walls hide it from: her bedroom, the stair hall, upstairs", () => {
    expect(streetSeenThroughGlass(camera(9, 1, -4.6, -5))).toBe(false);
    expect(streetSeenThroughGlass(camera(-9, -3, -4.6, -5))).toBe(false);
    expect(streetSeenThroughGlass(camera(UPSTAIRS_ORIGIN.x - 4.6, 1, UPSTAIRS_ORIGIN.x - 4.6, -5))).toBe(false);
  });
});

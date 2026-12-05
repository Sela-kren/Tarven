import { describe, expect, it } from "vitest";
import type { Rect } from "../src/game/collision";
import { SCENE_POSES } from "../src/game/sexpose";
import { bodyFootprint, feetClear, findStageSpot, stageNeeds, toRoom, type StageRoom } from "../src/game/stagespot";

const rect = (minX: number, maxX: number, minZ: number, maxZ: number): Rect => ({ minX, maxX, minZ, maxZ });

/** A plain room 10 by 8, walls round it 0.4 thick. */
const WALLS = [rect(-5.4, 5.4, -4.4, -4), rect(-5.4, 5.4, 4, 4.4), rect(-5.4, -5, -4.4, 4.4), rect(5, 5.4, -4.4, 4.4)];
const room = (extra: Rect[] = [], more: Partial<StageRoom> = {}): StageRoom => ({ colliders: [...WALLS, ...extra], tables: [], bar: null, bed: null, ...more });

describe("a body's footprint", () => {
  it("is one spot for a body stood up, a line down its length lying, and nothing for one up over the furniture", () => {
    expect(bodyFootprint(SCENE_POSES.kiss.her.place)).toHaveLength(1);
    const lying = bodyFootprint(SCENE_POSES.missionary.her.place);
    expect(lying.length).toBe(4);
    // On her back, head where her back faced: away from the man (the scene's -x).
    expect(lying[3].x).toBeLessThan(lying[0].x - 1);
    // Up over the furniture (higher than a table), nothing of it is in the way.
    expect(bodyFootprint({ ...SCENE_POSES.tableBack.her.place, y: 1.3 })).toHaveLength(0);
  });
});

describe("finding a scene's spot (stagespot.ts)", () => {
  it("builds a floor scene round her, where she stands, facing as she faces", () => {
    const needs = stageNeeds(SCENE_POSES.kiss);
    const her = { x: 1, z: 0.5, facing: 0.7 };
    const anchor = findStageSpot("floor", her, room(), needs)!;
    expect(anchor.kind).toBe("floor");
    const at = toRoom(anchor, needs.her.x, needs.her.z);
    expect(at.x).toBeCloseTo(her.x, 6);
    expect(at.z).toBeCloseTo(her.z, 6);
    expect(anchor.yaw + needs.her.yaw).toBeCloseTo(her.facing, 6);
  });

  it("slides it off a table that's in the way, to the nearest spot both fit", () => {
    const needs = stageNeeds(SCENE_POSES.kiss);
    const table = rect(0.2, 1.2, -0.5, 0.5);
    // She faces +X (heading -PI/2), with a table right where he'd stand.
    const her = { x: -0.2, z: 0, facing: -Math.PI / 2 };
    const colliders = room([table]);
    const anchor = findStageSpot("floor", her, colliders, needs)!;
    expect(feetClear(anchor, needs.feet, colliders.colliders)).toBe(true);
    const at = toRoom(anchor, needs.her.x, needs.her.z);
    expect(Math.hypot(at.x - her.x, at.z - her.z)).toBeLessThan(1.6);
  });

  it("gives up where nothing fits", () => {
    // A cupboard 0.8 m across, its walls thicker than the scene may slide.
    const closet = { colliders: [rect(-4, 4, -4, -0.4), rect(-4, 4, 0.4, 4), rect(-4, -0.4, -4, 4), rect(0.4, 4, -4, 4)], tables: [], bar: null, bed: null };
    expect(findStageSpot("floor", { x: 0, z: 0, facing: 0 }, closet, stageNeeds(SCENE_POSES.missionary))).toBeNull();
  });

  it("lays a table scene's table over the nearest real table, at an open end, his feet clear of it", () => {
    const needs = stageNeeds(SCENE_POSES.tableBack);
    const near = rect(-1.85, -0.15, -0.475, 0.475);
    const far = rect(2, 3.7, 2, 2.95);
    const anchor = findStageSpot("table", { x: -2.5, z: 0, facing: 0 }, room([near, far], {
      tables: [{ name: "Table 1", rect: far, top: 0.79 }, { name: "Table 0", rect: near, top: 0.79 }],
    }), needs)!;
    expect(anchor.at).toBe("Table 0");
    expect(anchor.top).toBe(0.79);
    // The scene's table end lands on the table's west end (the one nearest her), pointing out of it.
    const end = toRoom(anchor, needs.table!.x + needs.table!.length / 2, needs.table!.z);
    expect(end.x).toBeCloseTo(-1.85, 6);
    expect(end.z).toBeCloseTo(0, 6);
    const middle = toRoom(anchor, needs.table!.x, needs.table!.z);
    expect(middle.x).toBeGreaterThan(-1.85);
    // His place (the scene's them) is off the table, out in the room.
    const him = toRoom(anchor, SCENE_POSES.tableBack.them!.place.x, SCENE_POSES.tableBack.them!.place.z);
    expect(him.x).toBeLessThan(-1.85);
  });

  it("goes round to a table's side when chairs block its ends", () => {
    const needs = stageNeeds(SCENE_POSES.tableBent);
    const table = rect(-0.85, 0.85, -0.475, 0.475);
    const chairs = [rect(-1.35, -1.0, -0.2, 0.2), rect(1.0, 1.35, -0.2, 0.2)];
    const anchor = findStageSpot("table", { x: 0, z: 2, facing: Math.PI }, room([table, ...chairs], { tables: [{ name: "Table 0", rect: table, top: 0.79 }] }), needs)!;
    expect(anchor).not.toBeNull();
    const end = toRoom(anchor, needs.table!.x + needs.table!.length / 2, 0);
    expect(Math.abs(end.z)).toBeCloseTo(0.475, 6);
  });

  it("puts a wall scene against the wall nearest her, the scene's wall on its face", () => {
    const needs = stageNeeds(SCENE_POSES.againstWall);
    expect(needs.wallX).toBeDefined();
    const anchor = findStageSpot("wall", { x: 2, z: -3, facing: 0 }, room(), needs)!;
    expect(anchor.at).toBe("Wall");
    const face = toRoom(anchor, needs.wallX!, 0);
    // The north wall's inner face is z = -4.
    expect(face.z).toBeCloseTo(-4, 6);
    // The scene's +x points out of the wall, into the room.
    const out = toRoom(anchor, needs.wallX! + 1, 0);
    expect(out.z).toBeGreaterThan(face.z);
  });

  it("stands a scene at the bar on the customers' side, and raises one on her bed to its top", () => {
    const bar = rect(0.8, 5.6, -3.3, -2.5);
    const needs = stageNeeds(SCENE_POSES.kiss);
    const atBar = findStageSpot("bar", { x: 3, z: 0, facing: 0 }, room([bar], { bar: { rect: bar, front: { x: 0, z: 1 }, top: 1.1 } }), needs)!;
    expect(atBar.at).toBe("Bar");
    expect(toRoom(atBar, -0.45, 0).z).toBeCloseTo(-2.5, 6);
    const bed = rect(-4, -2, 1, 2.6);
    const onBed = findStageSpot("upstairs", { x: 0, z: 0, facing: 0 }, room([], { bed: { rect: bed, top: 0.55 } }), stageNeeds(SCENE_POSES.missionary))!;
    expect(onBed.y).toBe(0.55);
    expect(onBed.x).toBeCloseTo(-3, 6);
    expect(onBed.z).toBeCloseTo(1.8, 6);
  });
});

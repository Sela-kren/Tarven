import { describe, expect, it } from "vitest";
import { Object3D, Vector3 } from "three";
import { poseBones } from "../src/game/battlepose";
import { Walker } from "../src/game/guests";
import { Body } from "../src/game/player";
import { placeBody, SCENE_POSES } from "../src/game/sexpose";
import { sceneBreath, type Staged } from "../src/game/stagepose";

/** A bare rig with the bones the poses move, as the game's models have them (jump.test.ts's, with hands). */
function skeleton(name: string): Object3D {
  const root = new Object3D();
  root.name = name;
  const add = (parent: Object3D, label: string, x = 0, y = 0) => {
    const bone = new Object3D();
    bone.name = `${name}_${label}`;
    bone.position.set(x, y, 0);
    parent.add(bone);
    return bone;
  };
  const hips = add(root, "Hips", 0, 0.86);
  const torso = add(hips, "Torso", 0, 0.12);
  add(torso, "Head", 0, 0.39);
  for (const [side, sx] of [["L", -1], ["R", 1]] as const) {
    const fore = add(add(torso, `UpperArm_${side}`, sx * 0.1, 0.32), `ForeArm_${side}`, 0, -0.25);
    const fingers = add(fore, `HandFingers_${side}`, 0, -0.2);
    add(fingers, `HandTips_${side}`, 0, -0.04);
    add(fore, `HandThumb_${side}`, 0, -0.18);
    add(add(hips, `Thigh_${side}`, sx * 0.098, -0.06), `Shin_${side}`, 0, -0.33);
  }
  return root;
}

const BONES = ["Hips", "Torso", "Head", "UpperArm_L", "UpperArm_R", "ForeArm_L", "ForeArm_R", "Thigh_L", "Thigh_R", "Shin_L", "Shin_R",
  "HandFingers_L", "HandFingers_R", "HandTips_L", "HandTips_R", "HandThumb_L", "HandThumb_R"];

/** Every bone's turn and the hips' and root's places, to compare two bodies by. */
function snapshot(root: Object3D, name: string): number[] {
  const out: number[] = [];
  for (const label of BONES) {
    const bone = root.getObjectByName(`${name}_${label}`)!;
    out.push(...bone.quaternion.toArray());
  }
  out.push(...root.getObjectByName(`${name}_Hips`)!.position.toArray(), ...root.position.toArray(), ...root.quaternion.toArray(), ...root.scale.toArray());
  return out;
}

function expectClose(a: number[], b: number[]): void {
  expect(a.length).toBe(b.length);
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));
}

const KISS = SCENE_POSES.kiss.her;

describe("the staged pose layer (Body.setStaged)", () => {
  it("leaves the walk pose exactly as it was at weight 0", () => {
    const plain = new Body(skeleton("Female"), "Female");
    const staged = new Body(skeleton("Female"), "Female");
    staged.setStaged({ pose: KISS.body, place: KISS.place, weight: 0 });
    for (const t of [0.3, 1.1, 2.4]) {
      plain.advance(1 / 60);
      staged.advance(1 / 60);
      plain.pose(t, 0.6, 0, 0, 0.3);
      staged.pose(t, 0.6, 0, 0, 0.3);
      expectClose(snapshot(staged.root, "Female"), snapshot(plain.root, "Female"));
    }
  });

  it("is the picture's pose, set on a copy by placeBody, at weight 1", () => {
    for (const [name, pose] of [["Female", SCENE_POSES.kiss.her], ["Male", SCENE_POSES.doggy.them!], ["Female", SCENE_POSES.missionary.her]] as const) {
      const body = new Body(skeleton(name), name);
      const extra = sceneBreath(1.7, 0.6, true, 0.4);
      body.setStaged({ pose: pose.body, place: pose.place, weight: 1, extra });
      body.advance(1 / 60);
      body.pose(1.3, 0.8, 0, 0, 0.5);
      const copy = skeleton(name);
      const bones = poseBones(copy, name);
      const hipsBaseY = bones.hips!.position.y;
      placeBody(
        { model: copy, bones, female: name === "Female", hipsBaseY, hipsBaseZ: bones.hips!.position.z, legLength: hipsBaseY + bones.thighL!.position.y, scale: 1 },
        pose.body, pose.place, extra,
      );
      expectClose(snapshot(body.root, name), snapshot(copy, name));
    }
  });

  it("eases the root from where the body stood to its place, and puts it back at rest when let go", () => {
    const body = new Body(skeleton("Female"), "Female");
    const place = { ...KISS.place, x: 1, z: -0.5 };
    const staged: Staged = { pose: KISS.body, place, weight: 0.5, from: { x: -1, y: 0, z: 0.5, yaw: place.yaw, pitch: 0, roll: 0 } };
    body.setStaged(staged);
    body.pose(0, 0);
    expect(body.root.position.x).toBeCloseTo(0, 6);
    expect(body.root.position.z).toBeCloseTo(0, 6);
    body.setStaged(null);
    body.pose(0, 0);
    expect(body.root.position.toArray()).toEqual([0, 0, 0]);
    expect(body.root.rotation.x).toBe(0);
    expect(body.root.rotation.z).toBe(0);
    expect(body.root.scale.toArray()).toEqual([1, 1, 1]);
  });

  it("grows a man to the scene's size with the weight, and back when let go", () => {
    const body = new Body(skeleton("Male"), "Male");
    body.setStaged({ pose: SCENE_POSES.kiss.them!.body, place: SCENE_POSES.kiss.them!.place, weight: 0.5, scale: 1.1 });
    body.pose(0, 0);
    expect(body.root.scale.y).toBeCloseTo(1.05, 6);
    body.setStaged(null);
    body.pose(0, 0);
    expect(body.root.scale.y).toBe(1);
  });

  it("stands a guest's walker at the scene's anchor, its body placed inside it", () => {
    const walker = new Walker(new Body(skeleton("Male"), "Male"));
    walker.standAt(2, 0, -1, Math.PI / 2);
    const them = SCENE_POSES.kiss.them!;
    walker.body.setStaged({ pose: them.body, place: them.place, weight: 1 });
    walker.settle(1 / 60);
    walker.group.updateMatrixWorld(true);
    const feet = walker.body.root.getWorldPosition(new Vector3());
    // The scene's +x is the room's -Z at a quarter turn.
    expect(feet.x).toBeCloseTo(2, 6);
    expect(feet.z).toBeCloseTo(-1 - them.place.x, 6);
  });
});

describe("a held pose's breathing (sceneBreath)", () => {
  it("breathes deeper and tips the head back the hotter she is, trembles only on the edge", () => {
    const cool = sceneBreath(0.4, 0, false, 0);
    const hot = sceneBreath(0.4, 1, false, 0);
    expect(cool.torsoY).toBe(0);
    expect(cool.headX).toBe(0);
    expect(hot.headX).toBeCloseTo(-0.12, 6);
    expect(Math.abs(hot.torsoX)).toBeGreaterThan(Math.abs(cool.torsoX));
    expect(sceneBreath(0.4, 1, true, 0).torsoY).not.toBe(0);
  });

  it("hunches harder and snaps the head aside for a blow than a jolt", () => {
    const jolt = sceneBreath(0, 0, false, 1, false);
    const blow = sceneBreath(0, 0, false, 1, true);
    expect(jolt.torsoX).toBeCloseTo(-0.12, 6);
    expect(blow.torsoX).toBeCloseTo(-0.25, 6);
    expect(jolt.headY).toBe(0);
    expect(blow.headY).toBeCloseTo(0.45, 6);
  });
});

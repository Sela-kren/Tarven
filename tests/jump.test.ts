import { describe, expect, it } from "vitest";
import { Object3D, Vector3 } from "three";
import type { Input } from "../src/game/input";
import {
  airTime, GRAVITY, Jump, LAND_SQUASH_MOST, LAND_TIME, landingSquash, RUN_CROUCH_TIME, SPRINT_LAND_TIME, SPRINT_TAP_WINDOW,
  SprintTaps, STAND_CROUCH_TIME, STAND_JUMP_HEIGHT, strideAfterLanding, takeoffSpeed, type JumpEvent,
} from "../src/game/jump";
import { footfalls } from "../src/game/audio";
import { Sibling } from "../src/game/player";

const DT = 1 / 60;

describe("sprint taps", () => {
  it("starts a sprint on a second quick press while going forwards, and holds it while the key stays down", () => {
    const taps = new SprintTaps();
    expect(taps.update(DT, true, true, true)).toBe(false); // the first press: just running
    for (let i = 0; i < 6; i++) taps.update(DT, false, true, true);
    expect(taps.update(DT, true, true, true)).toBe(true); // pressed again 0.12 s later
    for (let i = 0; i < 300; i++) expect(taps.update(DT, true, true, true)).toBe(true);
    // Let go, and it's over; pressing once more is only a run again.
    expect(taps.update(DT, false, true, true)).toBe(false);
    for (let i = 0; i < 60; i++) taps.update(DT, false, true, true);
    expect(taps.update(DT, true, true, true)).toBe(false);
  });

  it("needs the two presses close together", () => {
    const taps = new SprintTaps();
    taps.update(DT, true, true, true);
    const gap = Math.ceil((SPRINT_TAP_WINDOW + 0.1) / DT);
    for (let i = 0; i < gap; i++) taps.update(DT, false, true, true);
    expect(taps.update(DT, true, true, true)).toBe(false);
  });

  it("never sprints standing still or too drunk, and drops it on stopping or turning back", () => {
    const tap = (taps: SprintTaps, forwards: boolean, allowed: boolean) => {
      taps.update(DT, true, forwards, allowed);
      taps.update(DT, false, forwards, allowed);
      return taps.update(DT, true, forwards, allowed);
    };
    expect(tap(new SprintTaps(), false, true)).toBe(false);
    expect(tap(new SprintTaps(), true, false)).toBe(false);
    const taps = new SprintTaps();
    expect(tap(taps, true, true)).toBe(true);
    expect(taps.update(DT, true, false, true)).toBe(false);
    expect(taps.update(DT, true, true, true)).toBe(false);
  });
});

/** Runs a jump to its end at 60 frames a second, noting each event and frame. */
function play(jump: Jump) {
  const events: { event: JumpEvent; t: number }[] = [];
  const frames: NonNullable<Jump["frame"]>[] = [];
  let t = 0;
  while (jump.active && t < 3) {
    const event = jump.update(DT);
    t += DT;
    if (event) events.push({ event, t });
    const frame = jump.frame;
    if (frame) frames.push(frame);
  }
  return { events, frames, t };
}

describe("the jump's arc", () => {
  it("rises about 0.4 m from standing and is in the air a little over half a second, under real gravity", () => {
    expect(STAND_JUMP_HEIGHT).toBeGreaterThanOrEqual(0.35);
    expect(STAND_JUMP_HEIGHT).toBeLessThanOrEqual(0.45);
    expect(airTime(STAND_JUMP_HEIGHT)).toBeGreaterThan(0.5);
    expect(airTime(STAND_JUMP_HEIGHT)).toBeLessThan(0.6);
    expect(takeoffSpeed(STAND_JUMP_HEIGHT) ** 2 / (2 * GRAVITY)).toBeCloseTo(STAND_JUMP_HEIGHT, 6);
  });

  it("dips, takes off, lands and hands back, in that order, with a short dip", () => {
    const jump = new Jump();
    expect(jump.begin({ leap: 0, sprint: 0, lead: 1 })).toBe(true);
    expect(jump.begin({ leap: 0, sprint: 0, lead: 1 })).toBe(false); // one at a time
    const { events, frames } = play(jump);
    expect(events.map((e) => e.event)).toEqual(["takeoff", "land", "done"]);
    expect(STAND_CROUCH_TIME).toBeGreaterThanOrEqual(0.07);
    expect(STAND_CROUCH_TIME).toBeLessThanOrEqual(0.1);
    expect(events[0].t).toBeCloseTo(STAND_CROUCH_TIME, 1);
    expect(events[1].t - events[0].t).toBeCloseTo(airTime(STAND_JUMP_HEIGHT), 1);
    expect(events[2].t - events[1].t).toBeCloseTo(LAND_TIME, 1);
    const top = Math.max(...frames.map((f) => f.rise));
    expect(top).toBeGreaterThan(STAND_JUMP_HEIGHT - 0.01);
    expect(top).toBeLessThanOrEqual(STAND_JUMP_HEIGHT + 1e-9);
    // On the floor before and after the air, and the knees only give there.
    for (const f of frames) {
      if (f.phase !== "air") expect(f.rise).toBe(0);
      else expect(f.squash).toBe(0);
    }
  });

  it("eases its pose in and out without a jump from one frame to the next", () => {
    for (const leap of [0, 1]) {
      const jump = new Jump();
      jump.begin({ leap, sprint: leap, lead: -1 });
      const { frames } = play(jump);
      for (let i = 1; i < frames.length; i++) {
        expect(Math.abs(frames[i].weight - frames[i - 1].weight)).toBeLessThan(0.35);
        expect(Math.abs(frames[i].squash - frames[i - 1].squash)).toBeLessThan(0.35);
      }
      expect(frames[frames.length - 1].weight).toBeLessThan(0.05);
      expect(frames[frames.length - 1].squash).toBeLessThan(0.05);
    }
  });

  it("gathers quicker from a run and lands heavier and longer from a sprint", () => {
    const stand = new Jump();
    stand.begin({ leap: 0, sprint: 0, lead: 1 });
    const sprint = new Jump();
    sprint.begin({ leap: 1, sprint: 1, lead: 1 });
    const a = play(stand);
    const b = play(sprint);
    expect(b.events[0].t).toBeCloseTo(RUN_CROUCH_TIME, 1);
    expect(b.events[2].t - b.events[1].t).toBeCloseTo(SPRINT_LAND_TIME, 1);
    const squashAfter = (r: ReturnType<typeof play>) => Math.max(...r.frames.filter((f) => f.phase === "land").map((f) => f.squash));
    expect(squashAfter(b)).toBeGreaterThan(squashAfter(a));
  });

  it("squashes harder after a bigger fall, up to a limit", () => {
    const usual = landingSquash(takeoffSpeed(STAND_JUMP_HEIGHT), 0);
    expect(landingSquash(takeoffSpeed(1), 0)).toBeGreaterThan(usual);
    expect(landingSquash(takeoffSpeed(20), 1)).toBe(LAND_SQUASH_MOST);
  });
});

describe("picking the gait back up after a leap", () => {
  it("goes on to where the leading leg comes down, just short of its footfall", () => {
    for (const stride of [0, 1, 2.5, 4, 7.9, 100]) {
      for (const lead of [1, -1] as const) {
        const after = strideAfterLanding(stride, lead);
        expect(after).toBeGreaterThanOrEqual(stride);
        expect(after - stride).toBeLessThan(Math.PI * 2);
        // The leading leg is out in front (the left in the first half of the stride)...
        expect(Math.sign(Math.sin(after))).toBe(lead);
        // ...and its footfall comes within the next few hundredths of the stride.
        expect(footfalls(after, after + 0.05)).toBe(1);
      }
    }
  });
});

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
    add(add(torso, `UpperArm_${side}`, sx * 0.1, 0.32), `ForeArm_${side}`, 0, -0.25);
    add(add(hips, `Thigh_${side}`, sx * 0.098, -0.06), `Shin_${side}`, 0, -0.33);
  }
  return root;
}

type Keys = Input & { up: boolean; run: boolean; left: boolean };
const keys = (): Keys => ({ left: false, right: false, up: false, down: false, run: false }) as unknown as Keys;

describe("her sprint and jump on the floor", () => {
  it("sprints at about 7 m/s after a double tap of Shift, easing in over about 0.4 s", () => {
    const her = new Sibling(skeleton("Female"), "Female", new Vector3());
    const input = keys();
    input.up = true;
    input.run = true;
    for (let i = 0; i < 60; i++) her.move(DT, input, []);
    expect(her.sprintAmount).toBe(0);
    // Running with Shift held, two quick taps of it: let go, press, let go, press.
    for (const down of [false, false, true, true, false, false, true]) {
      input.run = down;
      her.move(DT, input, []);
    }
    for (let i = 0; i < 6; i++) her.move(DT, input, []);
    expect(her.sprintAmount).toBeGreaterThan(0.2);
    expect(her.sprintAmount).toBeLessThan(0.75);
    for (let i = 0; i < 24; i++) her.move(DT, input, []);
    expect(her.sprintAmount).toBeGreaterThan(0.85);
    for (let i = 0; i < 60; i++) her.move(DT, input, []);
    const z = her.position.z;
    for (let i = 0; i < 60; i++) her.move(DT, input, []);
    expect(z - her.position.z).toBeGreaterThan(6.8);
    expect(z - her.position.z).toBeLessThan(7.1);
    // Let go of Shift: back to a walk.
    input.run = false;
    for (let i = 0; i < 60; i++) her.move(DT, input, []);
    expect(her.sprintAmount).toBeLessThan(0.05);
  });

  it("can't sprint drunk", () => {
    const her = new Sibling(skeleton("Female"), "Female", new Vector3());
    const input = keys();
    input.up = true;
    const random = Math.random;
    Math.random = () => 0.99; // No stumbles.
    try {
      for (let i = 0; i < 40; i++) {
        input.run = !(i === 20 || i === 21);
        her.move(DT, input, [], 0.8);
      }
      expect(her.sprintAmount).toBe(0);
    } finally {
      Math.random = random;
    }
  });

  it("jumps straight up from standing and comes back down where she stood", () => {
    const her = new Sibling(skeleton("Female"), "Female", new Vector3());
    const hips = her.root.getObjectByName("Female_Hips")!;
    const input = keys();
    for (let i = 0; i < 30; i++) her.move(DT, input, []);
    const rest = hips.getWorldPosition(new Vector3()).y;
    expect(her.jump()).toBe(true);
    let top = 0;
    let frames = 0;
    while (her.jumping && frames < 120) {
      her.move(DT, input, []);
      top = Math.max(top, hips.getWorldPosition(new Vector3()).y - rest);
      frames++;
    }
    expect(her.jumping).toBe(false);
    expect(top).toBeGreaterThan(0.3);
    expect(top).toBeLessThan(0.5);
    expect(her.position.x).toBeCloseTo(0, 6);
    expect(her.position.z).toBeCloseTo(0, 6);
    expect(her.position.y).toBe(0); // the jump is in her body, not her place on the floor
  });

  it("keeps her running speed through a leap and can't be steered in the air", () => {
    const her = new Sibling(skeleton("Female"), "Female", new Vector3());
    const input = keys();
    input.up = true;
    input.run = true;
    for (let i = 0; i < 90; i++) her.move(DT, input, []);
    her.jump();
    while (!her.airborne) her.move(DT, input, []);
    const z = her.position.z;
    const x = her.position.x;
    // Mid-air, pushing the other way does nothing.
    input.up = false;
    input.left = true;
    for (let i = 0; i < 18; i++) her.move(DT, input, []);
    expect(her.airborne).toBe(true);
    expect(z - her.position.z).toBeGreaterThan(5.0 * 0.3 - 0.05);
    expect(her.position.x).toBeCloseTo(x, 6);
  });
});

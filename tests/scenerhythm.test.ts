import { describe, expect, it } from "vitest";
import { MathUtils } from "three";
import { moveBody, PACE_STEPS, RHYTHMS, strokeAt, strokeRate, struck, type RhythmStyle } from "../src/game/scenerhythm";
import { SCENE_POSE_LIST, SCENE_POSES } from "../src/game/sexpose";
import { CLIMAX_TIME, LiveScene, type LiveCastMember } from "../src/game/livescene";
import type { Staged } from "../src/game/stagepose";
import { Object3D } from "three";

const STYLES: RhythmStyle[] = ["thrust", "ride", "bob", "sway", "slap"];

describe("scene rhythm", () => {
  it("gives every scene pose a rhythm", () => {
    for (const scene of SCENE_POSE_LIST) expect(RHYTHMS[scene], scene).toBeDefined();
  });

  it("strokes from shallow (0) to the pose (1) and back, every style", () => {
    for (const style of STYLES) {
      expect(strokeAt(0, style), style).toBeCloseTo(0, 5);
      expect(strokeAt(1, style), style).toBeCloseTo(0, 5);
      const samples = Array.from({ length: 200 }, (_, i) => strokeAt(i / 200, style));
      expect(Math.max(...samples), style).toBeGreaterThan(0.99);
      for (const s of samples) expect(s).toBeGreaterThanOrEqual(0), expect(s).toBeLessThanOrEqual(1);
    }
  });

  it("drives a thrust in faster than it draws out", () => {
    const peak = Array.from({ length: 1000 }, (_, i) => i / 1000).reduce((a, p) => (strokeAt(p, "thrust") > strokeAt(a, "thrust") ? p : a), 0);
    expect(peak).toBeLessThan(0.5);
  });

  it("beats once a stroke, at its deep end", () => {
    let beats = 0;
    for (let i = 0; i < 300; i++) if (struck(i / 100, (i + 1) / 100, "thrust")) beats++;
    expect(beats).toBe(3);
    expect(struck(0, 3, "sway")).toBe(false);
  });

  it("goes faster at a higher pace", () => {
    expect(strokeRate(RHYTHMS.doggy, 1)).toBeGreaterThan(strokeRate(RHYTHMS.doggy, 0) * 2.5);
    expect(strokeRate(RHYTHMS.kiss, 1)).toBeLessThan(strokeRate(RHYTHMS.doggy, 1));
  });

  it("leaves the pose as it is at the deep end, and draws him back along his own front at the shallow", () => {
    const { them } = SCENE_POSES.doggy;
    const same = moveBody(them!.body, them!.place, RHYTHMS.doggy.them, 0);
    expect(same.place).toEqual(them!.place);
    const out = moveBody(them!.body, them!.place, RHYTHMS.doggy.them, 1);
    // He faces -x behind her: drawn back is +x.
    expect(out.place.x - them!.place.x).toBeCloseTo(-(RHYTHMS.doggy.them!.front ?? 0), 5);
    expect(out.place.y).toBeCloseTo(them!.place.y, 5);
  });

  it("lifts her up her own length riding, even laid or turned", () => {
    const { her } = SCENE_POSES.cowgirl;
    const up = moveBody(her.body, her.place, RHYTHMS.cowgirl.her, 1);
    expect(up.place.y - her.place.y).toBeCloseTo(RHYTHMS.cowgirl.her!.up ?? 0, 5);
    // Laid on her back (missionary), "up" is along the floor, towards her head.
    const laid = SCENE_POSES.missionary.her;
    const along = moveBody(laid.body, laid.place, { up: 0.1 }, 1);
    expect(Math.abs(along.place.y - laid.place.y)).toBeLessThan(1e-6);
    expect(Math.hypot(along.place.x - laid.place.x, along.place.z - laid.place.z)).toBeCloseTo(0.1, 5);
  });
});

describe("live scene rhythm", () => {
  const member = (role: "her" | "lead", log: Staged[]): LiveCastMember => ({
    role, slot: null, name: role === "her" ? "Female" : "Male", root: new Object3D(), body: new Object3D(), guestId: null,
    stage: (staged) => staged && log.push(staged),
    standAt: () => {},
  });
  const anchor = { kind: "floor" as const, x: 0, y: 0, z: 0, yaw: 0, at: null, top: null };

  it("moves him back and forth once it's in, and steps the pace", () => {
    const hers: Staged[] = [];
    const his: Staged[] = [];
    const scene = new LiveScene("floor", anchor as never, "doggy", [member("her", hers), member("lead", his)]);
    for (let i = 0; i < 240; i++) scene.update(1 / 60);
    const xs = his.slice(-60).map((s) => s.place.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.03);
    expect(scene.stepPace(1)).toBe(2);
    expect(scene.pace).toBe(PACE_STEPS[2]);
    expect(scene.stepPace(1)).toBe(3);
    expect(scene.stepPace(1)).toBe(3);
    expect(scene.stepPace(-1)).toBe(2);
  });

  it("builds her to a peak, holds it, then lets her down to slow", () => {
    const scene = new LiveScene("floor", anchor as never, "doggy", [member("her", []), member("lead", [])]);
    scene.setPace(1);
    let beats = 0;
    let climaxAt = -1;
    for (let i = 0; i < 60 * 60 && climaxAt < 0; i++) {
      scene.update(1 / 60);
      if (scene.beat.struck) beats++;
      if (scene.beat.climax) climaxAt = i;
    }
    expect(climaxAt).toBeGreaterThan(0);
    expect(beats).toBeGreaterThan(10);
    expect(scene.climaxing).toBe(true);
    expect(scene.climaxes).toBe(1);
    for (let i = 0; i < 60 * (CLIMAX_TIME + 0.5); i++) scene.update(1 / 60);
    expect(scene.climaxing).toBe(false);
    expect(scene.pace).toBe(PACE_STEPS[0]);
    expect(scene.climaxBuild).toBeLessThan(0.5);
  });

  it("never strokes while easing out", () => {
    const his: Staged[] = [];
    const scene = new LiveScene("floor", anchor as never, "doggy", [member("her", []), member("lead", his)]);
    for (let i = 0; i < 120; i++) scene.update(1 / 60);
    scene.stop();
    let beats = 0;
    for (let i = 0; i < 120; i++) {
      scene.update(1 / 60);
      if (scene.beat.struck) beats++;
    }
    expect(beats).toBe(0);
    expect(MathUtils.clamp(scene.amount, 0, 1)).toBe(0);
  });
});

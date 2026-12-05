import { describe, expect, it } from "vitest";
import { Group, Object3D, PerspectiveCamera, Vector3 } from "three";
import * as Feed from "../src/game/feedstar";
import {
  filmAllowed,
  filmedShot,
  framingScore,
  inFrame,
  likesShown,
  photoPostable,
  propFramingScore,
  propsInFrame,
  rearAngle,
  shootOutfitOf,
  shotFor,
  streamSoFar,
  streamViewers,
  suggestPost,
  type FramePoint,
  type ShotFacts,
} from "../src/game/phoneshot";
import { applySelfie, palmPoint, PHONE_REACH, POSE_POST, reachPoint, SELFIE_POSES, selfieRig } from "../src/game/selfie";
import { Tavern } from "../src/game/tavern";

const at = (x: number, y: number, front = true): FramePoint => ({ x, y, front });

/** A seeded roll (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("framing a shot", () => {
  it("scores her face centred and big enough best", () => {
    const good = framingScore({ eyes: at(0, 0.3), chest: at(0, -0.3), blocked: false });
    expect(good).toBe(1);
    // Off to the side, and small (far away).
    expect(framingScore({ eyes: at(0.7, 0.3), chest: at(0.7, 0.2), blocked: false })).toBeLessThan(0.5);
  });

  it("marks her down for her head cut off, a wall in the way, and her face out of the frame", () => {
    const cut = framingScore({ eyes: at(0, 0.9), chest: at(0, 0.3), blocked: false });
    expect(cut).toBeLessThan(0.7);
    const blocked = framingScore({ eyes: at(0, 0.3), chest: at(0, -0.3), blocked: true });
    expect(blocked).toBeLessThanOrEqual(0.25);
    expect(framingScore({ eyes: at(0, 0, false), chest: at(0, 0), blocked: false })).toBeLessThan(0.2);
    expect(framingScore({ eyes: at(1.3, 0), chest: at(0, 0), blocked: false })).toBeLessThan(0.2);
  });

  it("knows what's in the frame", () => {
    expect(inFrame(at(0.5, -0.5))).toBe(true);
    expect(inFrame(at(1.2, 0))).toBe(false);
    expect(inFrame(at(0, 0, false))).toBe(false);
    expect(inFrame(at(0.98, 0), 0.04)).toBe(false);
  });

  it("works out a real camera's frame: something ahead of it is in, behind it isn't", () => {
    const camera = new PerspectiveCamera(60, 9 / 16, 0.05, 30);
    camera.position.set(0, 1.5, 0);
    camera.lookAt(0, 1.5, -1);
    camera.updateMatrixWorld(true);
    const project = (p: Vector3): FramePoint => {
      const v = p.clone().project(camera);
      return { x: v.x, y: v.y, front: v.z > -1 && v.z < 1 };
    };
    expect(inFrame(project(new Vector3(0, 1.5, -1)))).toBe(true);
    expect(inFrame(project(new Vector3(0, 1.5, 1)))).toBe(false);
    expect(inFrame(project(new Vector3(2, 1.5, -1)))).toBe(false);
  });
});

describe("props in a shot", () => {
  it("counts the props in frame and near, nearest first, each once", () => {
    const props = propsInFrame([
      { prop: "candle", at: at(0.2, 0.1), distance: 1.5 },
      { prop: "tankard", at: at(-0.3, -0.2), distance: 0.8 },
      { prop: "candle", at: at(0.1, 0.1), distance: 2 },
      { prop: "mirror", at: at(0, 0), distance: 4 },
      { prop: "stew", at: at(1.5, 0), distance: 1 },
    ]);
    expect(props).toEqual(["tankard", "candle"]);
  });

  it("scores a prop as the subject: centred and close", () => {
    expect(propFramingScore(at(0, 0), 1)).toBe(1);
    expect(propFramingScore(at(0, 0), 4)).toBeCloseTo(1 / 3, 2);
    expect(propFramingScore(at(0.9, 0.9), 1)).toBe(0);
  });
});

describe("the shot's angle and outfit", () => {
  it("reads the rear camera's tilt as an angle", () => {
    expect(rearAngle(-1)).toBe("above");
    expect(rearAngle(0)).toBe("front");
    expect(rearAngle(0.5)).toBe("low");
  });

  it("reads what she's wearing as the shoot's outfits", () => {
    expect(shootOutfitOf("dressed", "modern")).toBe("apron");
    expect(shootOutfitOf("dressed", "work")).toBe("apron");
    expect(shootOutfitOf("dressed", "revealing")).toBe("dress");
    expect(shootOutfitOf("missingPiece", "modern")).toBe("dress");
    expect(shootOutfitOf("underwear", "modern")).toBe("lace");
    expect(shootOutfitOf("dressed", "lingerie")).toBe("lace");
    expect(shootOutfitOf("topless", "work")).toBe("nothing");
    expect(shootOutfitOf("naked", "lingerie")).toBe("nothing");
  });
});

const FACTS: ShotFacts = { framing: 0.9, propFraming: 0, props: ["candle"], angle: "shoulder", outfit: "lace" };

describe("a live shot scored as a post", () => {
  it("scores like the old shoot, with the framing in place of the tap", () => {
    // Framed perfectly, the right prop, a flattering angle: full marks, as a perfect tap was.
    expect(Feed.framedShoot({ post: "lingerie", outfit: "lace", prop: "candle", angle: "shoulder" }, 0.9)).toEqual(
      Feed.photoShoot({ post: "lingerie", outfit: "lace", prop: "candle", angle: "shoulder" }, 0),
    );
    // No prop in frame scores as the wrong one.
    expect(Feed.framedShoot({ post: "lingerie", outfit: "lace", prop: null, angle: "shoulder" }, 0.9).quality).toBeCloseTo(0.82, 1);
    expect(Feed.framedShoot({ post: "stew", outfit: "apron", prop: "stew", angle: "above" }, 0.1).grade).toBe("missed");
  });

  it("uses the prop that suits the post, and the prop's own framing for the stew and the pour", () => {
    const lace = shotFor("lingerie", FACTS);
    expect(lace.quality).toBe(1);
    // Lace over the shoulder is as bold as lace (from above or low it would be bare).
    expect(lace.tier).toBe(2);
    const stew: ShotFacts = { framing: 0.1, propFraming: 0.95, props: ["stew"], angle: "above", outfit: "apron" };
    expect(shotFor("stew", stew).grade).toBe("perfect");
    // A selfie that isn't of her face isn't a good outfit shot, stew or no stew.
    expect(shotFor("outfit", stew).grade).toBe("missed");
  });

  it("never posts a shot bolder than she's ready for", () => {
    expect(photoPostable("stew", 0, "sheltered", "shy")).toBe(true);
    // A stew post, but she's in nothing: too bold for a sheltered barmaid.
    expect(photoPostable("stew", 3, "sheltered", "shy")).toBe(false);
    expect(photoPostable("bare", 3, "known", "known")).toBe(true);
    expect(photoPostable("bare", 3, "known", "curious")).toBe(false);
  });

  it("suggests the pose's own post when she can post it, else the best she can", () => {
    const facts: ShotFacts = { framing: 0.95, propFraming: 0, props: ["tankard"], angle: "front", outfit: "apron" };
    expect(suggestPost(facts, "pour", "sheltered", "shy")?.kind).toBe("pour");
    // The outfit post isn't open to her yet: the best open one instead.
    expect(suggestPost(facts, "outfit", "sheltered", "shy")?.kind).toBe("pour");
    expect(suggestPost({ ...facts, outfit: "nothing" }, null, "sheltered", "shy")).toBeNull();
  });
});

describe("filming", () => {
  it("only films what she chose, awake and sober enough to choose it", () => {
    expect(filmAllowed({ inScene: false, chosen: true, out: false, tooDrunk: false })).toBe(true);
    expect(filmAllowed({ inScene: true, chosen: true, out: false, tooDrunk: false })).toBe(true);
    expect(filmAllowed({ inScene: true, chosen: false, out: false, tooDrunk: false })).toBe(false);
    expect(filmAllowed({ inScene: true, chosen: true, out: false, tooDrunk: true })).toBe(false);
    expect(filmAllowed({ inScene: false, chosen: true, out: true, tooDrunk: false })).toBe(false);
  });

  it("posts a sex scene as the boldest post there is", () => {
    const clip = filmedShot(true, "apron");
    expect(clip.kind).toBe("bare");
    expect(clip.shot.tier).toBe(3);
    expect(filmedShot(false, "apron").shot.tier).toBe(0);
  });
});

describe("likes coming in, and the stream", () => {
  it("brings a post's likes in over the hour, all of them by the end", () => {
    expect(likesShown(100, 0, 0)).toBe(0);
    const early = likesShown(100, 0.25, 0);
    expect(early).toBeGreaterThan(25);
    expect(likesShown(100, 1, 0)).toBe(100);
    // The clock standing still: they come in by real time.
    expect(likesShown(100, 0, 90)).toBe(100);
  });

  it("counts more watching the more followers and hype", () => {
    expect(streamViewers(0, 50)).toBeGreaterThanOrEqual(1);
    expect(streamViewers(500, 80)).toBeGreaterThan(streamViewers(500, 20));
    expect(streamViewers(1000, 50)).toBeGreaterThan(streamViewers(100, 50));
  });

  it("plays the stream's hype as the rules count it, as it goes", () => {
    const requests: Feed.StreamRequest[] = [
      { id: "a", at: 2, ttl: 5, tier: 0, tip: 2, text: "Pour one!" },
      { id: "b", at: 8, ttl: 5, tier: 1, tip: 2, text: "Twirl!" },
    ];
    const start = streamSoFar(requests, [], 1, 1);
    expect(start.hype).toBe(Feed.STREAM_START_HYPE - 1);
    const took = streamSoFar(requests, [{ id: "a", at: 3, accept: true }], 4, 1);
    expect(took.hype).toBe(Feed.STREAM_START_HYPE - 4 + Feed.STREAM_TAKE);
    expect(took.tips).toBe(2);
  });
});

describe("the phone through the tavern", () => {
  function dayOne(): Tavern {
    const t = new Tavern(11);
    t.random = seeded(3);
    t.gold = 20;
    return t;
  }

  it("posts a live shot by day, once, and never one bolder than she's ready for", () => {
    const t = dayOne();
    const lace = Feed.framedShoot({ post: "stew", outfit: "lace", prop: "stew", angle: "above" }, 0.9);
    expect(lace.tier).toBe(3);
    expect(t.feedPostPhoto("stew", lace)).toBeNull();
    expect(t.postedToday).toBe(false);
    const stew = Feed.framedShoot({ post: "stew", outfit: "apron", prop: "stew", angle: "above" }, 0.9);
    const out = t.feedPostPhoto("stew", stew);
    expect(out).not.toBeNull();
    expect(out!.shot).toEqual(stew);
    expect(t.gold).toBe(19);
    expect(t.feedPostPhoto("pour", stew)).toBeNull();
  });

  it("counts a filmed clip she posts", () => {
    const t = dayOne();
    const shot = Feed.framedShoot({ post: "pour", outfit: "apron", prop: "tankard", angle: "front" }, 0.9);
    expect(t.feedPostPhoto("pour", shot, "the brawl")).not.toBeNull();
    expect(t.feedFilmed).toBe(1);
    expect(t.snapshot().feed?.filmed).toBe(1);
  });

  it("goes live while the bar's open, and takes her answers' times", () => {
    const t = dayOne();
    t.phase = "service";
    expect(t.canStream).toBe(true);
    expect(t.feedGoLive()).toBe(true);
    let result = null;
    while (t.feedStreamRequest) {
      const req = t.feedStreamRequest;
      result = t.feedStreamAnswer(false, req.at + 1);
    }
    expect(result).not.toBeNull();
    // Five turned down, each a second after it came in: the hype only drains and dips.
    expect(result!.declined + result!.missed).toBe(5);
    expect(result!.taken).toBe(0);
  });

  it("won't let her choose to go on camera too drunk to say yes", () => {
    const t = dayOne();
    expect(t.tooDrunkToChoose).toBe(false);
    t.drunk = 1;
    expect(t.tooDrunkToChoose).toBe(true);
  });
});

/** A stand-in body with her rig's bones where hers are (her rest is the identity, lined up with the world). */
function standIn(): Object3D {
  const root = new Group();
  root.name = "Female";
  const bone = (name: string, parent: Object3D, x: number, y: number, z: number) => {
    const b = new Object3D();
    b.name = `Female_${name}`;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };
  const hips = bone("Hips", root, 0, 1.023, -0.071);
  const torso = bone("Torso", hips, 0, 0.092, 0.006);
  bone("Head", torso, 0, 0.351, 0.028);
  const upper = bone("UpperArm_R", torso, 0.125, 0.274, 0.077);
  const fore = bone("ForeArm_R", upper, 0.063, -0.218, 0.083);
  bone("HandFingers_R", fore, 0.089, -0.322, 0.015);
  bone("UpperArm_L", torso, -0.125, 0.274, 0.077);
  bone("ForeArm_L", torso.getObjectByName("Female_UpperArm_L")!, -0.063, -0.218, 0.083);
  root.updateMatrixWorld(true);
  return root;
}

describe("her arm out to the phone", () => {
  it("reaches her palm to each angle's spot, or as near as her arm goes", () => {
    for (const grip of ["selfie", "rear"] as const) {
      for (const angle of ["front", "shoulder", "above", "low"] as const) {
        const body = standIn();
        const rig = selfieRig(body, "Female")!;
        const target = reachPoint(rig, 0, PHONE_REACH[grip === "rear" ? "rear" : angle]);
        applySelfie(rig, { grip, angle, heading: 0, arm: 1, lookWeight: 0, pose: null, posed: 0, turnAway: 0 });
        body.updateMatrixWorld(true);
        const palm = palmPoint(rig);
        const shoulder = rig.bones.upperR!.getWorldPosition(new Vector3());
        const reach = shoulder.distanceTo(target);
        // Within reach, the palm's on the spot; past it, the arm points straight at it.
        if (reach < 0.5) expect(palm.distanceTo(target)).toBeLessThan(0.03);
        else {
          const toTarget = target.clone().sub(shoulder).normalize();
          const toPalm = palm.clone().sub(shoulder).normalize();
          expect(toTarget.dot(toPalm)).toBeGreaterThan(0.99);
        }
      }
    }
  });

  it("has a pose for every post kind", () => {
    expect(new Set(SELFIE_POSES.map((p) => POSE_POST[p]))).toEqual(new Set(Feed.POST_KINDS));
  });
});

import { describe, expect, it } from "vitest";
import {
  DRUNK_FUMBLE,
  HOLD_BASE,
  HOLD_DOING,
  holdPrompt,
  holdSeconds,
  HoldTracker,
  POUR_SECONDS,
  POUR_TILT,
  QUICK_POUR_SECONDS,
  WASH_MOST,
  WASH_START,
  workMotion,
  type Hold,
  type HoldOffer,
} from "../src/game/holdwork";
import { Tavern, type Station, type Target } from "../src/game/tavern";

const station = (s: Station): Target => ({ kind: "station", station: s });
const idle = { listeningTo: null, night: true };
const pour: Hold = { work: "pour", seconds: 1, item: "ale" };
const offer = (key = "tap|Pour ale", hold = pour): HoldOffer => ({ key, hold });

/** Runs the tracker for `seconds` in steps of 0.1, E held on the same job; returns every step's result. */
function holdFor(tracker: HoldTracker, seconds: number, on: HoldOffer | null = offer()): ("start" | "done" | null)[] {
  const steps: ("start" | "done" | null)[] = [];
  for (let i = 0; i < Math.round(seconds * 10); i++) steps.push(tracker.update(0.1, on, true, false));
  return steps;
}

describe("how long held work takes", () => {
  it("pours a mug in a second and a half sober, quicker with the Better tap", () => {
    expect(holdSeconds("pour", { drunk: 0 })).toBe(POUR_SECONDS);
    expect(holdSeconds("pour", { drunk: 0, quickTap: true })).toBe(QUICK_POUR_SECONDS);
    expect(POUR_SECONDS).toBeGreaterThanOrEqual(1);
    expect(POUR_SECONDS).toBeLessThanOrEqual(1.5);
  });

  it("is slower drunk, half as slow again at her drunkest, for every job", () => {
    for (const work of ["pour", "bottle", "ladle", "mop", "sweep", "brush", "wash"] as const) {
      const sober = holdSeconds(work, { drunk: 0 });
      expect(holdSeconds(work, { drunk: 1 })).toBeCloseTo(sober * (1 + DRUNK_FUMBLE));
      expect(holdSeconds(work, { drunk: 0.5 })).toBeGreaterThan(sober);
    }
  });

  it("keeps the short jobs short: between half a second and a second and a half sober", () => {
    for (const seconds of Object.values(HOLD_BASE)) {
      expect(seconds).toBeGreaterThanOrEqual(0.5);
      expect(seconds).toBeLessThanOrEqual(1.5);
    }
  });

  it("washes up a little longer the more there is, but never past its cap", () => {
    const one = holdSeconds("wash", { drunk: 0, pieces: 1 });
    const four = holdSeconds("wash", { drunk: 0, pieces: 4 });
    expect(one).toBeGreaterThan(WASH_START);
    expect(four).toBeGreaterThan(one);
    expect(holdSeconds("wash", { drunk: 0, pieces: 40 })).toBe(WASH_MOST);
  });
});

describe("the hold tracker", () => {
  it("starts on a fresh press and is done once the time is up, not before", () => {
    const tracker = new HoldTracker();
    expect(tracker.progress).toBeNull();
    expect(tracker.update(0.1, offer(), true, true)).toBe("start");
    expect(tracker.current).toBe(pour);
    const steps = holdFor(tracker, 1);
    expect(steps.slice(0, -1).every((s) => s === null)).toBe(true);
    expect(steps[steps.length - 1]).toBe("done");
    expect(tracker.current).toBeNull();
  });

  it("fills its progress from 0 to 1", () => {
    const tracker = new HoldTracker();
    tracker.update(0.1, offer(), true, true);
    expect(tracker.progress).toBe(0);
    holdFor(tracker, 0.5);
    expect(tracker.progress).toBeCloseTo(0.5);
  });

  it("drops the hold with nothing done when E is let go early", () => {
    const tracker = new HoldTracker();
    tracker.update(0.1, offer(), true, true);
    holdFor(tracker, 0.5);
    expect(tracker.update(0.1, offer(), false, false)).toBeNull();
    expect(tracker.current).toBeNull();
    // Pressing again starts over from nothing.
    tracker.update(0.1, offer(), true, true);
    expect(tracker.progress).toBe(0);
  });

  it("drops the hold when she aims off the job, or it stops being a held one", () => {
    const tracker = new HoldTracker();
    tracker.update(0.1, offer(), true, true);
    holdFor(tracker, 0.3);
    expect(tracker.update(0.1, offer("pot|Take stew (3 left)"), true, false)).toBeNull();
    expect(tracker.current).toBeNull();
    tracker.update(0.1, offer(), true, true);
    expect(tracker.update(0.1, null, true, false)).toBeNull();
    expect(tracker.current).toBeNull();
  });

  it("doesn't start without a press, so holding on after one mug doesn't pour the next", () => {
    const tracker = new HoldTracker();
    expect(holdFor(tracker, 3)).toEqual(Array(30).fill(null));
    tracker.update(0.1, offer(), true, true);
    expect(holdFor(tracker, 3).filter((s) => s === "done")).toHaveLength(1);
    expect(tracker.current).toBeNull();
  });

  it("can be let go of on purpose", () => {
    const tracker = new HoldTracker();
    tracker.update(0.1, offer(), true, true);
    tracker.cancel();
    expect(tracker.current).toBeNull();
    expect(tracker.progress).toBeNull();
  });
});

describe("the prompt", () => {
  it("says to hold E for a held job, what she's doing while it fills, and E for the rest", () => {
    expect(holdPrompt("Pour ale", pour, null)).toBe("Hold E: Pour ale");
    expect(holdPrompt("Pour ale", pour, 0.4)).toBe(`${HOLD_DOING.pour}...`);
    expect(holdPrompt("Take bread", undefined, null)).toBe("E: Take bread");
  });
});

describe("the work in her hands", () => {
  it("tips the mug under the tap and brings it upright as it fills", () => {
    expect(workMotion("pour", 0, 0).tilt).toBeCloseTo(POUR_TILT);
    expect(workMotion("pour", 0.5, 0).tilt).toBeCloseTo(POUR_TILT / 2);
    expect(workMotion("pour", 1, 0).tilt).toBe(0);
  });

  it("goes round in small circles with the rag, and stays near her hands", () => {
    const a = workMotion("mop", 0.3, 0);
    const b = workMotion("mop", 0.3, 0.1);
    expect(a.x === b.x && a.z === b.z).toBe(false);
    for (const t of [0, 0.13, 0.4, 1.7]) {
      const m = workMotion("wash", 0.5, t);
      expect(Math.hypot(m.x, m.y, m.z)).toBeLessThan(0.1);
      expect(m.tilt).toBe(0);
    }
  });
});

describe("the rules' held jobs", () => {
  function opened(): Tavern {
    const t = new Tavern(11);
    t.rollRandom = () => 0.5;
    t.open();
    t.tick(0, idle);
    return t;
  }

  it("holds the pour, the ladle and the cleaning, but not bread, a cask or serving", () => {
    const t = opened();
    expect(t.prompt(0, station("tap"))?.hold).toMatchObject({ work: "pour", item: "ale" });
    expect(t.prompt(0, station("bread"))?.hold).toBeUndefined();
    expect(t.prompt(0, station("barrel"))?.hold).toBeUndefined();
    // Start the stew (a press), let it cook, then ladle it (held).
    expect(t.prompt(0, station("pot"))?.hold).toBeUndefined();
    t.interact(0, station("pot"));
    for (let i = 0; i < 100 && t.potState !== "ready"; i++) t.tick(0.1, idle);
    expect(t.prompt(0, station("pot"))?.hold).toMatchObject({ work: "ladle", item: "stew" });
  });

  it("holds the mopping, sweeping and brushing down, and the washing up", () => {
    const t = opened();
    const works = { spill: "mop", dust: "sweep", cobweb: "brush" } as const;
    for (const kind of ["spill", "dust", "cobweb"] as const) t.messes.push({ id: 900 + t.messes.length, kind, spots: [0] });
    for (const mess of t.messes) {
      const hold = t.prompt(0, { kind: "mess", id: mess.id })?.hold;
      if (mess.kind === "dishes") expect(hold).toBeUndefined();
      else expect(hold?.work).toBe(works[mess.kind]);
    }
    // Clearing a table is a press; washing what's cleared is held, a little longer the more there is.
    t.tub.push("cup");
    const one = t.prompt(0, station("wash"))!.hold!;
    expect(one.work).toBe("wash");
    t.tub.push("dish", "dish", "cup");
    expect(t.prompt(0, station("wash"))!.hold!.seconds).toBeGreaterThan(one.seconds);
  });

  it("is slower to pour drunk, by the same rule", () => {
    const t = opened();
    const sober = t.prompt(0, station("tap"))!.hold!.seconds;
    t.drunk = 1;
    expect(t.prompt(0, station("tap"))!.hold!.seconds).toBeCloseTo(sober * (1 + DRUNK_FUMBLE));
  });

  it("leaves nothing used up until the hold is done: the prompt alone pours nothing", () => {
    const t = opened();
    const cups = t.cleanWare.cup;
    t.prompt(0, station("tap"));
    expect(t.cleanWare.cup).toBe(cups);
    expect(t.carrying[0]).toBeNull();
  });
});

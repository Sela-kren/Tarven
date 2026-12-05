import { describe, expect, it } from "vitest";
import {
  firstEnabled,
  LINE_BASE,
  LINE_PER_CHAR,
  lineTime,
  stepHighlight,
  talkIsLive,
  unquote,
  WALK_AWAY,
  walkedAway,
  type TalkFacts,
} from "../src/game/livetalk";
import { Tavern, type TalkChoice } from "../src/game/tavern";

const pick = (label: string, disabled = false): TalkChoice => ({ label, disabled });

describe("live talk line timing", () => {
  it("gives every line a base time plus a little per letter", () => {
    expect(lineTime("")).toBeCloseTo(LINE_BASE);
    expect(lineTime("x".repeat(40))).toBeCloseTo(1.2 + 0.045 * 40);
    expect(LINE_PER_CHAR).toBeCloseTo(0.045);
  });

  it("keeps a longer line up longer", () => {
    expect(lineTime("A much longer line than that one.")).toBeGreaterThan(lineTime("Short."));
  });
});

describe("live talk answer highlight", () => {
  const choices = [pick("Drink with them"), pick("Sell them a jug", true), pick("Dance"), pick("Get back to work")];

  it("starts on the first answer she can pick", () => {
    expect(firstEnabled(choices)).toBe(0);
    expect(firstEnabled([pick("a", true), pick("b")])).toBe(1);
    expect(firstEnabled([pick("a", true)])).toBe(-1);
  });

  it("steps down past greyed-out answers", () => {
    expect(stepHighlight(choices, 0, 1)).toBe(2);
    expect(stepHighlight(choices, 2, 1)).toBe(3);
  });

  it("wraps round past either end", () => {
    expect(stepHighlight(choices, 3, 1)).toBe(0);
    expect(stepHighlight(choices, 0, -1)).toBe(3);
    expect(stepHighlight(choices, 2, -1)).toBe(0);
  });

  it("steps several at a time, and from nothing highlighted", () => {
    expect(stepHighlight(choices, 0, 2)).toBe(3);
    expect(stepHighlight(choices, -1, 1)).toBe(0);
    expect(stepHighlight(choices, -1, -1)).toBe(3);
  });

  it("has nothing to land on when every answer is greyed out", () => {
    expect(stepHighlight([pick("a", true), pick("b", true)], 0, 1)).toBe(-1);
    expect(stepHighlight([], 0, 1)).toBe(-1);
  });
});

describe("walking off from a live talk", () => {
  it("ends the talk past about two and a half metres", () => {
    expect(WALK_AWAY).toBeCloseTo(2.5);
    expect(walkedAway(1.4)).toBe(false);
    expect(walkedAway(2.5)).toBe(false);
    expect(walkedAway(2.6)).toBe(true);
  });

  it("gives a little more room to a talk begun from further off", () => {
    expect(walkedAway(3.1, 2.8)).toBe(false);
    expect(walkedAway(3.4, 2.8)).toBe(true);
  });
});

describe("talkIsLive", () => {
  const ordinary: TalkFacts = {
    kind: "party",
    choices: [pick("Drink with them"), pick("Sell them a jug"), pick("Get back to work")],
    dare: false,
    staged: false,
  };

  it("plays a party's table talk and a tipped drink on the floor", () => {
    expect(talkIsLive(ordinary)).toBe(true);
    expect(talkIsLive({ ...ordinary, kind: "tip" })).toBe(true);
  });

  it("keeps touches, grabs, looks and the lantern booking on the talk screen", () => {
    for (const kind of ["touch", "grab", "show", "lantern"] as const) expect(talkIsLive({ ...ordinary, kind })).toBe(false);
    expect(talkIsLive({ ...ordinary, kind: null })).toBe(false);
  });

  it("hands a strip dare to the talk screen", () => {
    expect(talkIsLive({ ...ordinary, dare: true })).toBe(false);
  });

  it("keeps a staged moment staged", () => {
    expect(talkIsLive({ ...ordinary, staged: true })).toBe(false);
  });

  it("needs a way to walk off: a greyed-out last answer must be answered on the talk screen", () => {
    expect(talkIsLive({ ...ordinary, choices: [pick("Drink"), pick("Turn it down", true)] })).toBe(false);
    expect(talkIsLive({ ...ordinary, choices: [] })).toBe(false);
    expect(talkIsLive({ ...ordinary, choices: [pick("Drink", true), pick("Leave", true)] })).toBe(false);
  });
});

describe("the tavern's side of talkIsLive", () => {
  const TABLES = ["A", "A", "B", "B", "C", "C", "C", "Bar", "Bar", "Bar", "Bar"];
  const idle = { listeningTo: null, night: true };

  it("names a party's talk, which plays live until she leaves the table", () => {
    const t = new Tavern(TABLES.length, TABLES);
    t.open();
    t.tick(0, idle);
    for (let i = 0; i < 180; i++) t.tick(0.1, idle);
    for (const guest of t.guests) t.guestArrived(guest.id);
    expect(t.talkKind).toBeNull();
    const host = t.guests.find((g) => g.party === 0)!;
    t.interact(0, { kind: "guest", id: host.id });
    expect(t.talkKind).toBe("party");
    expect(t.talkDare).toBe(false);
    expect(talkIsLive({ kind: t.talkKind, choices: t.talkChoices, dare: t.talkDare, staged: false })).toBe(true);
    t.chooseTalk(t.talkChoices.length - 1);
    expect(t.talkKind).toBeNull();
    expect(t.talkDare).toBe(false);
  });
});

describe("bubble text", () => {
  it("drops the quote marks round a spoken line", () => {
    expect(unquote("\"Have one on me!\"")).toBe("Have one on me!");
    expect(unquote("They cheer.")).toBe("They cheer.");
    expect(unquote("\"One,\" he says, \"two.\"")).toBe("\"One,\" he says, \"two.\"");
  });
});

import { describe, expect, it } from "vitest";
import { edgeArrow, guestCue, iconFade, orderRows, screenDirection, secondsLeft, urgencyOf, type CueGuest } from "../src/game/guesticons";

const guest = (id: number, changes: Partial<CueGuest> = {}): CueGuest => ({
  id,
  status: "waiting",
  ordered: true,
  order: "ale",
  patience: 40,
  maxPatience: 40,
  mood: "calm",
  ...changes,
});

const label = (g: CueGuest) => ({ name: `Guest ${g.id}`, table: `Table ${g.id}` });

describe("guest icons: what shows over a head", () => {
  it("calls her over until she's taken the order, then shows what they want", () => {
    expect(guestCue(guest(1, { ordered: false, order: "stew" }), null)?.glyph).toBe("call");
    expect(guestCue(guest(1, { order: "stew" }), null)?.glyph).toBe("stew");
    expect(guestCue(guest(1, { order: "cask" }), null)?.glyph).toBe("cask");
  });

  it("shows nothing for someone eating, walking in or leaving", () => {
    expect(guestCue(guest(1, { status: "eating" }), null)).toBeNull();
    expect(guestCue(guest(1, { status: "arriving" }), null)).toBeNull();
    expect(guestCue(guest(1, { status: "leaving" }), null)).toBeNull();
  });

  it("turns amber, then red, then pulses as patience runs out", () => {
    expect(guestCue(guest(1, { patience: 30 }), null)).toMatchObject({ urgency: "calm", pulse: false });
    expect(guestCue(guest(1, { patience: 15 }), null)).toMatchObject({ urgency: "amber", pulse: false });
    expect(guestCue(guest(1, { patience: 8 }), null)).toMatchObject({ urgency: "red", pulse: false });
    expect(guestCue(guest(1, { patience: 3 }), null)).toMatchObject({ urgency: "red", pulse: true });
    expect(urgencyOf(0.5)).toBe("calm");
    expect(urgencyOf(0.49)).toBe("amber");
    expect(urgencyOf(0.24)).toBe("red");
  });

  it("wants an arrow for someone waiting to order or short of patience, not a calm one waiting on their drink", () => {
    expect(guestCue(guest(1, { ordered: false }), null)?.needsYou).toBe(true);
    expect(guestCue(guest(1), null)?.needsYou).toBe(false);
    expect(guestCue(guest(1, { patience: 15 }), null)?.needsYou).toBe(true);
  });

  it("marks the guest spoiling for a fight, pulsing once they come for her, and only them", () => {
    const brewing = { guestId: 2, stage: "brewing" as const };
    expect(guestCue(guest(2, { status: "eating" }), brewing)).toMatchObject({ glyph: "anger", urgency: "red", pulse: false, needsYou: true });
    expect(guestCue(guest(2), { guestId: 2, stage: "coming" })?.pulse).toBe(true);
    expect(guestCue(guest(1), brewing)?.glyph).toBe("ale");
  });
});

describe("guest icons: the order list", () => {
  it("lists open orders by seconds left before they walk out, a short-fused guest first", () => {
    const guests = [
      guest(1, { patience: 30, maxPatience: 40 }),
      // Less of the bar left, but a forgiving mood: more seconds than guest 3.
      guest(2, { patience: 12, maxPatience: 70, mood: "idolize" }),
      guest(3, { patience: 15, maxPatience: 40, mood: "angry" }),
      guest(4, { status: "eating" }),
    ];
    const { rows, more } = orderRows(guests, null, label);
    expect(rows.map((r) => r.id)).toEqual([3, 2, 1]);
    expect(more).toBe(0);
    expect(rows[0]).toMatchObject({ name: "Guest 3", table: "Table 3", glyph: "ale", urgency: "amber" });
    expect(secondsLeft({ patience: 15, mood: "angry" })).toBeCloseTo(12);
  });

  it("puts a guest working up to a fight at the top, still showing their order", () => {
    const guests = [guest(1, { patience: 2 }), guest(2, { order: "bread", patience: 40 })];
    const { rows } = orderRows(guests, { guestId: 2, stage: "brewing" }, label);
    expect(rows.map((r) => r.id)).toEqual([2, 1]);
    expect(rows[0].glyph).toBe("bread");
  });

  it("keeps to the most urgent few and counts the rest", () => {
    const guests = Array.from({ length: 9 }, (_, i) => guest(i + 1, { patience: 40 - i }));
    const { rows, more } = orderRows(guests, null, label, 6);
    expect(rows).toHaveLength(6);
    expect(rows[0].id).toBe(9);
    expect(more).toBe(3);
  });
});

describe("guest icons: fading with distance", () => {
  it("shrinks and fades far off, but an urgent icon stays readable", () => {
    const near = iconFade(2, "calm");
    const far = iconFade(20, "calm");
    expect(near.scale).toBeGreaterThan(far.scale);
    expect(near.opacity).toBe(1);
    expect(far.opacity).toBeCloseTo(0.4);
    expect(iconFade(20, "red").opacity).toBeGreaterThanOrEqual(0.85);
    expect(far.scale).toBeGreaterThanOrEqual(0.55);
  });
});

describe("guest icons: edge arrows", () => {
  const W = 1000;
  const H = 600;
  const inset = { top: 100, right: 30, bottom: 120, left: 30 };

  it("knows what's on screen and what isn't", () => {
    // Straight ahead, 5 m off.
    expect(screenDirection(0, 0, -5, 1, 1.5, W / 2, H / 2)).toMatchObject({ onScreen: true, dx: 0 });
    // Far off to the right of the view.
    const right = screenDirection(10, 0, -2, 1, 1.5, W / 2, H / 2);
    expect(right.onScreen).toBe(false);
    expect(right.dx).toBeGreaterThan(W / 2);
  });

  it("draws something behind her as down the screen, to the side it's on", () => {
    const behind = screenDirection(0, 0.5, 4, 1, 1.5, W / 2, H / 2);
    expect(behind.onScreen).toBe(false);
    expect(behind.dy).toBeGreaterThan(0);
    expect(behind.dx).toBe(0);
    const behindLeft = screenDirection(-3, 0, 1, 1, 1.5, W / 2, H / 2);
    expect(behindLeft.dx).toBeLessThan(0);
    expect(Math.abs(behindLeft.dx)).toBeGreaterThan(behindLeft.dy);
  });

  it("puts the arrow where the line from the middle meets the kept-clear edge, pointing out", () => {
    const right = edgeArrow(800, 0, W, H, inset);
    expect(right).toMatchObject({ x: W - inset.right, y: H / 2 });
    expect(right.angle).toBeCloseTo(0);
    const down = edgeArrow(0, 50, W, H, inset);
    expect(down.x).toBe(W / 2);
    expect(down.y).toBe(H - inset.bottom);
    expect(down.angle).toBeCloseTo(Math.PI / 2);
    const up = edgeArrow(0, -50, W, H, inset);
    expect(up.y).toBe(inset.top);
    // A corner: whichever edge the line reaches first.
    const corner = edgeArrow(-1000, -1000, W, H, inset);
    expect(corner.y).toBe(inset.top);
    expect(corner.x).toBeCloseTo(W / 2 - (H / 2 - inset.top));
    expect(corner.angle).toBeCloseTo((-3 * Math.PI) / 4);
  });

  it("points down when there's no direction to go on", () => {
    const none = edgeArrow(0, 0, W, H, inset);
    expect(none.y).toBe(H - inset.bottom);
    expect(none.angle).toBeCloseTo(Math.PI / 2);
  });
});

/**
 * Hands-on tavern work (2026-12-04, "step 1: hands-on serving"): now the game is played live at her level, the jobs
 * that take time take it in her hands. Holding E (or the left mouse button, with the pointer taken) at the tap fills
 * a mug; at the pot it ladles a bowl; at a puddle, the dust, a cobweb or the wash tub it scrubs. Let go early and
 * nothing is done: nothing is used up either. Quick jobs (taking bread, a cask, serving, clearing a table) stay a
 * plain press.
 *
 * The rules (tavern.ts) say which jobs are held and for how long, and do the job in one go once the hold is over;
 * the game (game.ts) keeps the time with a HoldTracker and shows it filling round the aim dot. This file is the part
 * of it with no screen in it: the times, the tracker, the words and how the work moves in her hands.
 */
import type { Effect } from "./audio";
import type { Item } from "./tavern";

/** The jobs done by holding E. */
export type HoldWork = "pour" | "bottle" | "ladle" | "mop" | "sweep" | "brush" | "wash";

/** A held job as the rules offer it: what it is, how long it takes, and what it leaves in her hands, if anything. */
export interface Hold {
  work: HoldWork;
  seconds: number;
  /** The cup or bowl it fills, shown in her hands as she works; nothing for the cleaning, which uses a rag. */
  item?: Item;
}

/** A mug of ale from the tap, seconds; the Better tap upgrade pours almost twice as fast. */
export const POUR_SECONDS = 1.5;
export const QUICK_POUR_SECONDS = 0.8;
/**
 * How much slower drunk hands are at all of it (GAME_CONCEPT 5.2, "pours get slower"): half as slow again at her
 * drunkest. The same for the cloth as the tap: a sloppy barmaid scrubs as slowly as she pours.
 */
export const DRUNK_FUMBLE = 0.5;
/** The other jobs' times, sober, seconds: a short pour off the shelf, a ladle, and the three kinds of cleaning. */
export const HOLD_BASE: Record<Exclude<HoldWork, "pour" | "wash">, number> = {
  bottle: 0.8,
  ladle: 1,
  mop: 1.3,
  sweep: 1,
  brush: 0.7,
};
/** Washing up: a start, a little more for each cup or dish in the tub, and no longer than this however many. */
export const WASH_START = 0.5;
export const WASH_EACH = 0.12;
export const WASH_MOST = 1.5;

/** How long a held job takes. `pieces` is how many cups and dishes are being washed (wash only). */
export function holdSeconds(work: HoldWork, facts: { drunk: number; quickTap?: boolean; pieces?: number }): number {
  let base: number;
  if (work === "pour") base = facts.quickTap ? QUICK_POUR_SECONDS : POUR_SECONDS;
  else if (work === "wash") base = Math.min(WASH_MOST, WASH_START + WASH_EACH * Math.max(1, facts.pieces ?? 1));
  else base = HOLD_BASE[work];
  return base * (1 + DRUNK_FUMBLE * Math.max(0, facts.drunk));
}

/** What she's doing while the hold fills, for the prompt: "Pouring...". */
export const HOLD_DOING: Record<HoldWork, string> = {
  pour: "Pouring",
  bottle: "Pouring",
  ladle: "Ladling",
  mop: "Mopping",
  sweep: "Sweeping",
  brush: "Brushing",
  wash: "Washing up",
};

/** The sound as she starts: the tap running, the pot, the cloth. What it ends with is the rules' own cue. */
export const HOLD_SOUNDS: Record<HoldWork, Effect> = {
  pour: "pour",
  bottle: "pour",
  ladle: "stewStart",
  mop: "wipe",
  sweep: "wipe",
  brush: "wipe",
  wash: "wipe",
};

/**
 * The prompt for a job, as the aim dot shows it. A held job says to hold E until it's begun, then what she's doing
 * while it fills (the bar under it shows how far, hud.css); anything else is the usual "E: ...".
 */
export function holdPrompt(label: string, hold: Hold | undefined, progress: number | null): string {
  if (!hold) return `E: ${label}`;
  if (progress === null) return `Hold E: ${label}`;
  return `${HOLD_DOING[hold.work]}...`;
}

/** What the game offers the tracker each frame: the job E would do now, or null if it isn't a held one. */
export interface HoldOffer {
  /** Which job this is: the thing aimed at and what it says. Aiming off it, or it changing, lets go. */
  key: string;
  hold: Hold;
}

/**
 * Keeps the time on a held job. A hold starts with a fresh press of E on a held job, fills while E stays down on the
 * same job, and is done once it's full; let go, or aim off it, and it's dropped with nothing done. Once done, E has
 * to be let go and pressed again for the next one, so holding on doesn't pour a second mug by itself.
 */
export class HoldTracker {
  private key: string | null = null;
  private hold: Hold | null = null;
  private elapsed = 0;

  /** The job being held, or null. */
  get current(): Hold | null {
    return this.hold;
  }

  /** How far the hold has got, 0 to 1, or null when nothing is held. */
  get progress(): number | null {
    return this.hold ? Math.min(1, this.elapsed / Math.max(1e-6, this.hold.seconds)) : null;
  }

  /**
   * One frame. `offer` is the held job E is on now (null if none), `down` whether E is down, `pressed` whether it
   * went down this frame. Returns "start" on the frame a hold begins, "done" on the frame it fills (the caller does
   * the job then), otherwise null.
   */
  update(dt: number, offer: HoldOffer | null, down: boolean, pressed: boolean): "start" | "done" | null {
    if (this.hold && (!down || !offer || offer.key !== this.key)) this.cancel();
    if (!this.hold) {
      if (!pressed || !down || !offer) return null;
      this.key = offer.key;
      this.hold = offer.hold;
      this.elapsed = 0;
      return "start";
    }
    this.elapsed += dt;
    // A hair's leeway, so frame times that add up to the time (0.1 ten times) count as full.
    if (this.elapsed < this.hold.seconds - 1e-6) return null;
    this.cancel();
    return "done";
  }

  /** Drops the hold, with nothing done. */
  cancel(): void {
    this.key = null;
    this.hold = null;
    this.elapsed = 0;
  }
}

/** How the work moves in her hands, in metres and radians, about where the thing is held. */
export interface WorkMotion {
  x: number;
  y: number;
  z: number;
  /** Tipped towards her (or away), about the side-to-side axis. */
  tilt: number;
}

export const STILL: WorkMotion = { x: 0, y: 0, z: 0, tilt: 0 };
/** A mug held tipped under the tap as it starts filling, coming upright as it fills: radians. */
export const POUR_TILT = 0.45;
/** A bowl dipping as the ladle goes in: metres, and how many dips a second. */
const LADLE_DIP = 0.025;
const LADLE_RATE = 2.2;
/** The rag going round in circles: metres across and along, and turns a second. */
const SCRUB_ACROSS = 0.06;
const SCRUB_ALONG = 0.035;
const SCRUB_RATE = 2.4;

/** Where the work has got her hands to: `progress` 0 to 1 through the hold, `time` seconds for the rag's circles. */
export function workMotion(work: HoldWork, progress: number, time: number): WorkMotion {
  const p = Math.min(1, Math.max(0, progress));
  switch (work) {
    case "pour":
    case "bottle":
      return { x: 0, y: 0, z: 0, tilt: POUR_TILT * (1 - p) };
    case "ladle":
      return { x: 0, y: -LADLE_DIP * Math.abs(Math.sin(Math.PI * LADLE_RATE * time)) * (1 - p), z: 0, tilt: 0 };
    default: {
      const turn = 2 * Math.PI * SCRUB_RATE * time;
      return { x: SCRUB_ACROSS * Math.cos(turn), y: 0, z: SCRUB_ALONG * Math.sin(turn), tilt: 0 };
    }
  }
}

/**
 * Reading the room from her level (step 2 of playing live, 2026-12-04). From the old top-down camera every table was
 * in sight at once; down at her shoulder it isn't, so three things on the page do that job instead:
 * - an icon over each guest who needs something: a raised hand to order, what they're waiting for once she knows,
 *   or the angry mark of someone spoiling for a fight. It warms to amber and then red as their patience runs out,
 *   and pulses when it's nearly gone. It shrinks and fades with distance, and is never drawn for someone behind her;
 * - a small arrow at the edge of the screen for anyone who needs her and is out of sight (waiting to order, short of
 *   patience, or coming for her), pointing the way to turn, in the same colours;
 * - the order list in the top right, under the clock: every open order, the most urgent first, with a thin patience
 *   bar each, so she can plan the next trip to the bar without looking round.
 * They replace the old floating order icon and patience bar in the room (GuestActor.hudIcons), which were made to be
 * read from above. Only shown while she walks the tavern floor: not in a menu, a talk, build mode or out of doors.
 *
 * The picking and the maths are plain functions at the top, so they can be tested without a page.
 */
import { Vector3, type Camera } from "three";
import { iconSvg, pixelSvg } from "./icons";
import { MOOD_BEHAVIOUR } from "./mood";
import type { Guest, Item, Trouble } from "./tavern";

/** What an icon shows: a raised hand (wants to order), the item they're waiting for, or a guest spoiling for a fight. */
export type Glyph = "call" | Item | "anger";
/** How badly they need her: plenty of patience left, getting short (amber), nearly gone (red). */
export type Urgency = "calm" | "amber" | "red";

/** Below these shares of their patience, the icon turns amber, then red, then pulses. Amber and red match the old bar. */
export const AMBER_BELOW = 0.5;
export const RED_BELOW = 0.25;
export const PULSE_BELOW = 0.12;
/** The most rows the order list shows; the rest are counted underneath. */
export const ORDER_ROWS = 6;
/** The most arrows at the edge at once, the most urgent kept, so the edge never fills up. */
const MAX_ARROWS = 5;

export function urgencyOf(patienceLeft: number): Urgency {
  return patienceLeft < RED_BELOW ? "red" : patienceLeft < AMBER_BELOW ? "amber" : "calm";
}

/** What to show over one guest's head, and whether they're worth an arrow at the edge when she can't see them. */
export interface GuestCue {
  glyph: Glyph;
  urgency: Urgency;
  pulse: boolean;
  /** How much of their patience is left, 0 to 1, or null when it isn't running (someone working up to a fight). */
  patience: number | null;
  /** Needs her now: an arrow points to them when they're off screen. */
  needsYou: boolean;
}

/** The parts of a guest the icons read. */
export type CueGuest = Pick<Guest, "id" | "status" | "ordered" | "order" | "patience" | "maxPatience" | "mood">;

/**
 * The icon for a guest, or null for one who needs nothing (eating and drinking happily, walking in or out).
 * `trouble` is the night's trouble (Tavern.trouble), which may be someone else's.
 */
export function guestCue(guest: CueGuest, trouble: Pick<Trouble, "guestId" | "stage"> | null): GuestCue | null {
  // Working up to a fight: the angry mark, red, and pulsing once they're up and coming for her.
  if (trouble?.guestId === guest.id && guest.status !== "leaving") {
    return { glyph: "anger", urgency: "red", pulse: trouble.stage === "coming", patience: null, needsYou: true };
  }
  if (guest.status !== "waiting") return null;
  const left = Math.max(0, Math.min(1, guest.patience / Math.max(1e-6, guest.maxPatience)));
  const urgency = urgencyOf(left);
  // Until she's taken their order they call her over (what they want is theirs to say); after, what they want.
  return {
    glyph: guest.ordered ? guest.order : "call",
    urgency,
    pulse: left < PULSE_BELOW,
    patience: left,
    needsYou: !guest.ordered || urgency !== "calm",
  };
}

/** Seconds until a waiting guest gives up, at the rate their mood wears their patience down. */
export function secondsLeft(guest: Pick<Guest, "patience" | "mood">): number {
  return Math.max(0, guest.patience) / Math.max(1e-6, MOOD_BEHAVIOUR[guest.mood].patienceDrain);
}

/** One row of the order list. */
export interface OrderRow {
  id: number;
  name: string;
  table: string;
  glyph: Glyph;
  urgency: Urgency;
  pulse: boolean;
  /** Patience left, 0 to 1 (a full bar for someone spoiling for a fight, whose patience has stopped). */
  patience: number;
  /** Seconds until they give up; 0 for someone spoiling for a fight, who goes to the top. */
  seconds: number;
}

/**
 * The open orders, the most urgent first: everyone sitting waiting (to order, or for what they ordered) and anyone
 * working up to a fight, who goes first. Urgency is the seconds left before they walk out, so a short-fused noble
 * comes before a patient farmer with less of the bar left. The first `max`, and how many more there are.
 */
export function orderRows<G extends CueGuest>(
  guests: readonly G[],
  trouble: Pick<Trouble, "guestId" | "stage"> | null,
  label: (guest: G) => { name: string; table: string },
  max = ORDER_ROWS,
): { rows: OrderRow[]; more: number } {
  const rows: OrderRow[] = [];
  for (const guest of guests) {
    const cue = guestCue(guest, trouble);
    if (!cue) continue;
    const fighting = cue.glyph === "anger";
    // A fight's angry mark in the list still says what they were waiting for, if she knows.
    const glyph = fighting && guest.status === "waiting" && guest.ordered ? guest.order : cue.glyph;
    rows.push({
      id: guest.id,
      ...label(guest),
      glyph,
      urgency: cue.urgency,
      pulse: cue.pulse,
      patience: cue.patience ?? 1,
      seconds: fighting ? 0 : secondsLeft(guest),
    });
  }
  rows.sort((a, b) => a.seconds - b.seconds || a.patience - b.patience || a.id - b.id);
  return { rows: rows.slice(0, max), more: Math.max(0, rows.length - max) };
}

/** The order in which urgency counts, for keeping the most urgent arrows. */
const URGENCY_RANK: Record<Urgency, number> = { red: 0, amber: 1, calm: 2 };

/** How big and how solid an icon is at `distance` metres: smaller and fainter further off, but never lost if urgent. */
export function iconFade(distance: number, urgency: Urgency): { scale: number; opacity: number } {
  const scale = Math.max(0.55, Math.min(1.1, 1.2 - distance * 0.05));
  const far = Math.max(0, Math.min(1, (distance - 7) / 9));
  const floor = urgency === "calm" ? 0.4 : 0.85;
  return { scale, opacity: 1 - (1 - floor) * far };
}

/**
 * Which way a point lies on the screen, from the middle, in pixels (y down), and whether it's on the screen at all.
 * `x, y, z` is the point in the camera's own space (it looks down -z); `projX` and `projY` are the projection's
 * scale on each axis (a perspective camera's projectionMatrix elements 0 and 5); `halfW`, `halfH` half the screen.
 * Behind the camera, "behind" is drawn as down the screen, and to the side as to that side: turn the way it points.
 */
export function screenDirection(
  x: number,
  y: number,
  z: number,
  projX: number,
  projY: number,
  halfW: number,
  halfH: number,
): { onScreen: boolean; dx: number; dy: number } {
  if (z < -1e-3) {
    const ndcX = (x * projX) / -z;
    const ndcY = (y * projY) / -z;
    return { onScreen: Math.abs(ndcX) <= 1 && Math.abs(ndcY) <= 1, dx: ndcX * halfW, dy: -ndcY * halfH };
  }
  // Level with the camera or behind it: seen from above, as if the screen's bottom edge were her back.
  return { onScreen: false, dx: x * projX * halfW, dy: Math.max(z, 1e-3) * projY * halfH };
}

/** Space kept clear at each edge of the screen for the HUD, in pixels. */
export interface Inset {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/**
 * Where an edge arrow sits: on the line from the middle of the screen out along (dx, dy), where it meets the
 * rectangle kept inside `inset`, and the way it points (radians, 0 is right, a quarter turn is down). With no
 * direction at all, it points down.
 */
export function edgeArrow(dx: number, dy: number, width: number, height: number, inset: Inset): { x: number; y: number; angle: number } {
  if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) dy = 1;
  const cx = width / 2;
  const cy = height / 2;
  const left = Math.min(cx, inset.left);
  const right = Math.max(cx, width - inset.right);
  const top = Math.min(cy, inset.top);
  const bottom = Math.max(cy, height - inset.bottom);
  let t = Infinity;
  if (dx > 0) t = Math.min(t, (right - cx) / dx);
  if (dx < 0) t = Math.min(t, (left - cx) / dx);
  if (dy > 0) t = Math.min(t, (bottom - cy) / dy);
  if (dy < 0) t = Math.min(t, (top - cy) / dy);
  return { x: cx + dx * t, y: cy + dy * t, angle: Math.atan2(dy, dx) };
}

/** Where the HUD's corners are (hud.css): the stats and log top left, the clock top right, her card bottom left. */
const ARROW_INSET: Inset = { top: 96, right: 30, bottom: 128, left: 30 };
/** The order list sits on the right under the clock: arrows on that side stay this far below it while it's up. */
const LIST_GAP = 18;
/** The icon floats over their head: this high over the floor, in metres (the old icon's height, a touch lower). */
const ICON_HEIGHT = 2.15;
/** Icons for points just past the edge of the screen are still drawn (they're clipped), so they don't pop. */
const ON_SCREEN_SLACK = 1.15;
/** The icon's height with its bar, in pixels: the least room it's given at the top of the screen. */
const TOP_ROOM = 46;

/** A guest's actor in the room, as the icons need it. */
export interface IconActor {
  readonly group: { readonly position: Vector3; readonly visible: boolean };
  /** Turns the old in-room order icon and patience bar off while these icons stand in for them. */
  hudIcons: boolean;
}

interface Marker {
  root: HTMLElement;
  glyph: HTMLElement;
  fill: HTMLElement;
  key: string;
}

interface Arrow {
  root: HTMLElement;
  pointer: HTMLElement;
  glyph: HTMLElement;
  key: string;
}

/** The pixel arrow the edge pointers use, pointing right; rotated to point the way. */
const ARROW_ART = pixelSvg(
  ["....#...", "....##..", "######..", "#######.", "#######.", "######..", "....##..", "....#..."],
  { "#": "currentColor" },
);

const camSpace = new Vector3();

/** The icons, the edge arrows and the order list (see the top of the file). */
export class GuestIcons {
  private readonly root = document.createElement("div");
  private readonly list = document.createElement("div");
  private readonly listRows = document.createElement("div");
  private readonly listMore = document.createElement("div");
  private readonly markers = new Map<number, Marker>();
  private readonly arrows = new Map<number, Arrow>();
  private listKey = "";
  private shown = false;

  constructor() {
    this.root.id = "guest-icons";
    this.root.setAttribute("aria-hidden", "true");
    this.list.id = "order-list";
    this.list.setAttribute("aria-label", "Open orders");
    const title = document.createElement("div");
    title.className = "title";
    title.textContent = "Orders";
    this.listMore.className = "more";
    this.list.append(title, this.listRows, this.listMore);
    // Under the speech bubbles, so what a guest says is never hidden by their own icon.
    const speech = document.getElementById("speech");
    if (speech) speech.before(this.root, this.list);
    else document.body.append(this.root, this.list);
    this.root.hidden = this.list.hidden = true;
  }

  /**
   * Draws everything for this frame. Call once the camera has moved (with the speech bubbles), with `show` false
   * whenever she isn't walking the tavern floor; the old in-room icons come back then.
   */
  render<G extends CueGuest>(
    show: boolean,
    guests: readonly G[],
    trouble: Pick<Trouble, "guestId" | "stage"> | null,
    actors: ReadonlyMap<number, IconActor>,
    camera: Camera,
    label: (guest: G) => { name: string; table: string },
  ): void {
    for (const actor of actors.values()) actor.hudIcons = show;
    if (!show) {
      if (this.shown) this.clear();
      return;
    }
    this.shown = true;
    this.root.hidden = false;

    const width = this.root.clientWidth || window.innerWidth;
    const height = this.root.clientHeight || window.innerHeight;
    camera.updateMatrixWorld();
    const proj = camera.projectionMatrix.elements;
    const live = new Set<number>();
    const wanted: { id: number; cue: GuestCue; dx: number; dy: number }[] = [];

    for (const guest of guests) {
      const actor = actors.get(guest.id);
      if (!actor?.group.visible) continue;
      const cue = guestCue(guest, trouble);
      if (!cue) continue;
      const { x, z } = actor.group.position;
      camSpace.set(x, ICON_HEIGHT, z).applyMatrix4(camera.matrixWorldInverse);
      const dir = screenDirection(camSpace.x, camSpace.y, camSpace.z, proj[0], proj[5], width / 2, height / 2);
      const inView = camSpace.z < -0.05 && Math.abs(dir.dx) <= (width / 2) * ON_SCREEN_SLACK && Math.abs(dir.dy) <= (height / 2) * ON_SCREEN_SLACK;
      if (inView) {
        live.add(guest.id);
        // Kept far enough down that the icon itself isn't cut off by the top of the screen.
        this.place(guest.id, cue, width / 2 + dir.dx, Math.max(TOP_ROOM, height / 2 + dir.dy), camSpace.length());
      }
      if (!dir.onScreen && cue.needsYou) wanted.push({ id: guest.id, cue, dx: dir.dx, dy: dir.dy });
    }
    for (const [id, marker] of this.markers) {
      if (live.has(id)) continue;
      marker.root.remove();
      this.markers.delete(id);
    }

    this.drawList(guests, trouble, label);
    this.drawArrows(wanted, width, height);
  }

  /** Puts one guest's icon over their head. */
  private place(id: number, cue: GuestCue, x: number, y: number, distance: number): void {
    let marker = this.markers.get(id);
    if (!marker) {
      const root = document.createElement("div");
      const glyph = document.createElement("div");
      glyph.className = "glyph";
      const bar = document.createElement("div");
      bar.className = "bar";
      const fill = document.createElement("div");
      fill.className = "fill";
      bar.append(fill);
      root.append(glyph, bar);
      this.root.append(root);
      marker = { root, glyph, fill, key: "" };
      this.markers.set(id, marker);
    }
    const key = `${cue.glyph}|${cue.urgency}|${cue.pulse}|${cue.patience === null}`;
    if (marker.key !== key) {
      marker.key = key;
      marker.root.className = `gicon ${cue.urgency}${cue.pulse ? " pulse" : ""}${cue.patience === null ? " nobar" : ""}`;
      marker.glyph.innerHTML = iconSvg(cue.glyph);
    }
    if (cue.patience !== null) marker.fill.style.width = `${Math.round(cue.patience * 100)}%`;
    const fade = iconFade(distance, cue.urgency);
    marker.root.style.opacity = fade.opacity.toFixed(2);
    marker.root.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -100%) scale(${fade.scale.toFixed(2)})`;
  }

  /** The order list, redrawn only when what it says changes (the bars' widths aside). */
  private drawList<G extends CueGuest>(
    guests: readonly G[],
    trouble: Pick<Trouble, "guestId" | "stage"> | null,
    label: (guest: G) => { name: string; table: string },
  ): void {
    const { rows, more } = orderRows(guests, trouble, label);
    this.list.hidden = rows.length === 0;
    const key = rows.map((r) => `${r.id}:${r.glyph}:${r.urgency}:${r.pulse}:${r.name}:${r.table}`).join(",") + `+${more}`;
    if (key !== this.listKey) {
      this.listKey = key;
      this.listRows.replaceChildren(
        ...rows.map((row) => {
          const line = document.createElement("div");
          line.className = `row ${row.urgency}${row.pulse ? " pulse" : ""}`;
          line.dataset.id = String(row.id);
          line.innerHTML =
            `<span class="glyph">${iconSvg(row.glyph)}</span>` +
            `<span class="who"><b></b><i></i></span>` +
            `<span class="bar"><span class="fill"></span></span>`;
          line.querySelector("b")!.textContent = row.name;
          line.querySelector("i")!.textContent = row.table;
          return line;
        }),
      );
      this.listMore.textContent = more > 0 ? `+${more} more` : "";
      this.listMore.hidden = more === 0;
    }
    rows.forEach((row, i) => {
      const fill = this.listRows.children[i]?.querySelector<HTMLElement>(".fill");
      if (fill) fill.style.width = `${Math.round(row.patience * 100)}%`;
    });
  }

  /** The arrows at the edge of the screen, for the most urgent of those out of sight. */
  private drawArrows(wanted: { id: number; cue: GuestCue; dx: number; dy: number }[], width: number, height: number): void {
    wanted.sort((a, b) => URGENCY_RANK[a.cue.urgency] - URGENCY_RANK[b.cue.urgency] || (a.cue.patience ?? 0) - (b.cue.patience ?? 0));
    const kept = wanted.slice(0, MAX_ARROWS);
    const inset = ARROW_INSET;
    // Keep clear of the order list on the right: an arrow on that side comes no higher than the list's bottom.
    const listBottom = this.list.hidden ? 0 : this.list.offsetTop + this.list.offsetHeight + LIST_GAP;
    const live = new Set<number>();
    for (const { id, cue, dx, dy } of kept) {
      live.add(id);
      let arrow = this.arrows.get(id);
      if (!arrow) {
        const root = document.createElement("div");
        const pointer = document.createElement("div");
        pointer.className = "pointer";
        pointer.innerHTML = ARROW_ART;
        const glyph = document.createElement("div");
        glyph.className = "glyph";
        root.append(pointer, glyph);
        this.root.append(root);
        arrow = { root, pointer, glyph, key: "" };
        this.arrows.set(id, arrow);
      }
      const key = `${cue.glyph}|${cue.urgency}|${cue.pulse}`;
      if (arrow.key !== key) {
        arrow.key = key;
        arrow.root.className = `garrow ${cue.urgency}${cue.pulse ? " pulse" : ""}`;
        arrow.glyph.innerHTML = iconSvg(cue.glyph);
      }
      let at = edgeArrow(dx, dy, width, height, inset);
      // On the right-hand edge, below the order list rather than over it.
      if (listBottom > 0 && at.x > width - inset.right - 1 && at.y < listBottom) {
        at = { ...at, y: Math.min(listBottom, height - inset.bottom) };
      }
      arrow.root.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
      arrow.pointer.style.transform = `translate(-50%, -50%) rotate(${at.angle.toFixed(3)}rad)`;
    }
    for (const [id, arrow] of this.arrows) {
      if (live.has(id)) continue;
      arrow.root.remove();
      this.arrows.delete(id);
    }
  }

  /** Takes everything down: she's left the floor (a menu, a talk, build mode, the street). */
  private clear(): void {
    this.shown = false;
    for (const marker of this.markers.values()) marker.root.remove();
    for (const arrow of this.arrows.values()) arrow.root.remove();
    this.markers.clear();
    this.arrows.clear();
    this.listRows.replaceChildren();
    this.listKey = "";
    this.root.hidden = this.list.hidden = true;
  }
}

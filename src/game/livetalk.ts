import type { Said } from "./chatter";
import { heatTag } from "./hud";
import type { TalkChoice, TalkKind, TalkLine } from "./tavern";

/**
 * Talk without leaving the room (2026-12-04, the game is played live at her level like Supermarket Simulator): an
 * ordinary conversation with a guest plays out on the floor instead of the full talk screen. Their lines go up as a
 * speech bubble over their head and as a subtitle at the bottom of the screen, hers as a subtitle; then her answers
 * come up as a short numbered list beside the dot in the middle of the screen. The night carries on meanwhile: the
 * pointer stays taken, the camera still looks round, the other guests keep waiting and the stew keeps cooking.
 *
 * Anything staged (a touch and its comic panel, a strip dare, a look, a booking that must be answered, a story scene)
 * still opens the full talk screen: talkIsLive decides, in one place, so more can move over later.
 */

/** A line stays up this long, plus LINE_PER_CHAR a letter, before the next comes on by itself. */
export const LINE_BASE = 1.2;
export const LINE_PER_CHAR = 0.045;
/** She can wander a little while she talks; further than this from them (metres) and she's walked off. */
export const WALK_AWAY = 2.5;
/** A talk begun from further off than WALK_AWAY (a long table) gives her this much more than where she started. */
export const WALK_AWAY_SLACK = 0.5;
/** At the start, the camera eases round to the guest over this long, if they're more than TURN_MIN_ANGLE off centre. */
export const TURN_SECONDS = 0.4;
export const TURN_MIN_ANGLE = (35 * Math.PI) / 180;
/** How fast she turns to face whoever she's talking to while she stands, a rate a second (eased). */
export const FACE_RATE = 6;
/** Mouse wheel travel, in pixels, for one step of the highlight: one notch of a wheel, a short swipe of a pad. */
const WHEEL_STEP = 50;
/** After a talk is left by a key, the pointer coming free within this long (ms) is that same press, not another. */
const LOCK_LOSS_GRACE = 600;

/** How long a line stays up before the next comes on by itself, in seconds: long enough to read. */
export function lineTime(text: string): number {
  return LINE_BASE + LINE_PER_CHAR * text.length;
}

/** Whether she has walked off from a talk: `distance` from them now, `from` how far off she stood when it began. */
export function walkedAway(distance: number, from = 0): boolean {
  return distance > Math.max(WALK_AWAY, from + WALK_AWAY_SLACK);
}

/** The first answer she can pick, or -1 if every one is greyed out. */
export function firstEnabled(choices: readonly Pick<TalkChoice, "disabled">[]): number {
  return choices.findIndex((c) => !c.disabled);
}

/**
 * Moves the highlight `step` answers on (down the list; negative goes up), wrapping round past either end and
 * skipping greyed-out answers. From -1 (nothing highlighted) it starts before the first (or after the last, going up).
 * Returns -1 when nothing can be picked.
 */
export function stepHighlight(choices: readonly Pick<TalkChoice, "disabled">[], from: number, step: number): number {
  const count = choices.length;
  if (firstEnabled(choices) < 0) return -1;
  const dir = step < 0 ? -1 : 1;
  let at = from >= 0 && from < count ? from : dir > 0 ? -1 : count;
  for (let moved = 0; moved < Math.max(1, Math.abs(step)); moved++) {
    do {
      at = (((at + dir) % count) + count) % count;
    } while (choices[at].disabled);
  }
  return at;
}

/** What decides whether a conversation plays out on the floor (talkIsLive). */
export interface TalkFacts {
  /** Which sort of conversation it is (Tavern.talkKind). */
  kind: TalkKind | null;
  /** Her answers as they stand. */
  choices: readonly TalkChoice[];
  /** A strip dare is waiting on her answer (Tavern.talkDare). */
  dare: boolean;
  /**
   * Something already holds the screen: the full talk screen is open (a talk that went there stays there), a brawl's
   * reach, a staged camera shot, or she isn't out on the floor at all.
   */
  staged: boolean;
}

/**
 * The sorts of talk that play out on the floor: a party's table, and a guest over the drink they tipped her (a
 * favour, a compliment, a promise come due, a drink pushed on her). Touches and grabs have their comic panels and the
 * Force bar; a look has her show pose and its portraits; the lantern booking must be answered before she can go.
 */
const LIVE_KINDS: readonly TalkKind[] = ["party", "tip"];

/**
 * Whether a conversation plays out live on the floor (true) or on the full talk screen (false). Staged moments stay on
 * the full screen for now: any strip dare, any touch, grab or look, anything with a staged shot, and any talk she can't
 * simply walk away from (its last answer, the one walking off or Esc picks, is greyed out: she must answer first).
 */
export function talkIsLive(facts: TalkFacts): boolean {
  const { kind, choices } = facts;
  if (facts.staged || kind === null || !LIVE_KINDS.includes(kind)) return false;
  if (facts.dare) return false;
  if (choices.length === 0 || firstEnabled(choices) < 0) return false;
  return !choices[choices.length - 1].disabled;
}

/** A guest's words as a bubble shows them: without the quote marks the talk screen writes round them. */
export function unquote(text: string): string {
  const t = text.trim();
  return t.length >= 2 && t.startsWith("\"") && t.endsWith("\"") && t.indexOf("\"", 1) === t.length - 1 ? t.slice(1, -1) : t;
}

/** How a live talk is begun (LiveTalk.start). */
export interface LiveTalkStart {
  /** The guest a line with no guest of its own is said by (the one she's talking to), or null. */
  guestId: number | null;
  /** Her name for her own lines' subtitles. */
  you: string;
  /** Called with the index of the answer she picks. */
  onChoose: (index: number) => void;
}

/** The subtitle and the answers list of a talk on the floor, and where it's up to. */
export class LiveTalk {
  private readonly root = document.createElement("div");
  private readonly subtitle = document.createElement("div");
  private readonly nameEl = document.createElement("span");
  private readonly textEl = document.createElement("span");
  private readonly list = document.createElement("ol");
  private readonly hint = document.createElement("div");
  private lines: TalkLine[] = [];
  private choices: TalkChoice[] = [];
  private onChoose: ((index: number) => void) | null = null;
  private guestId: number | null = null;
  private you = "You";
  private index = 0;
  /** Seconds the line now up has been up. */
  private age = 0;
  /** Whether the lines are done and her answers are up. */
  private picking = false;
  private highlighted = -1;
  private shown = true;
  private wheel = 0;
  /** The pointer came free (Esc, in most browsers, never reaches the page while it's taken): she's leaving. */
  private lockLost = false;
  private leftAt = -Infinity;
  /** How far from them she stood when the talk began, for walkedAway. Set by the game. */
  from = 0;

  constructor(parent: HTMLElement = document.body) {
    this.root.id = "live-talk";
    this.root.setAttribute("aria-live", "polite");
    this.subtitle.className = "live-subtitle";
    this.nameEl.className = "live-name";
    this.textEl.className = "live-text";
    this.subtitle.append(this.nameEl, this.textEl);
    this.list.className = "live-choices";
    this.hint.className = "live-hint";
    this.hint.textContent = "1-9 or wheel, E to answer · walk off or Esc to leave";
    const answers = document.createElement("div");
    answers.className = "live-answers";
    answers.append(this.list, this.hint);
    this.root.append(this.subtitle, answers);
    parent.append(this.root);
    window.addEventListener(
      "wheel",
      (event) => {
        if (!this.choosing || !this.shown) return;
        const pixels = event.deltaMode === 1 ? event.deltaY * 33 : event.deltaMode === 2 ? event.deltaY * 400 : event.deltaY;
        this.wheel += pixels;
        while (Math.abs(this.wheel) >= WHEEL_STEP) {
          const step = Math.sign(this.wheel);
          this.wheel -= step * WHEEL_STEP;
          this.scroll(step);
        }
      },
      { passive: true },
    );
    document.addEventListener("pointerlockchange", () => {
      if (document.pointerLockElement || !this.open || !this.shown || !document.hasFocus()) return;
      if (performance.now() - this.leftAt < LOCK_LOSS_GRACE) return;
      this.lockLost = true;
    });
  }

  get open(): boolean {
    return this.onChoose !== null;
  }

  /** True once the lines are done and her answers are up. */
  get choosing(): boolean {
    return this.open && this.picking;
  }

  /** The guest saying the line up now, or the one she's talking to; null for none. */
  get speakerId(): number | null {
    const line = this.lines[this.index];
    return line?.guestId ?? this.guestId;
  }

  /** Plays `lines` on the floor, then offers `choices`. Called again with the reply to an answer, it carries on. */
  start(lines: readonly TalkLine[], choices: readonly TalkChoice[], how: LiveTalkStart): void {
    this.lines = [...lines];
    this.choices = [...choices];
    this.onChoose = how.onChoose;
    this.guestId = how.guestId;
    this.you = how.you;
    this.index = 0;
    this.age = 0;
    this.wheel = 0;
    this.lockLost = false;
    this.picking = this.lines.length === 0;
    this.highlighted = firstEnabled(this.choices);
    this.root.classList.add("open");
    this.draw();
  }

  close(): void {
    this.onChoose = null;
    this.picking = false;
    this.lockLost = false;
    this.root.classList.remove("open", "choosing");
  }

  /** Shown only while she's out on the floor: a menu or a fade over the room hides it until it's back. */
  show(on: boolean): void {
    if (on === this.shown) return;
    this.shown = on;
    this.root.classList.toggle("hidden", !on);
  }

  /** E or Space while the lines play: on to the next at once, or from the last to her answers. */
  advance(): void {
    if (!this.open || this.picking) return;
    if (this.index < this.lines.length - 1) {
      this.index++;
      this.age = 0;
    } else {
      this.picking = true;
    }
    this.draw();
  }

  /** Picks an answer by its index, once they're up and if it isn't greyed out. */
  choose(index: number): void {
    const choice = this.choices[index];
    if (!this.choosing || !choice || choice.disabled) return;
    this.onChoose?.(index);
  }

  /** E or a left click with the answers up: picks the highlighted one. */
  confirm(): void {
    this.choose(this.highlighted);
  }

  /** The mouse wheel: moves the highlight down (1) or up (-1) the answers, round past either end. */
  scroll(step: number): void {
    if (!this.choosing) return;
    this.highlighted = stepHighlight(this.choices, this.highlighted, step);
    this.drawChoices();
  }

  /** Lines come on by themselves once there's been time to read them. */
  update(dt: number): void {
    if (!this.open) return;
    this.age += dt;
    if (!this.picking && this.age >= lineTime(this.lines[this.index]?.text ?? "")) this.advance();
  }

  /** Whether the pointer came free since last asked (most browsers keep Esc from the page while it's taken). */
  takeLockLoss(): boolean {
    const lost = this.lockLost;
    this.lockLost = false;
    return lost;
  }

  /** The talk was left by a key: the pointer coming free from that same press isn't taken as leaving again. */
  noteLeave(): void {
    this.leftAt = performance.now();
    this.lockLost = false;
  }

  /**
   * The bubble over the head of the guest saying the line up now (kept up while she answers the last one), or null
   * for her own lines and narration, which are only subtitles.
   */
  bubble(): { guestId: number; said: Said } | null {
    if (!this.open) return null;
    const line = this.lines[this.index];
    const id = line?.guestId ?? this.guestId;
    if (!line || line.speaker === null || line.speaker === "You" || id === null) return null;
    return {
      guestId: id,
      // Never fading while it's up: it goes when the line does.
      said: { text: unquote(line.text), tone: "chat", age: this.age, duration: this.age + 1, mood: "calm", aboutYou: false },
    };
  }

  private draw(): void {
    const line = this.lines[this.index];
    this.subtitle.hidden = !line;
    if (line) {
      const narration = line.speaker === null;
      this.subtitle.classList.toggle("narration", narration);
      this.subtitle.classList.toggle("yours", line.speaker === "You");
      this.nameEl.textContent = narration ? "" : line.speaker === "You" ? this.you : line.speaker;
      this.textEl.textContent = line.text;
    }
    this.root.classList.toggle("choosing", this.picking);
    this.drawChoices();
  }

  private drawChoices(): void {
    if (!this.picking) {
      this.list.replaceChildren();
      return;
    }
    const items = this.choices.map((choice, index) => {
      const item = document.createElement("li");
      item.classList.toggle("on", index === this.highlighted);
      item.classList.toggle("disabled", choice.disabled);
      const key = document.createElement("span");
      key.className = "key";
      key.textContent = String(index + 1);
      const label = document.createElement("span");
      label.className = "label";
      label.textContent = choice.label;
      item.append(key, label);
      if (choice.heat) item.append(heatTag(choice.heat));
      return item;
    });
    this.list.replaceChildren(...items);
  }
}

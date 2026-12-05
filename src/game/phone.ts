/**
 * Her phone (FEED_STAR.md §8, WORLD.md: phones, the feed): raised with Tab, a phone in the corner of the screen with
 * her apps on it, while the night goes on round her. Guests keep waiting, the clock keeps running, and she can still
 * walk (at a walk, not a run) with it up; what the dot's on isn't hers to use until she puts it away.
 *
 * - **Camera**: the real room through the phone's own camera (phonecam.ts): the rear camera, or a selfie at arm's
 *   length from the front, over her shoulder, from above or from low, in one of six photo poses (selfie.ts). E (or a
 *   click) is the shutter. What a shot's worth is read off the shot itself (phoneshot.ts), not a tap.
 * - **Roll**: her photos and clips, and posting one (Tavern.feedPostPhoto: by day, one a day, the relay's fee, and only
 *   what her arc and Watched stage allow; a shot bolder than she's ready to post stays in the roll).
 * - **Feed**: her page, followers and likes, her sponsors (and signing one), and her posts with their likes coming in.
 * - **DMs**: today's messages (Tavern.feedDms) and her answers (charm, tease, ignore, block).
 * - **Live**: going live (Tavern.feedGoLive) and the stream played in real time: the chat scrolling, the viewers and
 *   the hype, each dare to take or turn down (turning one down always works) before it runs out.
 *
 * Keys, while it's up and she's walking about with no talk open: 1 to 9 for what's on the screen, E the shutter, Esc
 * back a screen (or away). A talk on the floor keeps E, Space and the numbers (livetalk.ts); the phone's buttons still
 * take a click. The camera roll is kept in this browser (localStorage, `tarven.phone.roll`, small JPEGs), the same
 * whichever save is loaded; if the browser won't keep it, the photos last the session.
 *
 * ---------- For the live scenes (stagepose / livescene work): the filming API ----------
 *
 * Her phone can film any scene she's in by her own choice. What the scene shows is the phone's picture:
 *
 * - `phone.filmFrom(source)`: while a scene's up, tell the phone what it's showing: `{ label, explicit, chosen,
 *   camera?, canvas? }`. `camera` is a camera to film through (the scene's own, an orbit camera); `canvas` a picture
 *   to film instead (the fight/after-hours picture, battleview.ts, is found by itself). `explicit` marks a sex scene
 *   (it posts as the boldest post, tier 3, FEED_STAR.md §2); `chosen` is false for anything she can't stop (KP's
 *   defeat): she can't film that. Null when the scene's over.
 * - `phone.canFilm`: whether she can film now (phoneshot.ts filmAllowed: her own choice, never passed out, never too
 *   drunk to say yes, never a scene she didn't choose).
 * - `phone.startRecording(source?)`: raises the phone to the camera and starts a clip (a few frames, up to
 *   RECORD_SECONDS); `phone.stopRecording()` ends it into the roll and returns it. `phone.recording` says if it's on.
 * - `phone.capture()`: a still of what the phone sees now, into the roll at the end of the frame (`lastShot`).
 *
 * A clip or still of a scene is marked filmed (its label) and posts with `Tavern.feedPostPhoto(kind, shot, label)`,
 * which counts it in `feedFilmed`. Posting is always her choice, from the roll; nothing is ever posted for her.
 */
import type { Camera, Object3D } from "three";
import * as Feed from "./feedstar";
import { FEED_COST } from "./errands";
import type { Input } from "./input";
import type { Sibling } from "./player";
import type { Tavern } from "./tavern";
import type { Soundscape } from "./audio";
import { formatHour, type WorldClock } from "./time";
import { grabCanvas, PhoneCam, type PropSpot } from "./phonecam";
import {
  filmAllowed,
  filmedShot,
  likesShown,
  photoPostable,
  shotFor,
  streamSoFar,
  streamViewers,
  suggestPost,
  type ShotFacts,
} from "./phoneshot";
import { POSE_LABELS, POSE_POST, SELFIE_POSES, type PhoneGrip, type SelfiePose } from "./selfie";
import type { WebGLRenderer, Scene } from "three";

/** The phone's apps. */
export type PhoneApp = "home" | "camera" | "roll" | "feed" | "dms" | "live";

/** What a scene shows, for her phone to film (see the API at the top). */
export interface FilmSource {
  label: string;
  explicit: boolean;
  chosen: boolean;
  camera?: Camera;
  canvas?: HTMLCanvasElement;
}

/** A photo or a clip in her camera roll. */
export interface RollItem {
  id: string;
  /** When she took it ("Day 3, 9 pm"). */
  when: string;
  kind: "photo" | "clip";
  image: string;
  /** A clip's frames (small JPEGs), played over and over in the roll. */
  frames: string[];
  facts: ShotFacts;
  /** The post its photo pose was for, if she struck one. */
  pose: Feed.PostKind | null;
  /** A scene she filmed (its label), and whether it's a sex scene. */
  filmed: string | null;
  explicit: boolean;
  /** Posted, as which post, and the likes it got. */
  posted: Feed.PostKind | null;
  likes: number;
}

/** What the phone needs from the game (game.ts makes one). */
export interface PhoneHost {
  readonly tavern: Tavern;
  readonly clock: WorldClock;
  readonly audio: Soundscape;
  readonly input: Input;
  /** Whether the phone can be out now (in a game: not on the title, the plans, the closet or the pause), and whether
   * its keys are its own (walking about, with no talk open). */
  allowed(): { shown: boolean; keys: boolean };
  /** Who holds it: the body, its name, how much she's moving (0 to 1), and whether she's out cold. */
  holder(): { body: Sibling; name: string; moving: number; out: boolean };
  /** The game's own camera, which the rear camera looks along. */
  view(): Camera;
  /** The room's shapes, for what's between the lens and her (camcollide.ts). */
  room(): Object3D | readonly Object3D[];
  /** The props in the world a post can show (the stew pot, a tankard, a candle, the mirror). */
  props(): PropSpot[];
  /** What she's wearing, as the shoot's outfits. */
  outfit(): Feed.ShootOutfit;
  /** A scene picture up now (battleview.ts), if any. */
  scenePicture(): FilmSource | null;
  notice(text: string): void;
}

/** Most photos kept in the roll; the oldest go first. */
export const ROLL_MAX = 24;
const ROLL_KEY = "tarven.phone.roll";
/** Width of a photo (and a clip's frame) in the roll, pixels; a phone's upright 9:16. */
const PHOTO_WIDTH = 162;
const FRAME_WIDTH = 108;
/** A clip: a frame this often (seconds), this many at most, and no longer than this. */
const FRAME_EVERY = 0.7;
const CLIP_FRAMES = 6;
export const RECORD_SECONDS = 12;
/** How often the screen's redrawn (its words; the camera's own picture is every frame), per second. */
const REDRAW_RATE = 6;
/** A notification stays up this long (seconds). */
const TOAST_SECONDS = 4.5;
/** The chat says something about this often while she's live (seconds, at random up to twice it). */
const CHAT_EVERY = 1.3;

const ANGLES: readonly Feed.ShootAngle[] = ["front", "shoulder", "above", "low"];
const ANGLE_LABELS: Readonly<Record<Feed.ShootAngle, string>> = { front: "Front", shoulder: "Over the shoulder", above: "From above", low: "From low" };
const OUTFIT_LABELS: Readonly<Record<Feed.ShootOutfit, string>> = { apron: "work clothes", dress: "a flirty outfit", lace: "lace", nothing: "nothing" };
const PROP_LABELS: Readonly<Record<Feed.ShootProp, string>> = { stew: "the stew", tankard: "a tankard", candle: "a candle", mirror: "the mirror" };
const TIER_LABELS = ["plain", "flirty", "bold", "bare"] as const;
const DM_LABELS: Readonly<Record<Feed.DmChoice, string>> = { charm: "Charm", tease: "Tease", ignore: "Ignore", block: "Block" };

/** Text for the page, safe from anything a message carries. */
function esc(text: string): string {
  return text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
}

/**
 * Her walk with the phone up: the keys as they are, but never a run (passed to Sibling.move in place of the Input;
 * move reads only the four ways and run).
 */
export function strolling(input: Input): Input {
  return {
    get left() {
      return input.left;
    },
    get right() {
      return input.right;
    },
    get up() {
      return input.up;
    },
    get down() {
      return input.down;
    },
    run: false,
  } as unknown as Input;
}

/** The roll as this browser kept it; anything that doesn't look like a photo is dropped. */
function readRoll(): RollItem[] {
  try {
    const raw = JSON.parse(localStorage.getItem(ROLL_KEY) ?? "[]") as unknown;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((r): r is RollItem => !!r && typeof r.id === "string" && typeof r.image === "string" && !!r.facts && typeof r.facts.framing === "number")
      .map((r) => ({ ...r, frames: Array.isArray(r.frames) ? r.frames.filter((f) => typeof f === "string") : [], likes: Number(r.likes) || 0 }))
      .slice(-ROLL_MAX);
  } catch {
    return [];
  }
}

/** A post going up: its likes coming in over the next while (likesShown), told as they come. */
interface Rolling {
  id: string;
  name: string;
  total: number;
  viral: boolean;
  atHours: number;
  atReal: number;
  shown: number;
  told: number;
}

/** The stream as the phone plays it: seconds in, her answers, the chat so far, and how it ended. */
interface Streaming {
  t: number;
  answers: { id: string; at: number; accept: boolean | null }[];
  chat: { who: string; text: string; tone?: "her" | "dare" | "tip" }[];
  nextChat: number;
  hype: number;
  tips: number;
  result: Feed.StreamResult | null;
  /** The request she was last told about, so it's told once. */
  told: string;
}

const CHATTERS = ["quarry_lad", "goatwatch", "mead_mage", "sir_likes_a_lot", "bakehouse_bea", "tollroad_tom", "zane_reposts", "turnip_tina", "orcish_ollie", "lantern_lurker", "gerald"];

export class Phone {
  /** Raised (in her hand, on screen). */
  up = false;
  app: PhoneApp = "home";
  grip: PhoneGrip = "selfie";
  angle: Feed.ShootAngle = "front";
  pose: SelfiePose | null = null;
  readonly cam: PhoneCam;
  /** The last photo or clip taken (capture, the shutter, stopRecording). */
  lastShot: RollItem | null = null;
  private roll: RollItem[] = readRoll();
  /** The roll wouldn't keep in this browser: the photos last the session. */
  private unsaved = false;
  private picked = 0;
  /** The caption chosen for the picked photo, by its index among the posts it could go up as. */
  private caption = 0;
  private dm: number | null = null;
  private dmLine = "";
  private notes: string[] = [];
  private readonly rolling: Rolling[] = [];
  private stream: Streaming | null = null;
  private recordingClip: { label: string; explicit: boolean; filmed: string | null; frames: string[]; t: number; next: number; facts: ShotFacts } | null = null;
  /** A shot waiting for the frame's render to read the picture back. */
  private pending: { facts: ShotFacts; pose: Feed.PostKind | null; filmed: string | null; explicit: boolean } | null = null;
  private wantFrame = false;
  private external: FilmSource | null = null;
  private live: { facts: ShotFacts; at: number } | null = null;

  private readonly root = document.createElement("div");
  private readonly status = document.createElement("div");
  private readonly screen = document.createElement("div");
  private readonly sceneCanvas = document.createElement("canvas");
  private readonly flash = document.createElement("div");
  private readonly body = document.createElement("div");
  private readonly hint = document.createElement("div");
  private readonly toasts = document.createElement("div");
  private actions: (() => void)[] = [];
  private redraw = 0;
  private dirty = true;
  private toastList: { el: HTMLElement; left: number }[] = [];
  /** The screen's last drawing, so it's only redrawn when it changes. */
  private shown = "";

  constructor(private readonly host: PhoneHost, scene: Scene, renderer: WebGLRenderer) {
    this.cam = new PhoneCam(scene, renderer);
    this.root.id = "phone";
    this.root.hidden = true;
    const frame = document.createElement("div");
    frame.className = "ph-frame";
    this.status.className = "ph-status";
    this.screen.className = "ph-screen";
    this.sceneCanvas.className = "ph-scene";
    this.flash.className = "ph-flash";
    this.body.className = "ph-app";
    this.hint.className = "ph-hint";
    this.screen.append(this.sceneCanvas, this.body, this.flash);
    frame.append(this.status, this.screen, this.hint);
    this.root.append(frame);
    this.toasts.id = "phone-toasts";
    document.body.append(this.root, this.toasts);
    // A tap on the phone's buttons (and on a photo in the roll).
    this.root.addEventListener("click", (event) => {
      const button = (event.target as HTMLElement).closest<HTMLElement>("[data-act]");
      if (!button || button.hasAttribute("disabled")) return;
      event.stopPropagation();
      const pick = button.dataset.pick;
      if (pick !== undefined) {
        this.picked = Number(pick);
        this.caption = 0;
        this.touch();
        return;
      }
      this.actions[Number(button.dataset.act)]?.();
    });
    // Nothing on the phone gives the game the pointer or turns the camera.
    for (const type of ["pointerdown", "mousedown", "contextmenu"]) this.root.addEventListener(type, (event) => event.stopPropagation());
  }

  // ---------- The API for the live scenes (see the top) ----------

  /** What a scene's showing now, for the phone to film; null when it's over. */
  filmFrom(source: FilmSource | null): void {
    this.external = source;
    if (!source && this.recordingClip?.filmed) this.stopRecording();
  }

  /** Whether she can film now (her own choice: phoneshot.ts filmAllowed). */
  get canFilm(): boolean {
    const scene = this.source();
    const tavern = this.host.tavern;
    return filmAllowed({ inScene: scene !== null, chosen: scene?.chosen ?? true, out: this.host.holder().out, tooDrunk: scene !== null && tavern.tooDrunkToChoose });
  }

  get recording(): boolean {
    return this.recordingClip !== null;
  }

  /** Starts a clip of what the phone sees (a scene's picture, if one's up): false if she can't film now. */
  startRecording(source: FilmSource | null = null): boolean {
    if (source) this.external = source;
    if (!this.canFilm || this.recordingClip) return false;
    this.raise("camera");
    const scene = this.source();
    const facts = scene ? this.sceneFacts(scene) : this.cam.shotFacts(this.host.props(), this.host.outfit());
    this.recordingClip = { label: scene?.label ?? "the room", explicit: scene?.explicit ?? false, filmed: scene?.label ?? null, frames: [], t: 0, next: 0, facts };
    this.toast(scene ? `Recording: ${scene.label}` : "Recording");
    this.touch();
    return true;
  }

  /** Ends the clip into the roll, and returns it (null if there wasn't one, or nothing was caught). */
  stopRecording(): RollItem | null {
    const clip = this.recordingClip;
    this.recordingClip = null;
    this.touch();
    if (!clip || clip.frames.length === 0) return null;
    const item = this.keep({
      kind: "clip",
      image: clip.frames[0],
      frames: clip.frames,
      facts: clip.facts,
      pose: null,
      filmed: clip.filmed,
      explicit: clip.explicit,
    });
    this.toast(`Clip saved (${Math.round(clip.t)}s). It's in your roll.`);
    return item;
  }

  /** A still of what the phone sees now, into the roll at the end of the frame (lastShot). False if she can't. */
  capture(): boolean {
    if (this.pending || !this.canFilm) return false;
    const scene = this.source();
    if (!this.up || this.app !== "camera") this.raise("camera");
    this.pending = scene
      ? { facts: this.sceneFacts(scene), pose: null, filmed: scene.label, explicit: scene.explicit }
      : {
          facts: this.cam.shotFacts(this.host.props(), this.host.outfit()),
          pose: this.grip === "selfie" && this.pose ? POSE_POST[this.pose] : null,
          filmed: null,
          explicit: false,
        };
    this.host.audio.playShutter();
    this.flash.classList.remove("on");
    void this.flash.offsetWidth;
    this.flash.classList.add("on");
    return true;
  }

  // ---------- Raising and putting away ----------

  raise(app: PhoneApp = this.app): void {
    if (!this.up) this.host.audio.play("cloth", 0.5);
    this.up = true;
    this.open(app);
  }

  /** Out of sight while the game's paused (it stays up, and comes back with the game). */
  hide(): void {
    this.root.hidden = true;
  }

  lower(): void {
    if (this.recordingClip) this.stopRecording();
    this.pending = null;
    this.wantFrame = false;
    this.up = false;
    this.root.hidden = true;
    document.body.classList.remove("phone-up");
  }

  private open(app: PhoneApp): void {
    this.app = app;
    this.dm = null;
    this.dmLine = "";
    if (app !== "camera" && this.recordingClip) this.stopRecording();
    // Away from the camera, the mouse is for tapping the phone: the game lets it go.
    if (app !== "camera" && document.pointerLockElement) document.exitPointerLock?.();
    this.touch();
  }

  private back(): void {
    if (this.app === "dms" && this.dm !== null) {
      this.dm = null;
      this.touch();
    } else if (this.app !== "home") this.open("home");
    else this.lower();
  }

  private touch(): void {
    this.dirty = true;
  }

  /** The scene the phone's showing (one the live-scene work gave it, or the fight/after-hours picture), or null. */
  private source(): FilmSource | null {
    return this.external ?? this.host.scenePicture();
  }

  /** A scene's shot, as a post: framed by the scene's own camera (phoneshot.ts filmedShot). */
  private sceneFacts(scene: FilmSource): ShotFacts {
    const outfit = scene.explicit ? "nothing" : this.host.outfit();
    return { framing: 0.9, propFraming: 0, props: [], angle: scene.explicit ? "low" : "front", outfit };
  }

  // ---------- Every frame ----------

  /**
   * Before the room moves (Game.update): Tab, Esc and (when they're the phone's) the numbers and E; her arm and the
   * phone camera; the stream's clock, the likes coming in, and the notifications.
   */
  update(dt: number): void {
    const { input } = this.host;
    const allowed = this.host.allowed();
    if (!allowed.shown && this.up) this.lower();
    if (allowed.shown && input.pressed("Tab")) {
      input.consume("Tab");
      if (this.up) this.lower();
      else this.raise(this.app === "home" ? "home" : this.app);
    }
    if (this.up && allowed.keys) {
      if (input.pressed("Escape")) {
        input.consume("Escape");
        this.back();
      }
      for (let i = 0; i < 9; i++) {
        if (!input.pressed(`Digit${i + 1}`)) continue;
        input.consume(`Digit${i + 1}`);
        this.actions[i]?.();
        this.host.audio.play("click", 0.6);
      }
      if (input.pressed("KeyE")) {
        if (this.app === "camera") this.shutter();
        input.consume("KeyE");
      }
    }
    const who = this.host.holder();
    if (who.out && this.up) this.lower();
    this.cam.update(dt, who.body, who.name, { up: this.up, shooting: this.up && this.app === "camera", grip: this.grip, angle: this.angle, pose: this.pose }, who.moving);
    this.updateStream(dt);
    this.updateLikes();
    this.updateClip(dt);
    this.updateToasts(dt);
    // The live meter: what a shot would be worth now, a few times a second.
    if (this.up && this.app === "camera" && (!this.live || performance.now() - this.live.at > 250)) {
      const scene = this.source();
      this.live = { facts: scene ? this.sceneFacts(scene) : this.cam.shotFacts(this.host.props(), this.host.outfit()), at: performance.now() };
    }
    this.redraw -= dt;
    if (this.up && (this.dirty || this.redraw <= 0)) {
      this.redraw = 1 / REDRAW_RATE;
      this.dirty = false;
      this.draw();
    }
    this.root.hidden = !this.up;
    document.body.classList.toggle("phone-up", this.up);
  }

  /** After her pose (Game.update's end): the phone into her hand and its camera placed. */
  place(dt: number): void {
    this.cam.place(this.host.view(), this.host.room(), dt);
  }

  /** After the frame's own picture (main.ts): the camera's view into the phone's screen, and any shot read back. */
  render(): void {
    if (!this.up || this.app !== "camera" || this.root.hidden) return;
    const scene = this.source();
    const grab = this.pending ? PHOTO_WIDTH : this.wantFrame ? FRAME_WIDTH : null;
    let image: string | null = null;
    if (scene?.canvas) {
      this.drawScene(scene.canvas);
      if (grab) image = grabCanvas(scene.canvas, grab);
    } else {
      this.sceneCanvas.hidden = true;
      image = this.cam.render(this.screen.getBoundingClientRect(), scene?.camera ?? null, grab);
    }
    if (this.wantFrame && image && this.recordingClip) {
      this.recordingClip.frames.push(image);
      this.wantFrame = false;
    }
    const shot = this.pending;
    if (shot && grab === PHOTO_WIDTH) {
      this.pending = null;
      if (image) {
        this.keep({ kind: "photo", image, frames: [], facts: shot.facts, pose: shot.pose, filmed: shot.filmed, explicit: shot.explicit });
        this.toast(this.shotLine(shot.facts, shot.pose, shot.filmed !== null, shot.explicit));
      } else this.toast("The picture didn't take.");
    }
  }

  /** A scene's picture into the phone's screen, filling it (cropped to its upright frame). */
  private drawScene(source: HTMLCanvasElement): void {
    const canvas = this.sceneCanvas;
    canvas.hidden = false;
    const box = this.screen.getBoundingClientRect();
    const w = Math.max(1, Math.round(box.width));
    const h = Math.max(1, Math.round(box.height));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const context = canvas.getContext("2d");
    if (!context) return;
    const scale = Math.max(w / source.width, h / source.height);
    const sw = w / scale;
    const sh = h / scale;
    context.drawImage(source, (source.width - sw) / 2, (source.height - sh) / 2, sw, sh, 0, 0, w, h);
  }

  // ---------- The camera ----------

  private shutter(): void {
    const who = this.host.holder();
    if (who.out) return;
    if (this.source() && !this.canFilm) {
      this.toast(this.host.tavern.tooDrunkToChoose ? "You can barely hold the phone, let alone choose this." : "Not this. This isn't yours to film.");
      return;
    }
    if (!this.capture()) return;
    this.host.input.consume("KeyE");
  }

  /** What the roll says of a shot just taken: how it's framed, what's in it, and what it would post as. */
  private shotLine(facts: ShotFacts, pose: Feed.PostKind | null, filmed: boolean, explicit: boolean): string {
    const { tavern } = this.host;
    if (filmed) {
      const { kind, shot } = filmedShot(explicit, facts.outfit);
      return photoPostable(kind, shot.tier, tavern.arcStage, tavern.watchedStage)
        ? "Got it. That one would break the feed."
        : "Got it. Nobody's seeing that one yet: it stays in your roll.";
    }
    const best = suggestPost(facts, pose, tavern.arcStage, tavern.watchedStage);
    if (!best) return `Framing ${Math.round(facts.framing * 100)}%. Too bold to post yet: it stays in your roll.`;
    return `${Feed.POSTS[best.kind].name}: a ${best.shot.grade} shot.`;
  }

  // ---------- The roll ----------

  /** Keeps a photo or clip in the roll (and in this browser, if it'll have it). */
  private keep(item: Omit<RollItem, "id" | "when" | "posted" | "likes">): RollItem {
    const { tavern, clock } = this.host;
    const full: RollItem = { ...item, id: `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`, when: `Day ${tavern.nightIndex + 1}, ${formatHour(clock.hour)}`, posted: null, likes: 0 };
    this.roll.push(full);
    while (this.roll.length > ROLL_MAX) this.roll.shift();
    this.picked = this.roll.length - 1;
    this.caption = 0;
    this.lastShot = full;
    this.saveRoll();
    this.touch();
    return full;
  }

  private saveRoll(): void {
    try {
      localStorage.setItem(ROLL_KEY, JSON.stringify(this.roll));
      this.unsaved = false;
    } catch {
      this.unsaved = true;
    }
  }

  /** The posts a roll item could go up as now, each with the shot it'd be, best first (the default caption). */
  private captions(item: RollItem): { kind: Feed.PostKind; shot: Feed.ShootResult }[] {
    const { tavern } = this.host;
    const arc = tavern.arcStage;
    const watched = tavern.watchedStage;
    if (item.filmed) {
      const f = filmedShot(item.explicit, item.facts.outfit);
      return photoPostable(f.kind, f.shot.tier, arc, watched) ? [f] : [];
    }
    const open = Feed.allowedPosts(arc, watched)
      .map((kind) => ({ kind, shot: shotFor(kind, item.facts) }))
      .filter((p) => photoPostable(p.kind, p.shot.tier, arc, watched));
    const first = suggestPost(item.facts, item.pose, arc, watched);
    return first ? [first, ...open.filter((p) => p.kind !== first.kind)] : open;
  }

  /** Why she can't post today, or null if she can. */
  private postBlock(): string | null {
    const { tavern } = this.host;
    if (tavern.canFeedPost) return null;
    if (tavern.postedToday) return "You've posted today. One a day.";
    if (tavern.phase !== "day") return "Posts go up by day (the relay stone takes one a day).";
    return `The relay wants ${FEED_COST} gold a post.`;
  }

  private post(item: RollItem, choice: { kind: Feed.PostKind; shot: Feed.ShootResult }): void {
    const block = this.postBlock();
    if (block) {
      this.toast(block);
      return;
    }
    const out = this.host.tavern.feedPostPhoto(choice.kind, choice.shot, item.filmed);
    if (!out) {
      this.toast("Not something you'd put out there. Not yet.");
      return;
    }
    item.posted = choice.kind;
    item.likes = out.post.likes;
    this.saveRoll();
    this.rolling.push({
      id: item.id,
      name: Feed.POSTS[choice.kind].name,
      total: out.post.likes,
      viral: out.post.viral,
      atHours: this.host.clock.time,
      atReal: performance.now(),
      shown: 0,
      told: 0,
    });
    this.host.audio.play("page");
    this.toast(`Posted: ${Feed.POSTS[choice.kind].name}. "${Feed.POSTS[choice.kind].caption}"`);
    this.touch();
  }

  private remove(index: number): void {
    this.roll.splice(index, 1);
    this.picked = Math.max(0, Math.min(this.picked, this.roll.length - 1));
    this.saveRoll();
    this.touch();
  }

  /** The likes on her posts coming in, told on the phone as they do. */
  private updateLikes(): void {
    const now = performance.now();
    for (const r of [...this.rolling]) {
      r.shown = likesShown(r.total, this.host.clock.time - r.atHours, (now - r.atReal) / 1000);
      const quarter = Math.floor((4 * r.shown) / Math.max(1, r.total));
      if (quarter > r.told && r.shown > 0) {
        const fan = CHATTERS[Math.floor(Math.random() * CHATTERS.length)];
        this.toast(`♥ ${r.shown} likes on "${r.name}" · @${fan} liked it${r.viral && quarter === 2 ? " · it's going viral!" : ""}`);
        r.told = quarter;
        this.touch();
      }
      if (r.shown >= r.total) this.rolling.splice(this.rolling.indexOf(r), 1);
    }
  }

  /** A clip's frames, while it records; it stops by itself at RECORD_SECONDS. */
  private updateClip(dt: number): void {
    const clip = this.recordingClip;
    if (!clip) return;
    if (!this.up || this.app !== "camera" || (clip.filmed && !this.source())) {
      this.stopRecording();
      return;
    }
    clip.t += dt;
    clip.next -= dt;
    if (clip.next <= 0 && clip.frames.length < CLIP_FRAMES) {
      clip.next = FRAME_EVERY;
      this.wantFrame = true;
    }
    if (clip.t >= RECORD_SECONDS) this.stopRecording();
  }

  // ---------- The live stream ----------

  private goLive(): void {
    const { tavern } = this.host;
    if (!tavern.feedGoLive()) {
      this.toast(tavern.feedStreamedToday ? "You've been live today." : "Not now: by day, or while the bar's open.");
      return;
    }
    this.stream = { t: 0, answers: [], chat: [{ who: "crystal", text: "You're live." }], nextChat: 0.6, hype: Feed.STREAM_START_HYPE, tips: 0, result: null, told: "" };
    this.host.audio.play("cheers", 0.5);
    this.touch();
  }

  /** The stream's clock: the chat, the requests coming in and running out, the hype, and the end. */
  private updateStream(dt: number): void {
    const s = this.stream;
    const { tavern } = this.host;
    if (!s || s.result) return;
    const live = tavern.feedStream;
    if (!live) {
      // Ended somewhere else (the Settings menu): nothing more to play.
      this.stream = null;
      return;
    }
    s.t += dt;
    const max = tavern.feedMaxTier;
    const req = tavern.feedStreamRequest;
    // A request that's come in and run out unanswered is missed.
    if (req && s.t > req.at + req.ttl) this.answer(null);
    const now = tavern.feedStreamRequest;
    if (now && s.t >= now.at && s.told !== now.id) {
      s.told = now.id;
      s.chat.push({ who: CHATTERS[Math.floor(Math.random() * CHATTERS.length)], text: `${now.text} (+${now.tip * (1 + now.tier)} tips)`, tone: "dare" });
      if (!(this.up && this.app === "live")) this.toast(`Live chat: "${now.text}" (open Live to answer)`);
      this.touch();
    }
    const so = streamSoFar(live.requests, s.answers, s.t, max);
    s.hype = so.hype;
    s.tips = so.tips;
    s.nextChat -= dt;
    if (s.nextChat <= 0) {
      s.nextChat = CHAT_EVERY * (0.5 + Math.random() * 1.5);
      const lines = s.hype < 15 ? Feed.STREAM_CHAT.quiet : Feed.STREAM_CHAT.idle;
      const line = lines[Math.floor(Math.random() * lines.length)].replace("{name}", tavern.name || "the Tarven");
      s.chat.push({ who: CHATTERS[Math.floor(Math.random() * CHATTERS.length)], text: line });
      if (s.chat.length > 40) s.chat.splice(0, s.chat.length - 40);
      this.touch();
    }
    // The chat drifted off: the stream's over (the rest of the requests go unanswered).
    if (so.endedEarly) while (tavern.feedStreamRequest) this.answer(null);
  }

  /** Her answer to the request up now: take it, turn it down, or (null) let it run out. */
  private answer(accept: boolean | null): void {
    const s = this.stream;
    const { tavern } = this.host;
    const req = tavern.feedStreamRequest;
    if (!s || !req) return;
    if (accept !== null && s.t < req.at) return;
    const at = Math.min(Math.max(s.t, req.at), req.at + req.ttl);
    s.answers.push({ id: req.id, at, accept });
    const chatter = CHATTERS[Math.floor(Math.random() * CHATTERS.length)];
    const pick = (lines: readonly string[]) => lines[Math.floor(Math.random() * lines.length)];
    if (accept === true && req.tier <= tavern.feedMaxTier) {
      s.chat.push({ who: "you", text: "Go on then.", tone: "her" });
      s.chat.push({ who: chatter, text: pick(Feed.STREAM_CHAT.took[req.tier]) });
      s.chat.push({ who: chatter, text: `${pick(Feed.STREAM_CHAT.tip)} +${req.tip * (1 + req.tier)}`, tone: "tip" });
      this.host.audio.play("tip", 0.5);
    } else if (accept !== null) {
      s.chat.push({ who: "you", text: "Not a chance.", tone: "her" });
      s.chat.push({ who: chatter, text: pick(Feed.STREAM_CHAT.refused) });
    } else s.chat.push({ who: chatter, text: "...she missed it" });
    const result = tavern.feedStreamAnswer(accept, at);
    if (result) {
      s.result = result;
      this.toast(result.endedEarly ? "The chat drifted off. Stream over." : `Signed off: +${result.tips} gold in tips, +${result.newFollowers} followers.`);
    }
    this.touch();
  }

  // ---------- Notifications ----------

  /** A notification: on the phone's corner, up or not, for a few seconds. */
  toast(text: string): void {
    const el = document.createElement("div");
    el.className = "ph-toast";
    el.textContent = text;
    this.toasts.prepend(el);
    this.toastList.push({ el, left: TOAST_SECONDS });
    this.notes.unshift(text);
    if (this.notes.length > 6) this.notes.length = 6;
    while (this.toastList.length > 4) this.toastList.shift()?.el.remove();
    this.touch();
  }

  private updateToasts(dt: number): void {
    for (const t of [...this.toastList]) {
      t.left -= dt;
      t.el.classList.toggle("fading", t.left < 0.6);
      if (t.left <= 0) {
        t.el.remove();
        this.toastList.splice(this.toastList.indexOf(t), 1);
      }
    }
  }

  // ---------- Drawing the screen ----------

  /** Redraws the phone's screen: the status bar, the app, and the keys line. */
  private draw(): void {
    const { tavern, clock } = this.host;
    const camera = this.app === "camera";
    this.root.classList.toggle("big", camera);
    this.screen.classList.toggle("viewfinder", camera && !this.source()?.canvas);
    if (!camera) this.sceneCanvas.hidden = true;
    const rec = this.recordingClip ? `<span class="ph-rec">● REC ${Math.floor(this.recordingClip.t)}s</span>` : "";
    const live = this.stream && !this.stream.result ? `<span class="ph-live">● LIVE</span>` : "";
    this.status.innerHTML = `<span>${esc(formatHour(clock.hour))}</span>${rec}${live}<span class="ph-signal">relay ▮▮▮ · ${tavern.feed.followers} ♟</span>`;
    this.actions = [];
    const html = (() => {
      switch (this.app) {
        case "camera":
          return this.drawCamera();
        case "roll":
          return this.drawRoll();
        case "feed":
          return this.drawFeed();
        case "dms":
          return this.drawDms();
        case "live":
          return this.drawLive();
        default:
          return this.drawHome();
      }
    })();
    // Only when it's changed, so a button isn't swapped out from under a click.
    if (html !== this.shown) {
      this.shown = html;
      this.body.innerHTML = html;
    }
    this.hint.textContent = this.host.allowed().keys ? "Tab away · Esc back · 1-9 pick" : "Tab away · tap the phone (talking: keys are the talk's)";
  }

  /** A button for the screen: numbered in order (its number key), or with `key` shown instead. */
  private button(label: string, act: (() => void) | null, opts: { key?: string; cls?: string; title?: string } = {}): string {
    const disabled = act === null;
    const index = this.actions.length;
    this.actions.push(act ?? (() => {}));
    const key = opts.key ?? String(index + 1);
    return `<button class="ph-btn ${opts.cls ?? ""}" data-act="${index}"${disabled ? " disabled" : ""}${opts.title ? ` title="${esc(opts.title)}"` : ""}><b>${esc(key)}</b> ${esc(label)}</button>`;
  }

  private handle(): string {
    const name = (this.host.tavern.name || "the tarven").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    return `@${name || "the_tarven"}`;
  }

  private stageName(): string {
    const stage = this.host.tavern.watchedStage;
    return Feed.WATCHED_PASSIVES.find((p) => p.stage === stage)?.name ?? stage;
  }

  private drawHome(): string {
    const { tavern } = this.host;
    const f = tavern.feed;
    const dms = tavern.feedDms().length;
    const liveLabel = this.stream && !this.stream.result ? "Live ●" : "Live";
    const apps = [
      this.button("Camera", () => this.open("camera"), { cls: "ph-appicon cam" }),
      this.button(`Roll (${this.roll.length})`, () => this.open("roll"), { cls: "ph-appicon roll" }),
      this.button("Feed", () => this.open("feed"), { cls: "ph-appicon feed" }),
      this.button(`DMs${dms ? ` (${dms})` : ""}`, () => this.open("dms"), { cls: "ph-appicon dms" }),
      this.button(liveLabel, () => this.open("live"), { cls: "ph-appicon live" }),
    ].join("");
    const notes = this.notes.slice(0, 4).map((n) => `<li>${esc(n)}</li>`).join("");
    return `<div class="ph-head"><b>${esc(this.handle())}</b><span>${f.followers} followers · ${f.totalLikes} ♥</span></div>
      <div class="ph-apps">${apps}</div>
      ${notes ? `<ul class="ph-notes">${notes}</ul>` : `<p class="ph-muted">Nothing new. Pell's reading anyway.</p>`}`;
  }

  private drawCamera(): string {
    const scene = this.source();
    const facts = this.live?.facts;
    const { tavern } = this.host;
    const chips = scene
      ? `<span class="ph-chip">${esc(scene.label)}</span>${scene.explicit ? `<span class="ph-chip hot">18+</span>` : ""}`
      : `<span class="ph-chip">${this.grip === "selfie" ? "Selfie" : "Rear"}</span>${this.grip === "selfie" ? `<span class="ph-chip">${ANGLE_LABELS[this.angle]}</span><span class="ph-chip">${esc(this.pose ? POSE_LABELS[this.pose] : "No pose")}</span>` : ""}`;
    let meter = "";
    if (facts) {
      if (scene) {
        const f = filmedShot(scene.explicit, facts.outfit);
        const ok = photoPostable(f.kind, f.shot.tier, tavern.arcStage, tavern.watchedStage);
        meter = this.canFilm
          ? `${esc(Feed.POSTS[f.kind].name)} · ${TIER_LABELS[f.shot.tier]}${ok ? "" : " · too bold to post yet"}`
          : "Not hers to film.";
      } else {
        const best = suggestPost(facts, this.grip === "selfie" && this.pose ? POSE_POST[this.pose] : null, tavern.arcStage, tavern.watchedStage);
        const props = facts.props.length ? facts.props.map((p) => PROP_LABELS[p]).join(", ") : "no prop";
        const as = best ? `as ${esc(Feed.POSTS[best.kind].name)}: ${best.shot.grade} (${TIER_LABELS[best.shot.tier]})` : "too bold to post yet";
        meter = `Framing ${Math.round(facts.framing * 100)}% · ${esc(props)} · ${ANGLE_LABELS[facts.angle].toLowerCase()} · ${OUTFIT_LABELS[facts.outfit]}<br>${as}`;
      }
    }
    const recording = this.recordingClip !== null;
    const buttons = [
      this.button("Shutter", () => this.shutter(), { key: "E", cls: "shutter" }),
      ...(scene
        ? []
        : [
            this.button(this.grip === "selfie" ? "Rear camera" : "Selfie", () => {
              this.grip = this.grip === "selfie" ? "rear" : "selfie";
              this.touch();
            }),
            this.button(`Angle: ${ANGLE_LABELS[this.angle]}`, this.grip === "selfie" ? () => this.cycleAngle() : null),
            this.button(`Pose: ${this.pose ? POSE_LABELS[this.pose] : "none"}`, this.grip === "selfie" ? () => this.cyclePose() : null),
          ]),
      this.button(recording ? "Stop" : "Record", recording ? () => this.stopRecording() : this.canFilm ? () => this.startRecording() : null),
      this.button(`Roll (${this.roll.length})`, () => this.open("roll")),
    ].join("");
    return `<div class="ph-chips">${chips}</div><div class="ph-spacer"></div><div class="ph-meter">${meter}</div><div class="ph-row">${buttons}</div>`;
  }

  private cycleAngle(): void {
    this.angle = ANGLES[(ANGLES.indexOf(this.angle) + 1) % ANGLES.length];
    this.touch();
  }

  private cyclePose(): void {
    const all: (SelfiePose | null)[] = [null, ...SELFIE_POSES];
    this.pose = all[(all.indexOf(this.pose) + 1) % all.length];
    this.touch();
  }

  private drawRoll(): string {
    if (this.roll.length === 0) return `<div class="ph-head"><b>Camera roll</b></div><p class="ph-muted">No photos yet. Camera's on the home screen.</p>${this.button("Camera", () => this.open("camera"))}`;
    this.picked = Math.max(0, Math.min(this.picked, this.roll.length - 1));
    const item = this.roll[this.picked];
    const thumbs = this.roll
      .map((r, i) => `<img class="ph-thumb${i === this.picked ? " on" : ""}${r.posted ? " posted" : ""}" src="${r.image}" data-act="pick" data-pick="${i}" alt="">`)
      .reverse()
      .join("");
    const frames = item.kind === "clip" && item.frames.length > 1 ? item.frames : [item.image];
    const shown = frames[Math.floor(performance.now() / 450) % frames.length];
    const options = this.captions(item);
    const choice = options.length ? options[this.caption % options.length] : null;
    const block = this.postBlock();
    const facts = item.facts;
    const about = item.filmed
      ? `${item.kind === "clip" ? "Clip" : "Still"} of ${esc(item.filmed)}${item.explicit ? " (18+)" : ""}`
      : `Framing ${Math.round(facts.framing * 100)}% · ${esc(facts.props.length ? facts.props.map((p) => PROP_LABELS[p]).join(", ") : "no prop")} · ${ANGLE_LABELS[facts.angle].toLowerCase()} · ${OUTFIT_LABELS[facts.outfit]}`;
    const status = item.posted
      ? `Posted as ${esc(Feed.POSTS[item.posted].name)} · ${this.rolling.find((r) => r.id === item.id)?.shown ?? item.likes} ♥`
      : choice
        ? `Post as <b>${esc(Feed.POSTS[choice.kind].name)}</b>: ${choice.shot.grade} shot, ${TIER_LABELS[choice.shot.tier]}`
        : "Too bold to post yet: it stays in your roll.";
    const buttons = [
      this.button("◀", this.picked > 0 ? () => this.step(-1) : null),
      this.button("▶", this.picked < this.roll.length - 1 ? () => this.step(1) : null),
      this.button("Caption", !item.posted && options.length > 1 ? () => this.nextCaption() : null),
      this.button(block && !item.posted && choice ? "Post (not now)" : "Post", !item.posted && choice ? () => this.post(item, choice) : null, { title: block ?? "" }),
      this.button("Delete", () => this.remove(this.picked)),
    ].join("");
    return `<div class="ph-head"><b>Camera roll</b><span>${item.when}</span></div>
      <div class="ph-photo"><img src="${shown}" alt="">${item.kind === "clip" ? `<span class="ph-chip">clip ▶</span>` : ""}</div>
      <p class="ph-small">${about}</p><p class="ph-small">${status}</p>
      ${!item.posted && block ? `<p class="ph-small ph-muted">${esc(block)}</p>` : ""}
      <div class="ph-row">${buttons}</div>
      <div class="ph-thumbs">${thumbs}</div>
      ${this.unsaved ? `<p class="ph-small ph-muted">(This browser won't keep the roll: the photos last this session.)</p>` : ""}`;
  }

  private step(by: number): void {
    this.picked = Math.max(0, Math.min(this.roll.length - 1, this.picked + by));
    this.caption = 0;
    this.touch();
  }

  private nextCaption(): void {
    this.caption++;
    this.touch();
  }

  private drawFeed(): string {
    const { tavern } = this.host;
    const f = tavern.feed;
    const block = this.postBlock();
    const deals = tavern.feedDeals.map((d) => `<li>${esc(Feed.SPONSORS[d.id].name)}: ${d.postsThisWeek}/${Feed.SPONSORS[d.id].perWeek} posts this week</li>`).join("");
    const offers = tavern.feedSponsorOffers().map((id) => this.button(`Sign ${Feed.SPONSORS[id].name}`, () => {
      tavern.signSponsor(id);
      this.toast(`Signed with ${Feed.SPONSORS[id].name}.`);
    })).join("");
    const posted = this.roll.filter((r) => r.posted).reverse().slice(0, 6);
    const grid = posted
      .map((r) => `<figure class="ph-post"><img src="${r.image}" alt=""><figcaption>${this.rolling.find((x) => x.id === r.id)?.shown ?? r.likes} ♥</figcaption></figure>`)
      .join("");
    return `<div class="ph-head"><b>${esc(this.handle())}</b><span>${esc(this.stageName())}</span></div>
      <p class="ph-small"><b>${f.followers}</b> followers · <b>${f.totalLikes}</b> likes · ${f.boldPosts} bold · ${f.virals} viral · ${f.streams} streams</p>
      <p class="ph-small">${block ? esc(block) : "You can post today: pick a photo in your roll."}</p>
      ${deals ? `<ul class="ph-notes">${deals}</ul>` : ""}
      ${offers ? `<div class="ph-row">${offers}</div>` : ""}
      ${grid ? `<div class="ph-posts">${grid}</div>` : `<p class="ph-muted">No posts from this phone yet.</p>`}
      <div class="ph-row">${this.button("Roll", () => this.open("roll"))}</div>`;
  }

  private drawDms(): string {
    const { tavern } = this.host;
    const dms = tavern.feedDms();
    if (this.dm !== null && dms[this.dm]) {
      const dm = dms[this.dm];
      const index = this.dm;
      const buttons = Feed.DM_CHOICES.map((choice) =>
        this.button(DM_LABELS[choice], () => {
          const out = tavern.feedReply(index, choice);
          this.dm = null;
          this.dmLine = out?.line ?? "";
          this.touch();
        }),
      ).join("");
      return `<div class="ph-head"><b>${esc(dm.from)}</b><span>${dm.kind}</span></div><p class="ph-bubble">${esc(dm.text)}</p><div class="ph-row">${buttons}</div>`;
    }
    const list = dms.map((dm, i) => this.button(`${dm.from}: ${dm.text.length > 38 ? `${dm.text.slice(0, 36)}…` : dm.text}`, () => {
      this.dm = i;
      this.dmLine = "";
      this.touch();
    }, { cls: "ph-wide" })).join("");
    return `<div class="ph-head"><b>Messages</b><span>${dms.length} today</span></div>
      ${this.dmLine ? `<p class="ph-small">${esc(this.dmLine)}</p>` : ""}
      ${list || `<p class="ph-muted">No messages. The town's busy reading somebody else.</p>`}`;
  }

  private drawLive(): string {
    const { tavern } = this.host;
    const s = this.stream;
    if (!s || s.result) {
      const summary = s?.result
        ? `<p class="ph-small">${s.result.endedEarly ? `The chat drifted off after ${s.result.lasted}s.` : `Signed off. Peak hype ${s.result.peak}.`} +${s.result.tips} gold in tips, +${s.result.newFollowers} followers.</p>`
        : "";
      const can = tavern.canStream;
      const why = tavern.feedStreamedToday ? "You've been live today." : "By day, or while the bar's open.";
      return `<div class="ph-head"><b>Live</b><span>the scrying crystal</span></div>${summary}
        <p class="ph-small">Five dares from the chat, one at a time, each with a tip. Take one or turn it down: turning it down always works. A dare bolder than you're ready for can't be taken. Everyone in the chat is an adult (18+).</p>
        <div class="ph-row">${this.button("Go live", can ? () => this.goLive() : null, { title: can ? "" : why })}</div>
        ${can ? "" : `<p class="ph-muted">${why}</p>`}`;
    }
    const req = tavern.feedStreamRequest;
    const arrived = req && s.t >= req.at ? req : null;
    const viewers = streamViewers(tavern.feed.followers, s.hype);
    const chat = s.chat
      .slice(-9)
      .map((c) => `<li class="${c.tone ?? ""}"><b>${esc(c.who)}</b> ${esc(c.text)}</li>`)
      .join("");
    let card = `<p class="ph-muted">Chat's warming up…</p>`;
    if (arrived) {
      const left = Math.max(0, arrived.at + arrived.ttl - s.t);
      const tooBold = arrived.tier > tavern.feedMaxTier;
      const tooDrunk = tavern.tooDrunkToChoose && arrived.tier > 0;
      const takeWhy = tooBold ? "Not ready for that" : tooDrunk ? "Too drunk to choose that" : "";
      card = `<div class="ph-dare"><p>${esc(arrived.text)}</p><p class="ph-small">${TIER_LABELS[arrived.tier]} · tip ${arrived.tip * (1 + arrived.tier)} · ${left.toFixed(1)}s</p>
        <div class="ph-timer"><i style="width:${Math.round((left / arrived.ttl) * 100)}%"></i></div>
        <div class="ph-row">${this.button(takeWhy || "Take it", takeWhy ? null : () => this.answer(true))}${this.button("Turn it down", () => this.answer(false))}</div></div>`;
    }
    return `<div class="ph-head"><b class="ph-live">● LIVE</b><span>${viewers} watching · ${s.tips} tips</span></div>
      <div class="ph-hype"><i style="width:${Math.round(Math.max(0, Math.min(100, s.hype)))}%"></i></div>
      <ul class="ph-chat">${chat}</ul>${card}`;
  }
}

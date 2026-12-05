/**
 * What a shot on her phone is worth (FEED_STAR.md §6a, §8): the rules behind the phone's camera (phone.ts,
 * phonecam.ts), kept apart from the drawing so they can be tested. The old shoot asked her to pick an outfit, a prop
 * and an angle, then tap on the moment; the phone reads them off the shot itself:
 *
 * - the **outfit** is what she's actually wearing, or not wearing (`shootOutfitOf`);
 * - the **prop** is whatever suits a post that's in frame near her: the stew pot, a tankard, a candle, the mirror
 *   (`propsInFrame`);
 * - the **angle** is where she holds the phone for a selfie, or how steeply she aims it (`rearAngle`);
 * - the **tap** becomes how well she framed it (`framingScore`): her face in the frame, near the middle, not cut off,
 *   big enough to see, and nothing in the way.
 *
 * Then `Feed.framedShoot` scores it just as `photoShoot` scored a tapped one, and a post goes up through the same
 * gates as ever (`photoPostable`: her arc and Watched stage, and never a shot bolder than she's ready to post).
 */
import * as Feed from "./feedstar";
import type { ArcStage } from "./lewd";
import type { Dress, OutfitStyle } from "./towntalk";

/** A point as the phone's camera sees it: x and y from -1 to 1 across the frame (up is +y), and whether it's in front. */
export interface FramePoint {
  x: number;
  y: number;
  front: boolean;
}

/** In the frame, with `margin` (a share of the half-frame) kept clear of each edge. */
export function inFrame(p: FramePoint, margin = 0): boolean {
  const edge = 1 - margin;
  return p.front && Math.abs(p.x) <= edge && Math.abs(p.y) <= edge;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Her face this far up the frame or more (of the half-frame) and the top of her head is cut off. */
export const HEADROOM_CUT = 0.82;
/** Her eyes to her chest this tall in the frame (of its full height, 2) or more is a good size; less is too far away. */
export const GOOD_SPAN = 0.3;
/** Something solid between the phone and her face: the shot's mostly wall. */
export const BLOCKED_FRAMING = 0.25;
/** Her face out of the frame altogether: a shot of her shoulder, at best. */
export const NO_FACE_FRAMING = 0.12;

/**
 * How well she's framed, 0 to 1 (the old tap's place in the score): half how near the middle her face and chest sit,
 * half how big she is in it, then less for her head cut off at the top and much less for a wall in the way. Her face
 * out of the frame (or behind the phone) is barely a shot at all.
 */
export function framingScore(f: { eyes: FramePoint; chest: FramePoint; blocked: boolean }): number {
  const { eyes, chest } = f;
  if (!inFrame(eyes)) return f.blocked ? NO_FACE_FRAMING * BLOCKED_FRAMING : NO_FACE_FRAMING;
  // The middle of her: between her eyes and her chest (her chest may be off the bottom in a close one).
  const cx = chest.front ? (eyes.x + chest.x) / 2 : eyes.x;
  const cy = chest.front ? (eyes.y + Math.max(-1, chest.y)) / 2 : eyes.y;
  const off = Math.hypot(cx, cy);
  const centred = 1 - clamp01((off - 0.15) / 0.85);
  const span = chest.front ? Math.abs(eyes.y - chest.y) : 0.5;
  const size = clamp01(span / GOOD_SPAN);
  const headroom = eyes.y > HEADROOM_CUT ? 0.6 : 1;
  const score = (0.5 * centred + 0.5 * size) * headroom;
  return Math.round(clamp01(f.blocked ? score * BLOCKED_FRAMING : score) * 100) / 100;
}

/** A prop as the phone's camera sees it: where in the frame, and how far from her (metres). */
export interface PropSighting {
  prop: Feed.ShootProp;
  at: FramePoint;
  /** From her (a selfie), or from the phone (the rear camera, shooting the room). */
  distance: number;
}

/** A prop counts if it's in the frame (not hard on its edge) and within this many metres. */
export const PROP_NEAR = 2.6;

/**
 * How well a prop is framed as the shot's subject (the stew, a pour: PROP_SUBJECT): near the middle, and close
 * enough to fill the frame (full marks within a metre and a bit, a third at three metres or more).
 */
export function propFramingScore(at: FramePoint, distance: number): number {
  if (!inFrame(at, 0.04)) return 0;
  const centred = 1 - clamp01((Math.hypot(at.x, at.y) - 0.2) / 0.8);
  const near = 1 - clamp01((distance - 1.2) / 1.8) * (2 / 3);
  return Math.round(centred * near * 100) / 100;
}

/** The props that count in a shot, nearest first, each once. */
export function propsInFrame(seen: readonly PropSighting[]): Feed.ShootProp[] {
  const out: Feed.ShootProp[] = [];
  for (const s of [...seen].sort((a, b) => a.distance - b.distance)) {
    if (s.distance > PROP_NEAR || !inFrame(s.at, 0.04) || out.includes(s.prop)) continue;
    out.push(s.prop);
  }
  return out;
}

/**
 * The rear camera's angle, from how steeply she aims it (radians, up positive): well down onto something is "from
 * above", up at it "from low", otherwise straight on.
 */
export function rearAngle(pitch: number): Feed.ShootAngle {
  if (pitch < -0.55) return "above";
  if (pitch > 0.3) return "low";
  return "front";
}

/**
 * What she's wearing, as the shoot's four outfits (and their boldness): bare (topless, bottomless or naked) is
 * "nothing"; down to her underwear, or out in lingerie, is "lace"; Lantern wear, the priestess's robe, or a piece
 * missing from anything else is "dress" (flirty); her everyday or work clothes are the plain "apron".
 */
export function shootOutfitOf(dress: Dress, style: OutfitStyle): Feed.ShootOutfit {
  if (dress === "naked" || dress === "topless" || dress === "bareBottom") return "nothing";
  if (dress === "underwear" || style === "lingerie") return "lace";
  if (style === "revealing" || style === "church" || dress === "missingPiece") return "dress";
  return "apron";
}

/** Everything a shot needs to be scored for any post: worked out the moment the shutter goes. */
export interface ShotFacts {
  framing: number;
  /** For the stew and the pour, the shot can be of the food or the drink, not her: how well that's framed. */
  propFraming: number;
  props: Feed.ShootProp[];
  angle: Feed.ShootAngle;
  outfit: Feed.ShootOutfit;
}

/** Posts whose subject can be the prop rather than her (a pot of stew, a pour): their own framing counts. */
export const PROP_SUBJECT: Readonly<Partial<Record<Feed.PostKind, Feed.ShootProp>>> = { stew: "stew", pour: "tankard" };

/** The shot scored as a post of this kind: the prop that suits it if it's in frame, the framing that suits it. */
export function shotFor(kind: Feed.PostKind, facts: ShotFacts): Feed.ShootResult {
  const wanted = Feed.POST_PROP[kind];
  const prop = facts.props.includes(wanted) ? wanted : (facts.props[0] ?? null);
  const subject = PROP_SUBJECT[kind];
  const framing = subject && facts.props.includes(subject) ? Math.max(facts.framing, facts.propFraming) : facts.framing;
  return Feed.framedShoot({ post: kind, outfit: facts.outfit, prop, angle: facts.angle }, framing);
}

/** The boldest post tier her arc and Watched stage allow (0 if none). */
export function maxTier(arc: ArcStage, watched: Feed.WatchedStage): Feed.Boldness {
  return Math.max(0, ...Feed.allowedPosts(arc, watched).map((k) => Feed.POSTS[k].tier)) as Feed.Boldness;
}

/**
 * Whether a shot can go up as this kind of post: the post itself open to her (Feed.postAllowed), and the shot no
 * bolder than the boldest post she's ready for (a nude she isn't ready to post stays in her roll).
 */
export function photoPostable(kind: Feed.PostKind, shotTier: Feed.Boldness, arc: ArcStage, watched: Feed.WatchedStage): boolean {
  return Feed.postAllowed(kind, arc, watched) && shotTier <= maxTier(arc, watched);
}

/**
 * The post a shot would go up as by default: the pose's own if it's open to her and the shot isn't too bold for her,
 * else whichever open post scores it best. Null if none can take it.
 */
export function suggestPost(
  facts: ShotFacts,
  pose: Feed.PostKind | null,
  arc: ArcStage,
  watched: Feed.WatchedStage,
): { kind: Feed.PostKind; shot: Feed.ShootResult } | null {
  const open = Feed.allowedPosts(arc, watched)
    .map((kind) => ({ kind, shot: shotFor(kind, facts) }))
    .filter((p) => photoPostable(p.kind, p.shot.tier, arc, watched));
  if (open.length === 0) return null;
  const own = pose ? open.find((p) => p.kind === pose) : undefined;
  return own ?? open.reduce((best, p) => (p.shot.quality > best.shot.quality ? p : best));
}

// ---------- Likes rolling in ----------

/** A post's likes come in over about an hour of game time, or this many real seconds if the clock's standing still. */
export const LIKES_HOURS = 1;
export const LIKES_SECONDS = 90;

/** How many of a post's likes have come in so far: quickly at first, then trickling, all of them by the end. */
export function likesShown(total: number, gameHours: number, realSeconds: number): number {
  const t = clamp01(Math.max(gameHours / LIKES_HOURS, realSeconds / LIKES_SECONDS));
  return Math.round(total * (1 - (1 - t) ** 2));
}

// ---------- Filming her scenes ----------

/** What she might film: a scene she's in, as the scene's own camera sees it. */
export interface FilmFacts {
  /** A scene she's in at all (a picture of her with someone, or in a brawl). */
  inScene: boolean;
  /** She said yes to it: not KP's defeat or anything else she can't stop. */
  chosen: boolean;
  /** Passed out, or too drunk to say yes to anything (the consent rule). */
  out: boolean;
  tooDrunk: boolean;
}

/**
 * Whether she can film (the consent rule in GAME_PATH.MD): only her own choice, so never passed out, never too drunk
 * to say yes, and never a scene she didn't choose and can't stop. Outside a scene, her phone's camera is hers to use.
 */
export function filmAllowed(f: FilmFacts): boolean {
  if (f.out || f.tooDrunk) return false;
  return !f.inScene || f.chosen;
}

/**
 * A clip of a scene, scored as a post: the scene's camera frames it (good framing, no prop), from low, and bare: the
 * boldest post there is (FEED_STAR.md §2, "Nothing on but the apron" and its tier). A clip of a brawl is only as bold
 * as what she has on.
 */
export function filmedShot(explicit: boolean, outfit: Feed.ShootOutfit): { kind: Feed.PostKind; shot: Feed.ShootResult } {
  const kind: Feed.PostKind = explicit ? "bare" : outfit === "nothing" ? "bare" : outfit === "lace" ? "lingerie" : outfit === "dress" ? "outfit" : "pour";
  const shot = Feed.framedShoot({ post: kind, outfit: explicit ? "nothing" : outfit, prop: null, angle: explicit ? "low" : "front" }, 0.9);
  return { kind, shot: explicit ? { ...shot, tier: 3 } : shot };
}

// ---------- The live stream, played in real time ----------

/** How many are watching: her loyal few and a share of her followers, more as the hype climbs. */
export function streamViewers(followers: number, hype: number): number {
  const base = 3 + followers * 0.08;
  return Math.max(1, Math.round(base * (0.4 + Math.max(0, Math.min(100, hype)) / 80)));
}

/**
 * The stream so far, at `t` seconds: the rules' own count (Feed.liveStream) over the requests that have come in and
 * her answers to them, so the hype on her phone is the hype the stream ends on.
 */
export function streamSoFar(
  requests: readonly Feed.StreamRequest[],
  answers: readonly { id: string; at: number; accept: boolean | null }[],
  t: number,
  maxTier: Feed.Boldness,
): Feed.StreamResult {
  const responses = answers.filter((a): a is { id: string; at: number; accept: boolean } => a.accept !== null);
  return Feed.liveStream(requests.filter((r) => r.at < t), responses, Math.max(0.001, t), maxTier);
}

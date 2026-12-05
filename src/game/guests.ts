import { Group, MathUtils, Object3D, type Vector3 } from "three";
import type { Vec2 } from "./collision";
import { Icon, PatienceBar } from "./icons";
import type { NavGrid } from "./path";
import type { Body } from "./player";
import type { Guest, Tavern } from "./tavern";
import type { Seat } from "./world";

const WALK_SPEED = 2.4;
const STRIDE_RATE = 2.6;
const TURN_RATE = 12;
const SIT_TIME = 0.4;
const ARRIVE_DISTANCE = 0.06;
const ICON_HEIGHT = 2.25;
const BAR_HEIGHT = 1.88;
const RUMOR_ICON_HEIGHT = 2.72;
/** The heat a walk-out cost her, in its own bubble over their thief's mark. */
const WALKOUT_HEAT_HEIGHT = 2.95;
const HEAT_BADGES = [null, "heat1", "heat2", "heat3"] as const;
/** Where a speech bubble points, clear of the order icon, and of the rumor icon when there is one. */
const SPEECH_HEIGHT = 2.7;
const SPEECH_HEIGHT_OVER_RUMOR = 3.02;
/** How close a guest coming for a fight gets before they square up, and how often they look for her again. */
const SQUARE_UP_DISTANCE = 1.05;
const RECHASE_SECONDS = 0.35;

/** Moves a body along a list of waypoints and animates its legs. */
export class Walker {
  readonly group = new Group();
  /**
   * What turns them to face where they're going. Kept apart from the body's own root, the way a sibling's is: the
   * body's poses set that root's turn themselves every frame (a show pose turns her round), which would undo it.
   */
  private readonly pivot = new Group();
  private path: Vec2[] = [];
  private next = 0;
  heading = 0;
  private stride = 0;
  private swing = 0;

  constructor(readonly body: Body) {
    this.pivot.add(body.root);
    this.group.add(this.pivot);
  }

  setPath(path: Vec2[]): void {
    this.path = path;
    this.next = 0;
  }

  /** Returns true once the last waypoint has been reached. */
  walk(dt: number): boolean {
    const target = this.path[this.next];
    if (!target) {
      this.settle(dt);
      return true;
    }
    const dx = target.x - this.group.position.x;
    const dz = target.z - this.group.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance < ARRIVE_DISTANCE) {
      this.next++;
      return this.walk(dt);
    }

    const step = Math.min(distance, WALK_SPEED * dt);
    this.group.position.x += (dx / distance) * step;
    this.group.position.z += (dz / distance) * step;
    this.turnTo(Math.atan2(-dx, -dz), dt);
    this.stride += WALK_SPEED * STRIDE_RATE * dt;
    this.swing += (1 - this.swing) * Math.min(1, 12 * dt);
    this.body.advance(dt);
    this.body.pose(this.stride, this.swing);
    return false;
  }

  turnTo(desired: number, dt: number): void {
    const delta = Math.atan2(Math.sin(desired - this.heading), Math.cos(desired - this.heading));
    this.heading += delta * Math.min(1, TURN_RATE * dt);
    this.pivot.rotation.y = this.heading;
  }

  /** Turns to a fixed heading at once. */
  face(heading: number): void {
    this.heading = heading;
    this.pivot.rotation.y = heading;
  }

  /** Eases the legs back to standing. */
  settle(dt: number): void {
    this.swing -= this.swing * Math.min(1, 12 * dt);
    this.body.advance(dt);
    this.body.pose(this.stride, this.swing);
  }

  /**
   * Stands them at a scene's anchor (stagespot.ts) in the room, turned to its yaw, for a staged pose (Body.setStaged)
   * to place them from: the scene's own space is this group's. `y` raises the whole scene (onto her bed).
   */
  standAt(x: number, y: number, z: number, yaw: number): void {
    this.group.position.set(x, y, z);
    this.face(yaw);
  }
}

/**
 * Where a guest is: on the way in, sitting down, seated, getting up to go, on the way out; or, when trouble
 * boils over, getting up for a fight, coming for her, squared up in front of her, and back to their seat after.
 */
type Mode =
  | "walking-in"
  | "sitting"
  | "seated"
  | "standing"
  | "walking-out"
  | "rising"
  | "charging"
  | "squared"
  | "returning"
  | "staged";

/** The 3D character for one guest, driven by that guest's state in the rules. */
export class GuestActor {
  readonly group: Group;
  private readonly walker: Walker;
  private readonly orderIcon = new Icon();
  private readonly rumorIcon = new Icon(0.42);
  /** The angry mark over their head while trouble brews and they come for her. */
  private readonly troubleIcon = new Icon(0.7);
  /** A masked face over someone walking out without paying, and the heat it cost her over that. */
  private readonly thiefIcon = new Icon(0.7);
  private readonly walkoutHeatIcon = new Icon(0.62);
  /** Whether they've sat down for the first time, which tells the rules they've arrived. */
  private arrived = false;
  /** Counts down to looking for her again while coming for her, since she moves. */
  private rechase = 0;
  private readonly bar: PatienceBar;
  private readonly seatedY: number;
  private mode: Mode = "walking-in";
  private sitProgress = 0;
  private plate: Object3D | null = null;
  /**
   * Where they go when they leave, if not out of the front door: the way up the stairs to a room (upstairs.ts
   * UP_THE_STAIRS), from its first point on. Gone at its end, as at the front door.
   */
  exitWay: readonly Vec2[] | null = null;
  /**
   * The page's guest icons (guesticons.ts) are standing in for the order icon, patience bar and angry mark over this
   * guest's head, which were made to be read from the old top-down camera: they're hidden while it's set.
   */
  hudIcons = false;

  constructor(
    body: Body,
    private readonly guest: Guest,
    private readonly seat: Seat,
    private readonly nav: NavGrid,
    /** The way in from out of sight to just inside the door, in walking order. */
    private readonly entrance: readonly Vec2[],
    private readonly makeItem: (item: Guest["order"]) => Object3D,
    private readonly tableLayer: Object3D,
    /** Seconds to wait out of sight before walking in, so guests arriving together come through the door in turn. */
    private wait = 0,
  ) {
    this.walker = new Walker(body);
    this.group = this.walker.group;
    this.group.position.set(entrance[0].x, 0, entrance[0].z);
    this.group.visible = wait <= 0;
    this.seatedY = body.seatedOffset(seat.height);
    this.walker.setPath([...entrance, ...this.route(this.doorstep, seat.approach)]);
    this.group.add(this.orderIcon.sprite, this.rumorIcon.sprite, this.troubleIcon.sprite, this.thiefIcon.sprite, this.walkoutHeatIcon.sprite);
    this.bar = new PatienceBar(this.group);
  }

  private get doorstep(): Vec2 {
    return this.entrance[this.entrance.length - 1];
  }

  /** True while on the way in or out, when they may need the front door. */
  get walking(): boolean {
    return this.mode === "walking-in" || this.mode === "walking-out";
  }

  /** The guest's body, without the icons and bars that float over it. */
  get bodyRoot(): Object3D {
    return this.walker.body.root;
  }

  /** Sets `out` to the point over this guest's head that their speech bubble points at. */
  speechAnchor(out: Vector3): Vector3 {
    const { x, z } = this.group.position;
    return out.set(x, this.rumorIcon.sprite.visible ? SPEECH_HEIGHT_OVER_RUMOR : SPEECH_HEIGHT, z);
  }

  private route(from: Vec2, to: Vec2): Vec2[] {
    return this.nav.findPath(from, to) ?? [{ x: to.x, z: to.z }];
  }

  private applySit(): void {
    const t = this.sitProgress;
    const { approach, position } = this.seat;
    this.group.position.set(
      MathUtils.lerp(approach.x, position.x, t),
      this.seatedY * t,
      MathUtils.lerp(approach.z, position.z, t),
    );
    this.walker.body.pose(0, 0, 0, t);
  }

  private updateOverlay(tavern: Tavern): void {
    const { guest } = this;
    const trouble = tavern.trouble?.guestId === guest.id;
    this.troubleIcon.show(trouble && !this.hudIcons ? "anger" : null);
    this.troubleIcon.sprite.position.y = ICON_HEIGHT - this.group.position.y;
    const seated = guest.status === "waiting" && !trouble && this.mode === "seated" && !this.hudIcons;
    const lift = -this.group.position.y;
    // Calling her over until she's taken their order; then what they want. The patience bar either way.
    this.orderIcon.show(seated ? (guest.ordered ? guest.order : "call") : null);
    this.orderIcon.sprite.position.y = ICON_HEIGHT + lift;
    if (seated) this.bar.show(BAR_HEIGHT + lift, guest.patience / guest.maxPatience);
    else this.bar.hide();
    // Walking out without paying: the thief's mark all the way to the door, and the heat it cost, if any.
    const thief = guest.status === "leaving" && Boolean(guest.walkedOut);
    this.thiefIcon.show(thief ? "thief" : null);
    this.thiefIcon.sprite.position.y = ICON_HEIGHT + lift;
    const heat = HEAT_BADGES[Math.min(HEAT_BADGES.length - 1, Math.max(0, guest.stats.walkoutHeat))];
    this.walkoutHeatIcon.show(thief ? heat : null);
    this.walkoutHeatIcon.sprite.position.y = WALKOUT_HEAT_HEIGHT + lift;
  }

  private updatePlate(): void {
    if (this.guest.status === "eating" && !this.plate) {
      this.plate = this.makeItem(this.guest.order);
      this.plate.position.copy(this.seat.plate);
      this.tableLayer.add(this.plate);
    } else if (this.guest.status === "leaving" && this.plate) {
      this.tableLayer.remove(this.plate);
      this.plate = null;
    }
  }

  /**
   * Takes them out of their seat (or wherever they are) into a scene in the room (livescene.ts): stood at the scene's
   * anchor and held in `staged` (Body.setStaged) every frame, no seat logic, until `unstage`. Keeping the staged pose's
   * weight up to date is the caller's; this only holds them there.
   */
  stage(anchor: { x: number; y: number; z: number; yaw: number }, staged: Parameters<Body["setStaged"]>[0]): void {
    this.mode = "staged";
    this.sitProgress = 0;
    this.walker.standAt(anchor.x, anchor.y, anchor.z, anchor.yaw);
    this.walker.body.setStaged(staged);
  }

  /** Whether they're in a scene in the room (stage). */
  get staged(): boolean {
    return this.mode === "staged";
  }

  /** Out of the scene: the staged pose let go, and back to their seat (or out, if they're leaving). */
  unstage(): void {
    if (this.mode !== "staged") return;
    this.walker.body.setStaged(null);
    this.group.position.y = 0;
    if (this.guest.status === "leaving") this.leaveFromHere();
    else {
      this.walker.setPath(this.route(this.here, this.seat.approach));
      this.mode = "returning";
    }
  }

  /** Puts them straight in their seat, already arrived: a guest who was sitting when the game was saved. */
  seatNow(): void {
    this.wait = 0;
    this.group.visible = true;
    this.sitProgress = 1;
    this.applySit();
    this.walker.face(this.seat.heading);
    this.mode = "seated";
    this.arrived = true;
  }

  /** Where they are on the floor right now. */
  private get here(): Vec2 {
    return { x: this.group.position.x, z: this.group.position.z };
  }

  /** Heads for her, stopping a step short; called again as she moves. */
  private chase(her: Vec2): void {
    const { x, z } = this.group.position;
    const dx = x - her.x;
    const dz = z - her.z;
    const distance = Math.hypot(dx, dz) || 1;
    const stop = { x: her.x + (dx / distance) * SQUARE_UP_DISTANCE * 0.9, z: her.z + (dz / distance) * SQUARE_UP_DISTANCE * 0.9 };
    this.walker.setPath(this.route(this.here, stop));
    this.rechase = RECHASE_SECONDS;
  }

  /** Turns to look at her. */
  private face(her: Vec2, dt: number): void {
    const { x, z } = this.group.position;
    this.walker.turnTo(Math.atan2(-(her.x - x), -(her.z - z)), dt);
  }

  /** Off out of the door from wherever they're standing (after a brawl that went either way). */
  private leaveFromHere(): void {
    this.walker.setPath(this.wayOut(this.here));
    this.mode = "walking-out";
  }

  /** From here out of the front door, or up the stairs when that's where they're going. */
  private wayOut(from: Vec2): Vec2[] {
    const up = this.exitWay;
    if (up) return [...this.route(from, up[0]), ...up.slice(1)];
    return [...this.route(from, this.doorstep), ...[...this.entrance].reverse()];
  }

  /**
   * Returns true when the guest has gone out of the door and can be removed. `her` is where the innkeeper on
   * the floor is standing, for a guest who comes for her in a brawl.
   */
  update(dt: number, tavern: Tavern, her: Vec2): boolean {
    const { guest } = this;
    const coming = tavern.trouble?.guestId === guest.id && tavern.trouble.stage === "coming";
    const fighting = coming || Boolean(tavern.fight?.foes.some((f) => f.guestId === guest.id && !f.out));

    switch (this.mode) {
      case "walking-in":
        if (this.wait > 0) {
          this.wait -= dt;
          this.group.visible = this.wait <= 0;
          break;
        }
        if (this.walker.walk(dt)) this.mode = "sitting";
        break;
      case "sitting":
        this.walker.turnTo(this.seat.heading, dt);
        this.sitProgress = Math.min(1, this.sitProgress + dt / SIT_TIME);
        this.applySit();
        if (this.sitProgress === 1) {
          this.walker.face(this.seat.heading);
          this.mode = "seated";
          if (!this.arrived) tavern.guestArrived(guest.id);
          this.arrived = true;
        }
        break;
      case "seated":
        if (coming) this.mode = "rising";
        else if (guest.status === "leaving") this.mode = "standing";
        break;
      case "rising":
        this.sitProgress = Math.max(0, this.sitProgress - (dt * 1.6) / SIT_TIME);
        this.applySit();
        if (this.sitProgress === 0) {
          this.chase(her);
          this.mode = "charging";
        }
        break;
      case "charging": {
        if (!fighting) {
          this.mode = guest.status === "leaving" ? "walking-out" : "returning";
          if (guest.status === "leaving") this.leaveFromHere();
          else this.walker.setPath(this.route(this.here, this.seat.approach));
          break;
        }
        const close = Math.hypot(her.x - this.group.position.x, her.z - this.group.position.z) <= SQUARE_UP_DISTANCE;
        if (close) {
          this.mode = "squared";
          tavern.troubleArrived(guest.id);
          break;
        }
        this.rechase -= dt;
        if (this.rechase <= 0) this.chase(her);
        this.walker.walk(dt);
        break;
      }
      case "squared":
        this.face(her, dt);
        this.walker.settle(dt);
        if (fighting) break;
        // The brawl's over: thrown out or stormed off, or talked down and back to their seat.
        if (guest.status === "leaving") this.leaveFromHere();
        else {
          this.walker.setPath(this.route(this.here, this.seat.approach));
          this.mode = "returning";
        }
        break;
      case "returning":
        if (guest.status === "leaving") {
          this.leaveFromHere();
          break;
        }
        if (this.walker.walk(dt)) this.mode = "sitting";
        break;
      case "standing":
        this.sitProgress = Math.max(0, this.sitProgress - dt / SIT_TIME);
        this.applySit();
        if (this.sitProgress === 0) {
          this.walker.setPath(this.wayOut(this.seat.approach));
          this.mode = "walking-out";
        }
        break;
      case "walking-out":
        if (this.walker.walk(dt)) return true;
        break;
      case "staged":
        // In a scene in the room: held where it stood them, posed every frame (their staged pose goes on last).
        this.walker.settle(dt);
        break;
    }

    const seated = (guest.status === "waiting" || guest.status === "eating") && this.mode === "seated";
    const showRumor = guest.rumor && !tavern.heardRumor && seated;
    this.rumorIcon.show(showRumor ? "dots" : null);
    this.rumorIcon.sprite.position.y = RUMOR_ICON_HEIGHT - this.group.position.y;
    this.updateOverlay(tavern);
    this.updatePlate();
    return false;
  }
}

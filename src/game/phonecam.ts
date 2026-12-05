/**
 * Her phone in her hand, and its camera (FEED_STAR.md §8, the phone screen): a little phone mesh in her right palm,
 * her arm and eyes on it (selfie.ts, laid over her pose through Body.overlay), and a second camera that draws the real
 * room into the phone's screen.
 *
 * - **Rear camera**: from the top of the phone, looking where the game's camera looks (straight ahead in the top
 *   view): the room, the stew, a pour, the mirror.
 * - **Selfie**: the front camera at arm's length, held at the chosen angle (front, over the shoulder, from above,
 *   from low: selfie.ts PHONE_REACH), looking back at her face.
 *
 * The view is drawn straight onto the game's canvas, inside the phone screen's box on the page (render, after the
 * frame's own picture; nothing else draws over it until the next frame), and a shot is read back from there, small,
 * in the same frame (as a save's picture is, thumbs.ts). For the selfie camera's own picture her phone arm swings out
 * of the shot (selfie.ts armForShot) and back.
 *
 * `shotFacts` is what the shot's worth, measured where the shutter went: her face in frame (phoneshot.ts
 * framingScore), anything solid in the way (the third-person camera's collider, camcollide.ts), the props in frame.
 */
import {
  BoxGeometry,
  type Camera,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  PerspectiveCamera,
  type Scene,
  Vector2,
  Vector3,
  type WebGLRenderer,
} from "three";
import { CameraCollider } from "./camcollide";
import type * as Feed from "./feedstar";
import { framingScore, propFramingScore, propsInFrame, rearAngle, type FramePoint, type PropSighting, type ShotFacts } from "./phoneshot";
import type { Sibling } from "./player";
import {
  applySelfie,
  armForShot,
  eyesPoint,
  lensPoint,
  palmPoint,
  putBackArm,
  SELFIE_FOV,
  SELFIE_NEAR,
  selfieRig,
  selfieView,
  type PhoneGrip,
  type SelfiePose,
  type SelfieRig,
} from "./selfie";

/** How fast her arm comes up to the phone and goes down again, and a photo pose eases on and off (per second). */
const ARM_RATE = 5;
const POSE_RATE = 3;
/** The rear camera's field of view, top to bottom (degrees): a phone's main lens, held upright. */
const REAR_FOV = 62;
/** Looking further down than this (the top view's camera), the rear camera looks straight ahead of her instead. */
const TOP_VIEW_DOWN = -0.75;
/** The rear camera's tilt when it looks ahead of her on its own (radians, down negative). */
const REAR_LEVEL_PITCH = -0.18;
/** Her face nearer the lens than this past the room's shapes, and there's something in the way. */
const BLOCK_SLACK = 0.12;

/** A prop somewhere in the world, for the shot's props in frame. */
export interface PropSpot {
  prop: Feed.ShootProp;
  at: Vector3;
}

/** What she's doing with the phone this frame, from the phone (phone.ts). */
export interface PhoneHold {
  /** The phone's up in her hand at all. */
  up: boolean;
  /** The camera app's open (she holds it out for a selfie, or up to shoot the room). */
  shooting: boolean;
  grip: PhoneGrip;
  angle: Feed.ShootAngle;
  pose: SelfiePose | null;
}

export class PhoneCam {
  readonly camera = new PerspectiveCamera(SELFIE_FOV, 9 / 16, SELFIE_NEAR, 60);
  private readonly mesh: Group;
  private readonly collider = new CameraCollider();
  private rig: SelfieRig | null = null;
  private body: Sibling | null = null;
  private bodyName = "";
  private hold: PhoneHold = { up: false, shooting: false, grip: "rear", angle: "front", pose: null };
  /** How far her arm's up (0 to 1), how far she's into the photo pose, and her heading, for the overlay. */
  private arm = 0;
  private posed = 0;
  private heading = 0;
  private readonly size = new Vector2();
  private readonly v = new Vector3();
  private readonly w = new Vector3();

  constructor(private readonly scene: Scene, private readonly renderer: WebGLRenderer) {
    this.mesh = makePhone();
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** Her arm's up, or on its way up or down. */
  get raised(): boolean {
    return this.arm > 0.001;
  }

  /**
   * Each frame, before her pose (Game.update, before the room moves): what the phone's doing, and who holds it.
   * Eases her arm and the photo pose on and off; the photo pose only while she stands still (`moving`, 0 to 1).
   */
  update(dt: number, who: Sibling, name: string, hold: PhoneHold, moving: number): void {
    if (who !== this.body) {
      this.body?.setOverlay(null);
      this.body = who;
      this.bodyName = name;
      this.rig = selfieRig(who.root, name);
      this.arm = 0;
      this.posed = 0;
    }
    this.hold = hold;
    const ease = (from: number, to: number, rate: number) => from + Math.sign(to - from) * Math.min(Math.abs(to - from), rate * dt);
    this.arm = ease(this.arm, hold.up ? 1 : 0, ARM_RATE);
    const posing = hold.up && hold.shooting && hold.grip === "selfie" && hold.pose ? 1 - Math.min(1, moving * 2) : 0;
    this.posed = ease(this.posed, posing, POSE_RATE);
    this.heading = who.facing;
    const rig = this.rig;
    if (!rig || (this.arm <= 0 && this.posed <= 0)) {
      who.setOverlay(null);
      return;
    }
    who.setOverlay(() =>
      applySelfie(rig, {
        grip: hold.shooting ? hold.grip : "rear",
        angle: hold.angle,
        heading: this.heading,
        arm: smooth(this.arm),
        lookWeight: smooth(this.arm),
        pose: hold.pose,
        posed: smooth(this.posed),
        turnAway: hold.shooting && hold.grip === "selfie" && hold.angle === "shoulder" ? smooth(this.arm) : 0,
      }),
    );
  }

  /**
   * After her pose (Game.update's end): the phone into her palm, its screen turned to her eyes, and the phone's
   * camera placed for the frame. `view` is the game's own camera (the rear camera looks the way it does).
   */
  place(view: Camera, room: Object3D | readonly Object3D[], dt: number): void {
    const rig = this.rig;
    this.mesh.visible = !!rig && this.arm > 0.35;
    if (!rig || !this.raised) return;
    const palm = palmPoint(rig, this.v);
    const eyes = eyesPoint(rig, this.w);
    this.mesh.position.copy(palm);
    this.mesh.lookAt(eyes);
    this.collider.use(room, dt);
    const { camera } = this;
    if (this.hold.shooting && this.hold.grip === "selfie") {
      const eye = new Vector3();
      const target = new Vector3();
      selfieView(rig, this.hold.angle, eye, target);
      // Never through a wall behind her hand: the lens comes in towards her face, short of it.
      const out = eye.clone().sub(eyes);
      const far = out.length();
      if (far > 1e-3) {
        out.divideScalar(far);
        const room = this.collider.clearance(eyes, out, far + 0.05, 0.03);
        if (room < far + 0.05) eye.copy(eyes).addScaledVector(out, Math.max(0.15, room - 0.05));
      }
      camera.fov = SELFIE_FOV;
      camera.near = SELFIE_NEAR;
      camera.position.copy(eye);
      camera.lookAt(target);
    } else {
      lensPoint(rig, -1, camera.position);
      const dir = view.getWorldDirection(new Vector3());
      if (dir.y < TOP_VIEW_DOWN) dir.set(-Math.sin(this.heading), REAR_LEVEL_PITCH, -Math.cos(this.heading)).normalize();
      camera.fov = REAR_FOV;
      camera.near = 0.05;
      camera.lookAt(camera.position.clone().add(dir));
    }
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  }

  /**
   * Draws the phone camera's view onto the game's canvas, in `box` (the phone screen's place on the page, CSS
   * pixels). `through`, if given, is a camera to film through instead (a scene's own, phone.ts filmFrom). Call after
   * the frame's own picture. With `grab`, returns the view as a small JPEG (`grab` pixels wide), read back at once.
   */
  render(box: DOMRect, through: Camera | null, grab: number | null): string | null {
    const { renderer } = this;
    const camera = through ?? this.camera;
    renderer.getSize(this.size);
    const x = Math.max(0, Math.floor(box.left));
    const y = Math.max(0, Math.floor(box.top));
    const w = Math.min(this.size.x - x, Math.ceil(box.width));
    const h = Math.min(this.size.y - y, Math.ceil(box.height));
    if (w < 8 || h < 8) return null;
    if (camera instanceof PerspectiveCamera && camera === this.camera) {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    const selfie = !through && this.hold.grip === "selfie" && this.rig;
    const held = selfie && this.rig ? armForShot(this.rig, this.heading, this.hold.angle) : null;
    const showing = this.mesh.visible;
    this.mesh.visible = false;
    renderer.setRenderTarget(null);
    renderer.setScissorTest(true);
    renderer.setViewport(x, this.size.y - y - h, w, h);
    renderer.setScissor(x, this.size.y - y - h, w, h);
    renderer.render(this.scene, camera);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, this.size.x, this.size.y);
    this.mesh.visible = showing;
    if (this.rig) putBackArm(this.rig, held);
    if (grab === null) return null;
    const ratio = renderer.getPixelRatio();
    return grabImage(renderer.domElement, x * ratio, y * ratio, w * ratio, h * ratio, grab);
  }

  /**
   * What the shot's worth for a post, measured now: how well she's framed (her eyes and chest in the phone camera's
   * frame, and nothing solid between it and her face), the props in frame near her, the angle (the selfie's, or the
   * rear camera's tilt) and what she's wearing (`outfit`, from the game).
   */
  shotFacts(props: readonly PropSpot[], outfit: Feed.ShootOutfit): ShotFacts {
    const rig = this.rig;
    const { camera } = this;
    const selfie = this.hold.grip === "selfie";
    const angle = selfie ? this.hold.angle : rearAngle(Math.asin(Math.max(-1, Math.min(1, camera.getWorldDirection(this.v).y))));
    if (!rig) return { framing: 0, propFraming: 0, props: [], angle, outfit };
    const eyes = eyesPoint(rig, new Vector3());
    const chest = eyes.clone();
    chest.y -= 0.3;
    // Something solid between the lens and her face (a wall, a beam, the bar).
    const towards = eyes.clone().sub(camera.position);
    const span = towards.length();
    towards.divideScalar(Math.max(span, 1e-6));
    const blocked = span > 0.2 && this.collider.clearance(camera.position, towards, span, 0.0001) < span - BLOCK_SLACK;
    const framing = framingScore({ eyes: frame(eyes, camera), chest: frame(chest, camera), blocked });
    // The props: from her for a selfie, from the phone for the rear camera.
    const from = selfie ? eyes : camera.position;
    const seen: PropSighting[] = props.map((p) => ({ prop: p.prop, at: frame(p.at, camera), distance: p.at.distanceTo(from) }));
    const inShot = propsInFrame(seen);
    const propFraming = Math.max(0, ...seen.filter((s) => inShot.includes(s.prop)).map((s) => propFramingScore(s.at, s.at.front ? s.distance : 99)));
    return { framing, propFraming, props: inShot, angle, outfit };
  }

  /** Lets her go (another body taken up, or the game left): the overlay off and the phone put away. */
  release(): void {
    this.body?.setOverlay(null);
    this.body = null;
    this.rig = null;
    this.arm = 0;
    this.posed = 0;
    this.mesh.visible = false;
  }

  /** The body holding the phone now, by name ("Female"/"Male"). */
  get holder(): string {
    return this.bodyName;
  }
}

/** Eased in and out, for her arm coming up and the pose going on. */
function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** A point as a camera sees it (FramePoint). */
function frame(p: Vector3, camera: Camera): FramePoint {
  const v = p.clone().project(camera);
  return { x: v.x, y: v.y, front: v.z > -1 && v.z < 1 };
}

/** A little phone: a dark slab with a lit screen on the side towards her (its +Z, which lookAt turns to her eyes). */
function makePhone(): Group {
  const phone = new Group();
  phone.name = "HerPhone";
  const body = new Mesh(new BoxGeometry(0.072, 0.15, 0.009), new MeshLambertMaterial({ color: 0x1d1a22 }));
  const screen = new Mesh(new BoxGeometry(0.064, 0.136, 0.001), new MeshBasicMaterial({ color: 0x9fd8ff }));
  screen.position.z = 0.005;
  phone.add(body, screen);
  // Held upright in her palm: a little of it below her fingers, most above.
  for (const part of [body, screen]) part.position.y += 0.045;
  phone.traverse((o: Object3D) => {
    o.castShadow = false;
    o.userData.noshadow = true;
  });
  return phone;
}

/** A box of the canvas (device pixels) as a small JPEG `width` wide, or null if the browser won't read it. */
function grabImage(source: HTMLCanvasElement, x: number, y: number, w: number, h: number, width: number): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = Math.round((width * h) / w);
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.imageSmoothingQuality = "high";
  try {
    context.drawImage(source, x, y, w, h, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.72);
  } catch {
    return null;
  }
}

/** A canvas (a scene's picture, battleview.ts) as a small JPEG `width` wide, cropped to the phone's upright frame. */
export function grabCanvas(source: HTMLCanvasElement, width: number): string | null {
  const aspect = 9 / 16;
  const cropW = Math.min(source.width, source.height * aspect);
  const cropH = cropW / aspect;
  return grabImage(source, (source.width - cropW) / 2, (source.height - cropH) / 2, cropW, cropH, width);
}

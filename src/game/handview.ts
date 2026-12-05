/**
 * What's in her hands, as the player sees it (2026-12-04, "step 1: hands-on serving"; the rules of it are in
 * holdwork.ts):
 * - in third person it's the model she carries (game.ts makeHeld, on her via Sibling.hold), moved by the work she's
 *   holding E for: a mug tipped under the tap and righting as it fills, a bowl dipping, a rag going round;
 * - in first person her arms are out of sight below the camera, so a copy of the same thing is held up in the bottom
 *   of the view (Supermarket Simulator's way), moved the same;
 * - round the aim dot, a ring fills as the hold does.
 * Everything here is drawn with the game's own flat retro materials.
 */
import { Box3, BoxGeometry, Camera, Group, Mesh, Object3D, Scene, Vector3 } from "three";
import { STILL, type WorkMotion } from "./holdwork";
import { solidRetroMaterial } from "./retro";

/** The rag she scrubs with: a folded square of linen, a wet darker fold on top. Metres. */
const RAG_SIZE: [number, number, number] = [0.17, 0.025, 0.12];
const RAG_COLOR = 0xd9cfb4;
const RAG_FOLD_COLOR = 0xa89c80;

/**
 * First person: where the held thing sits in the camera's view, metres along its right, up and back axes (back is
 * negative ahead), and how big its longest side is drawn: a tray or a cask fills more of the view than a mug.
 */
const VIEW_OFFSET = new Vector3(0.12, -0.24, -0.5);
const VIEW_SIZE_SMALL = 0.16;
const VIEW_SIZE_LARGE = 0.32;
/** A held tray, cask or stack of dishes is brought in towards the middle of the view and a little lower. */
const VIEW_OFFSET_LARGE = new Vector3(0.04, -0.3, -0.55);

/** A folded rag, for the cleaning: made fresh each time it's shown, sharing its geometry and colours. */
let ragParts: { geometry: BoxGeometry; fold: BoxGeometry; cloth: Mesh["material"]; wet: Mesh["material"] } | null = null;
export function makeRag(): Object3D {
  ragParts ??= {
    geometry: new BoxGeometry(...RAG_SIZE),
    fold: new BoxGeometry(RAG_SIZE[0] * 0.9, RAG_SIZE[1] * 0.6, RAG_SIZE[2] * 0.45),
    cloth: solidRetroMaterial("T_rag", RAG_COLOR),
    wet: solidRetroMaterial("T_rag_wet", RAG_FOLD_COLOR),
  };
  const rag = new Group();
  rag.name = "Rag";
  const cloth = new Mesh(ragParts.geometry, ragParts.cloth);
  const fold = new Mesh(ragParts.fold, ragParts.wet);
  fold.position.set(0, RAG_SIZE[1] * 0.75, -RAG_SIZE[2] * 0.2);
  rag.add(cloth, fold);
  rag.traverse((object) => (object.castShadow = false));
  return rag;
}

/** Puts the work's motion on a model's mover: the group between where it's held and the model itself. */
export function applyMotion(mover: Object3D, motion: WorkMotion | null): void {
  const m = motion ?? STILL;
  mover.position.set(m.x, m.y, m.z);
  mover.rotation.set(m.tilt, 0, 0);
}

/**
 * A held model wrapped for moving: `root` is what's handed to Sibling.hold (which places it), `mover` is what the
 * work moves. The model sits at the mover's middle, as Sibling.hold used to put it.
 */
export function wrapHeld(model: Object3D): { root: Group; mover: Group } {
  const root = new Group();
  const mover = new Group();
  model.position.set(0, 0, 0);
  mover.add(model);
  root.add(mover);
  return { root, mover };
}

/** The copy of what she holds, up in the bottom of the first-person view. */
export class FirstPersonHands {
  readonly group = new Group();
  private readonly mover = new Group();
  private readonly holder = new Group();
  private key: string | null = null;
  private readonly box = new Box3();
  private readonly size = new Vector3();
  private readonly center = new Vector3();
  private readonly offset = new Vector3();
  private readonly look = new Vector3();
  private large = false;

  constructor(scene: Scene) {
    this.group.name = "FirstPersonHands";
    this.group.visible = false;
    this.mover.add(this.holder);
    this.group.add(this.mover);
    scene.add(this.group);
  }

  /**
   * Shows what's in her hands (made by `make` when `key` changes; null `key` for empty hands). `large` is for a tray,
   * a cask or a stack of dishes, held further in and drawn bigger.
   */
  show(key: string | null, make: () => Object3D, large: boolean): void {
    if (key === this.key) return;
    this.key = key;
    this.large = large;
    this.holder.clear();
    if (!key) return;
    const model = make();
    model.position.set(0, 0, 0);
    // Sized by its longest side and centred, whatever the model's own scale and origin.
    this.box.setFromObject(model);
    this.box.getSize(this.size);
    const longest = Math.max(this.size.x, this.size.y, this.size.z, 1e-3);
    const scale = (large ? VIEW_SIZE_LARGE : VIEW_SIZE_SMALL) / longest;
    this.box.getCenter(this.center);
    model.position.copy(this.center).multiplyScalar(-1);
    this.holder.scale.setScalar(scale);
    this.holder.add(model);
  }

  /**
   * Each frame once the camera is placed: in front of it when `on` (first person, walking about, something in her
   * hands), moved by the work. It turns with the camera's heading but stays level, so a mug doesn't tip as she looks
   * down at it.
   */
  place(camera: Camera, on: boolean, motion: WorkMotion | null): void {
    this.group.visible = on && this.key !== null;
    if (!this.group.visible) return;
    this.offset.copy(this.large ? VIEW_OFFSET_LARGE : VIEW_OFFSET).applyQuaternion(camera.quaternion);
    this.group.position.copy(camera.position).add(this.offset);
    camera.getWorldDirection(this.look);
    this.group.rotation.set(0, Math.atan2(-this.look.x, -this.look.z), 0);
    applyMotion(this.mover, motion);
  }
}

/** The ring round the aim dot that fills as a hold does (hud.css #hold-ring). */
export class HoldRing {
  private readonly el = document.createElement("div");
  private shown: number | null = null;

  constructor() {
    this.el.id = "hold-ring";
    document.body.append(this.el);
  }

  /** `progress` 0 to 1 while a hold fills, or null to hide it. */
  show(progress: number | null): void {
    const value = progress === null ? null : Math.round(progress * 100) / 100;
    if (value === this.shown) return;
    this.shown = value;
    this.el.classList.toggle("on", value !== null);
    if (value !== null) this.el.style.setProperty("--hold", String(value));
  }
}

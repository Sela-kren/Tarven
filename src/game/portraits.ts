import {
  AmbientLight,
  type Bone,
  type Camera,
  Box3,
  Color,
  DirectionalLight,
  HemisphereLight,
  MathUtils,
  Object3D,
  PerspectiveCamera,
  Scene,
  type SkinnedMesh,
  Sphere,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from "three";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";

/** Sprite size in game pixels; shown scaled up without smoothing, like the rest of the game. */
const WIDTH = 220;
const HEIGHT = 360;
/** 5-bit colour, matching the game's dithered screen. */
const LEVELS = 31;
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function linearToSrgb(c: number): number {
  return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}

/** The portrait's stage: lit warm from the front with a cool rim behind (the drink comic uses the same lights). */
function portraitStage(): Scene {
  const scene = new Scene();
  scene.add(new AmbientLight(0x6a6480, 0.9));
  scene.add(new HemisphereLight(0xb8c4e0, 0x3a2414, 0.7));
  const key = new DirectionalLight(0xffd0a0, 2.6);
  key.position.set(-1.5, 2.5, 3);
  const rim = new DirectionalLight(0x8fa4d0, 2.2);
  rim.position.set(2, 2, -2.5);
  scene.add(key, rim);
  return scene;
}

function portraitCamera(): PerspectiveCamera {
  const camera = new PerspectiveCamera(24, WIDTH / HEIGHT, 0.1, 20);
  camera.position.set(0, 1.3, 3.1);
  camera.lookAt(0, 1.28, 0);
  return camera;
}

/** Stands in for a portrait's render target while shaders compile: any off-screen target compiles them the same. */
let warmTarget: WebGLRenderTarget | null = null;

/**
 * Compiles, in the background, the shaders `objects` need under the portrait's lights, so the first portrait (or
 * drink comic) of them doesn't stall the game while the GPU builds them: a new guest's cost up to half a second, and
 * a party's first lines together a second or two. Only what's showing is compiled.
 */
export function warmShaders(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera): Promise<unknown> {
  warmTarget ??= new WebGLRenderTarget(1, 1);
  const previous = renderer.getRenderTarget();
  // Off screen, shaders are built without tone mapping and in linear colour: compile them for a target, as they're drawn.
  renderer.setRenderTarget(warmTarget);
  try {
    return renderer.compileAsync(scene, camera).catch(() => undefined);
  } finally {
    renderer.setRenderTarget(previous);
  }
}

/** Compiles a character's portrait shaders in the background (warmShaders), ahead of their first line. */
export function warmPortrait(renderer: WebGLRenderer, character: Object3D): Promise<unknown> {
  const scene = portraitStage();
  const model = cloneSkinned(character);
  model.visible = true;
  // Hidden pieces (outfits not worn, hairstyles not chosen) are never drawn: leave them out rather than compile them.
  // (A hidden piece with bones under it stays, so nothing else loses its skeleton.)
  const hidden: Object3D[] = [];
  model.traverse((object) => {
    if (object === model || object.visible) return;
    let bones = false;
    object.traverse((child) => {
      bones ||= (child as Bone).isBone === true;
    });
    if (!bones) hidden.push(object);
  });
  for (const object of hidden) object.removeFromParent();
  scene.add(model);
  return warmShaders(renderer, scene, portraitCamera());
}

/**
 * Compiles, in the background, the shaders a batch of models need both in the room (under `room`'s lights, drawn off
 * screen as the retro pipeline draws it) and on the portrait's stage, without adding them to either. Used while the
 * game loads (Game.preloadGuests), so guests coming in through the door, and their first lines, find their shaders
 * built instead of stalling the game while the GPU builds them. Resolves when they're ready, or after `timeout` ms.
 */
export function warmModels(
  renderer: WebGLRenderer, models: Object3D, room: Scene, roomCamera: Camera, timeout = 15000,
): Promise<unknown> {
  warmTarget ??= new WebGLRenderTarget(1, 1);
  const previous = renderer.getRenderTarget();
  renderer.setRenderTarget(warmTarget);
  try {
    const done = Promise.all([
      renderer.compileAsync(models, roomCamera, room).catch(() => undefined),
      renderer.compileAsync(models, portraitCamera(), portraitStage()).catch(() => undefined),
    ]);
    return Promise.race([done, new Promise((resolve) => setTimeout(resolve, timeout))]);
  } finally {
    renderer.setRenderTarget(previous);
  }
}

/**
 * Renders a character from the knees up as a visual novel standing sprite: lit from the front,
 * transparent behind. `turn` angles the body towards the middle of the screen.
 *
 * Two things kept it from stalling the game (2026-11-23). The character itself is drawn, stood on the portrait's
 * stage for this one draw and put back as it was, rather than a copy of it: copying her whole model (every outfit and
 * hairstyle she isn't wearing, 700-odd parts) took 20-40 ms. And the picture is read back in the background: the
 * canvas comes back at once and is painted a frame or two later, when the GPU has it, instead of the game waiting on
 * the GPU (readRenderTargetPixels). Portraits are drawn ahead of when they're shown (Game.preparePortraits).
 */
export function renderPortrait(renderer: WebGLRenderer, character: Object3D, turn: number): HTMLCanvasElement {
  const scene = portraitStage();
  const camera = portraitCamera();

  // Onto the stage for this draw: where it stood, how it faced, whether it showed, and its place among its parent's
  // children, all put back after.
  const parent = character.parent;
  const place = parent ? parent.children.indexOf(character) : -1;
  const position = character.position.clone();
  const rotation = character.rotation.clone();
  const visible = character.visible;
  character.position.set(0, 0, 0);
  // The model faces -Z at rest; turn it round to face the camera.
  character.rotation.set(0, Math.PI + turn, 0);
  character.visible = true;
  scene.add(character);

  const target = new WebGLRenderTarget(WIDTH, HEIGHT);
  const previousColor = renderer.getClearColor(new Color());
  const previousAlpha = renderer.getClearAlpha();
  const previousTarget = renderer.getRenderTarget();
  try {
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, camera);
  } finally {
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(previousColor, previousAlpha);
    scene.remove(character);
    character.position.copy(position);
    character.rotation.copy(rotation);
    character.visible = visible;
    if (parent) {
      parent.add(character);
      parent.children.splice(parent.children.indexOf(character), 1);
      parent.children.splice(place, 0, character);
    }
    character.updateMatrixWorld(true);
  }

  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const pixels = new Uint8Array(WIDTH * HEIGHT * 4);
  renderer
    .readRenderTargetPixelsAsync(target, 0, 0, WIDTH, HEIGHT, pixels)
    .then(() => ditherInto(canvas, pixels))
    .catch(() => {
      // The GPU couldn't hand it back in the background: read it the waiting way instead.
      renderer.readRenderTargetPixels(target, 0, 0, WIDTH, HEIGHT, pixels);
      ditherInto(canvas, pixels);
    })
    .finally(() => target.dispose());
  return canvas;
}

/**
 * Frees the bone textures a clone's skeletons made when drawn. The clone has skeletons of its own (SkeletonUtils), so
 * the character keeps theirs; left alone, every portrait would leave a dozen textures behind on the GPU.
 */
export function freeSkeletons(model: Object3D): void {
  model.traverse((object) => {
    if ((object as SkinnedMesh).isSkinnedMesh) (object as SkinnedMesh).skeleton.dispose();
  });
}

/**
 * Renders a piece of furniture (or any prop) as a small catalogue picture: seen from above and to the front, the
 * way the room's camera sees it, lit warm, on a clear background. Returned as a data URL to use in an <img>.
 */
export function renderThumbnail(renderer: WebGLRenderer, object: Object3D, size: number): string {
  const scene = new Scene();
  scene.add(new AmbientLight(0x8a8090, 1.1));
  scene.add(new HemisphereLight(0xd8d0e0, 0x3a2414, 0.9));
  const key = new DirectionalLight(0xffd8a8, 2.4);
  key.position.set(-2, 4, 3);
  scene.add(key);
  scene.add(object);

  const bounds = new Box3().setFromObject(object);
  const sphere = bounds.getBoundingSphere(new Sphere());
  const camera = new PerspectiveCamera(30, 1, 0.05, 50);
  const distance = sphere.radius / Math.sin(MathUtils.degToRad(15)) * 1.02;
  const view = new Vector3(0.55, 0.75, 1).normalize();
  camera.position.copy(sphere.center).addScaledVector(view, distance);
  camera.lookAt(sphere.center);

  const target = new WebGLRenderTarget(size, size);
  const previousColor = renderer.getClearColor(new Color());
  const previousAlpha = renderer.getClearAlpha();
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(scene, camera);
  const pixels = new Uint8Array(size * size * 4);
  renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);
  renderer.setRenderTarget(null);
  renderer.setClearColor(previousColor, previousAlpha);
  target.dispose();
  scene.remove(object);
  return ditheredCanvas(pixels, size, size).toDataURL();
}

/** Render targets hold linear colour: convert to sRGB and dither down to 5 bits, flipping rows to top-down. */
function ditheredCanvas(pixels: Uint8Array, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  ditherInto(canvas, pixels);
  return canvas;
}

/** Paints a GPU read-back (bottom row first) into `canvas`, at its size, dithered to the game's colours. */
function ditherInto(canvas: HTMLCanvasElement, pixels: Uint8Array): void {
  const { width, height } = canvas;
  const ctx = canvas.getContext("2d")!;
  const image = ctx.createImageData(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = ((height - 1 - y) * width + x) * 4;
      const to = (y * width + x) * 4;
      const alpha = pixels[from + 3];
      if (alpha < 128) continue;
      const threshold = (BAYER4[(x & 3) + ((y & 3) << 2)] / 16 - 0.46875) / LEVELS;
      for (let c = 0; c < 3; c++) {
        const srgb = linearToSrgb(pixels[from + c] / 255);
        image.data[to + c] = Math.round(Math.min(1, Math.max(0, Math.round((srgb + threshold) * LEVELS) / LEVELS)) * 255);
      }
      image.data[to + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  // Painted: whoever copies from it (the status card's face) can now (statuscard.ts).
  canvas.dataset.painted = "1";
}

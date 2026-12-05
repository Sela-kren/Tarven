/**
 * The scenes played live in the room (src/game/livescene.ts, LIVE_PLAN.md S0), drawn off screen: her and a man on
 * their real models, dressed as they are in the room, posed by the staged pose layer (Body.setStaged) at the spot
 * stagespot.ts finds in the taproom (world.glb's own furniture), and seen from the orbit camera's opening view
 * (LiveScene.orbitFocus), kept out of the room the way viewmode.ts keeps it (its CameraCollider and wall clearance).
 * Writes PNGs to LIVE_OUT (default tools/posepreview/out/livescene). SCENES picks which (comma separated; default a
 * standing few, ALL "1" for every one); HER "x,z,facing" stands her somewhere else first; MAN_SCALE overrides the men's
 * size in the scene (SCENE_MAN_SCALE by default).
 * Run: ONLY=tools/posepreview/livescene.preview.ts npx vitest run --config tools/posepreview/vitest.config.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { test } from "vitest";
import { Box3, Matrix4, Mesh, Object3D, PerspectiveCamera, SkinnedMesh, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { Dresser, newLook, startLook } from "../../src/game/appearance";
import { CameraCollider } from "../../src/game/camcollide";
import type { Rect } from "../../src/game/collision";
import { Walker } from "../../src/game/guests";
import { BAR } from "../../src/game/house";
import { BED_TOP, LiveScene, type LiveCastMember } from "../../src/game/livescene";
import { Body, Sibling } from "../../src/game/player";
import { SCENE_JOINS, SCENE_MAN_SCALE, SCENE_POSE_LIST, SCENE_POSES, type ScenePoseName } from "../../src/game/sexpose";
import { findStageSpot, stageNeeds, type StageKind, type StageRoom } from "../../src/game/stagespot";
import { clearOrbitYaw } from "../../src/game/viewmode";
import { colourOf, stripImages } from "./raster";

const W = Number(process.env.PREVIEW_W ?? 640);
const H = Number(process.env.PREVIEW_H ?? 400);
const FOV = 55;
const NEAR = 0.08;

/** The room in plain colours by what it is; the bodies as the other previews colour them. */
function roomColour(mesh: Object3D): [number, number, number] {
  const n = `${mesh.name} ${mesh.parent?.name ?? ""}`;
  if (/Table|Chair|Stool|Bench|Bar|Counter/i.test(n)) return [0.55, 0.36, 0.22];
  if (/Floor|Rug/i.test(n)) return [0.42, 0.34, 0.28];
  if (/Ceiling|Beam/i.test(n)) return [0.3, 0.26, 0.22];
  return [0.7, 0.66, 0.58];
}

/** Fills a model's triangles into the picture, nearest wins; triangles reaching behind the camera are left out. */
function drawInto(model: Object3D, colour: (mesh: Object3D) => [number, number, number] | null, camera: PerspectiveCamera, rgba: Uint8Array, depth: Float32Array): void {
  model.updateMatrixWorld(true);
  const view = camera.matrixWorldInverse;
  const proj = camera.projectionMatrix;
  const light = new Vector3(-0.4, 0.8, 0.5).normalize();
  const v = new Vector3();
  const toView = new Matrix4();
  model.traverse((o) => {
    if (!(o instanceof Mesh) || !o.visible) return;
    let hidden = false;
    for (let p: Object3D | null = o; p; p = p.parent) if (!p.visible) hidden = true;
    if (hidden) return;
    const c = colour(o);
    if (!c) return;
    toView.multiplyMatrices(view, o.matrixWorld);
    const pos = o.geometry.attributes.position;
    const world: Vector3[] = [];
    const cam: Vector3[] = [];
    for (let i = 0; i < pos.count; i++) {
      if (o instanceof SkinnedMesh) o.getVertexPosition(i, v);
      else v.fromBufferAttribute(pos, i);
      world.push(v.clone().applyMatrix4(o.matrixWorld));
      cam.push(v.clone().applyMatrix4(toView));
    }
    const screen = cam.map((p) => {
      const s = p.clone().applyMatrix4(proj);
      return [((s.x + 1) / 2) * W, ((1 - s.y) / 2) * H, -p.z] as const;
    });
    const index = o.geometry.index;
    const count = index ? index.count : pos.count;
    const ab = new Vector3();
    const ac = new Vector3();
    for (let t = 0; t < count; t += 3) {
      const ia = index ? index.getX(t) : t;
      const ib = index ? index.getX(t + 1) : t + 1;
      const ic = index ? index.getX(t + 2) : t + 2;
      if (screen[ia][2] < NEAR || screen[ib][2] < NEAR || screen[ic][2] < NEAR) continue;
      ab.subVectors(world[ib], world[ia]);
      ac.subVectors(world[ic], world[ia]);
      const n = ab.cross(ac).normalize();
      if (n.dot(camera.position.clone().sub(world[ia])) < 0) n.negate();
      const shade = 0.4 + 0.6 * Math.max(0, n.dot(light));
      const [a, b, cc] = [screen[ia], screen[ib], screen[ic]];
      const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], cc[0])));
      const maxX = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], cc[0])));
      const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], cc[1])));
      const maxY = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], cc[1])));
      if (maxX < minX || maxY < minY) continue;
      const area = (b[0] - a[0]) * (cc[1] - a[1]) - (b[1] - a[1]) * (cc[0] - a[0]);
      if (Math.abs(area) < 1e-9) continue;
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const px = x + 0.5;
          const py = y + 0.5;
          const w0 = ((b[0] - px) * (cc[1] - py) - (b[1] - py) * (cc[0] - px)) / area;
          const w1 = ((cc[0] - px) * (a[1] - py) - (cc[1] - py) * (a[0] - px)) / area;
          const w2 = 1 - w0 - w1;
          if (w0 < 0 || w1 < 0 || w2 < 0) continue;
          // Depth by the view distance, interpolated in screen space (near enough for a check picture).
          const z = w0 * a[2] + w1 * b[2] + w2 * cc[2];
          const k = y * W + x;
          if (z >= depth[k]) continue;
          depth[k] = z;
          rgba[k * 4] = c[0] * shade * 255;
          rgba[k * 4 + 1] = c[1] * shade * 255;
          rgba[k * 4 + 2] = c[2] * shade * 255;
          rgba[k * 4 + 3] = 255;
        }
      }
    }
  });
}

/** A PNG of RGBA pixels. */
function png(rgba: Uint8Array): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length, 0);
    head.write(type, 4, "ascii");
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(crc(Buffer.concat([head.subarray(4), data])), 0);
    return Buffer.concat([head, data, tail]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((W * 4 + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * W * 4, W * 4).copy(raw, y * (W * 4 + 1) + 1);
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

async function loadGlb(file: string, merge: boolean): Promise<Object3D> {
  const gltf = await new GLTFLoader().parseAsync(stripImages(readFileSync(join("public", "models", file)), join("public", "models"), merge), "");
  return gltf.scene;
}

const debugNotes: string[] = [];

/** The orbit camera's opening view, kept out of the room as viewmode.ts keeps it (roomAlong, without the ceiling). */
function orbitCamera(center: Vector3, wantYaw: number, pitch: number, radius: number, floor: number, collider: CameraCollider): PerspectiveCamera {
  const camera = new PerspectiveCamera(FOV, W / H, NEAR, 40);
  const reachAt = (yaw: number) => {
    const back = new Vector3(Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    let reach = Math.min(radius, collider.clearance(center, back, radius + 0.2, 0.0001) - 0.2);
    if (back.y < 0) reach = Math.min(reach, (center.y - floor - 0.25) / -back.y);
    return reach;
  };
  if (process.env.DEBUG_REACH) debugNotes.push(`center ${center.toArray().map((n) => n.toFixed(2))} pitch ${pitch.toFixed(2)} reach by yaw: ${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => reachAt(wantYaw + (i * Math.PI) / 4).toFixed(2)).join(" ")}`);
  const yaw = clearOrbitYaw(wantYaw, Math.min(radius, 1.6), reachAt);
  const back = new Vector3(Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  const reach = reachAt(yaw);
  camera.position.copy(center).addScaledVector(back, Math.max(0.15, reach));
  camera.lookAt(center);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return camera;
}

test("render the live scenes in the taproom", async () => {
  const out = process.env.LIVE_OUT ?? join("tools", "posepreview", "out", "livescene");
  const notes: string[] = [];
  mkdirSync(out, { recursive: true });
  const room = await loadGlb("world.glb", false);
  room.updateMatrixWorld(true);
  // The room as the game sees it: its colliders (Blender's "collide" marks), its tables, the bar, her bed.
  const colliders: Rect[] = [];
  const tables: StageRoom["tables"][number][] = [];
  let bed: StageRoom["bed"] = null;
  room.traverse((o) => {
    if (o.userData.collide) {
      const box = new Box3().setFromObject(o);
      const rect = { minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z };
      colliders.push(rect);
      if (/^Table_/.test(o.name)) tables.push({ name: o.name, rect, top: box.max.y });
    }
    if (o.name === "Bed") {
      const box = new Box3().setFromObject(o);
      bed = { rect: { minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z }, top: BED_TOP };
      notes.push(`bed box ${box.min.toArray().map((n) => n.toFixed(2))} .. ${box.max.toArray().map((n) => n.toFixed(2))}`);
    }
  });
  for (const t of tables) notes.push(`table ${t.name}: x ${t.rect.minX.toFixed(2)}..${t.rect.maxX.toFixed(2)} z ${t.rect.minZ.toFixed(2)}..${t.rect.maxZ.toFixed(2)} top ${t.top.toFixed(3)}`);
  const stageRoom: StageRoom = { colliders, tables, bar: { rect: BAR, front: { x: 0, z: 1 }, top: 1.1 }, bed };
  const collider = new CameraCollider();
  collider.use(room, Infinity);

  const herModel = await loadGlb("female.glb", true);
  const herRoot = herModel.getObjectByName("Female")!;
  new Dresser(herRoot, "Female").apply(startLook("Female"));
  notes.push(`her root: scale ${herRoot.scale.y.toFixed(3)} turn ${herRoot.rotation.y.toFixed(3)} position ${herRoot.position.toArray()}`);
  const [hx, hz, hf] = (process.env.HER ?? "0,1.2,0").split(",").map(Number);
  const her = new Sibling(herModel, "Female", new Vector3(hx, 0, hz));
  her.face(hf);
  const manScale = Number(process.env.MAN_SCALE ?? SCENE_MAN_SCALE);

  const names = (process.env.ALL === "1" ? SCENE_POSE_LIST : (process.env.SCENES ?? "kiss,caress,tease,strip").split(",")) as ScenePoseName[];
  const men: Walker[] = [];
  const makeMan = async () => {
    const model = await loadGlb("male.glb", false);
    const root = model.getObjectByName("Male")!;
    new Dresser(root, "Male").apply(newLook());
    const walker = new Walker(new Body(model, "Male"));
    if (men.length === 0) notes.push(`his root: scale ${root.scale.y.toFixed(3)} turn ${root.rotation.y.toFixed(3)}`);
    men.push(walker);
    return walker;
  };
  const report: string[] = [];
  for (const name of names) {
    const pose = SCENE_POSES[name];
    const kind: StageKind = pose.table ? "table" : pose.props?.some((p) => p.kind === "wall" || p.kind === "post") ? "wall" : "floor";
    her.position.set(hx, 0, hz);
    her.face(hf);
    const spot = { x: hx, z: hz, facing: hf };
    const needs = stageNeeds(pose, process.env.JOINS === "1" ? SCENE_JOINS[name] : []);
    const anchor = findStageSpot(kind, spot, stageRoom, needs) ?? findStageSpot("floor", spot, stageRoom, needs);
    if (!anchor) {
      report.push(`${name}: no spot`);
      continue;
    }
    const joins = process.env.JOINS === "1" ? (SCENE_JOINS[name] ?? []).length : 0;
    while (men.length < 1 + joins) await makeMan();
    const cast: LiveCastMember[] = [
      {
        role: "her", slot: null, name: "Female", root: her.root, body: herRoot, guestId: null, from: { x: hx, y: 0, z: hz, heading: hf },
        stage: (s) => her.setStaged(s), standAt: (x, y, z, yaw) => (her.position.set(x, y, z), her.face(yaw)), tick: (dt) => her.rest(dt),
      },
      ...men.slice(0, 1 + joins).map((walker, i): LiveCastMember => ({
        role: i === 0 ? "lead" : "join", slot: i === 0 ? null : i - 1, name: "Male", root: walker.group, body: walker.body.root, guestId: null,
        stage: (s) => walker.body.setStaged(s), standAt: (x, y, z, yaw) => walker.standAt(x, y, z, yaw), tick: (dt) => walker.settle(dt),
      })),
    ];
    const live = new LiveScene(kind, anchor, name, cast, manScale);
    // Warmed up into the pose (WARM seconds), its rhythm going (scenerhythm.ts) at PACE (0 to 1); FRAMES pictures of
    // it FRAME_DT seconds apart, to see the stroke move.
    if (process.env.PACE) live.setPace(Number(process.env.PACE));
    for (let i = 0; i < Number(process.env.WARM ?? 1.33) * 60; i++) live.update(1 / 60);
    const focus = live.orbitFocus(FOV, W / H);
    const frames = Number(process.env.FRAMES ?? 1);
    for (let frame = 0; frame < frames; frame++) {
    if (frame > 0) for (let i = 0; i < Number(process.env.FRAME_DT ?? 0.1) * 60; i++) live.update(1 / 60);
    const yawAdd = Number(process.env.YAW_ADD ?? 0);
    const camera = orbitCamera(focus.center, focus.yaw + yawAdd, focus.pitch, focus.radius, focus.floor, collider);
    const rgba = new Uint8Array(W * H * 4);
    for (let i = 0; i < W * H; i++) rgba.set([40, 40, 48, 255], i * 4);
    const depth = new Float32Array(W * H).fill(Infinity);
    drawInto(room, roomColour, camera, rgba, depth);
    drawInto(her.root, (m) => colourOf(m, "Female"), camera, rgba, depth);
    // His clothes in green, so the two of them tell apart.
    const his = (m: Object3D): [number, number, number] | null => {
      const c = colourOf(m, "Male");
      return c && c[2] > 0.6 && c[0] < 0.35 ? [0.25, 0.5, 0.3] : c;
    };
    for (const walker of men.slice(0, 1 + joins)) drawInto(walker.group, his, camera, rgba, depth);
    const file = join(out, `live_${name}${process.env.TAG ?? ""}${frames > 1 ? `_f${frame}` : ""}.png`);
    writeFileSync(file, png(rgba));
    if (frame < frames - 1) continue;
    // Where her lowest point and his are (a body through the floor or the table shows here), and the spot.
    // Her skin (or his clothes) and, apart, the shoes: a shoe's heel through the floor kneeling is the shoes', not the pose's.
    const lowest = (root: Object3D, name: string, shoes = false) => {
      root.updateMatrixWorld(true);
      let low = Infinity;
      const v = new Vector3();
      root.traverseVisible((o) => {
        if (!(o instanceof Mesh) || !colourOf(o, name)) return;
        let shoe = false;
        for (let p: Object3D | null = o; p; p = p.parent) if (/Shoes/.test(p.name)) shoe = true;
        if (shoe !== shoes) return;
        const pos = o.geometry.attributes.position;
        for (let i = 0; i < pos.count; i += 2) {
          if (o instanceof SkinnedMesh) o.getVertexPosition(i, v);
          else v.fromBufferAttribute(pos, i);
          low = Math.min(low, v.applyMatrix4(o.matrixWorld).y);
        }
      });
      return low;
    };
    report.push(`${name}: ${anchor.kind}${anchor.at ? ` at ${anchor.at}` : ""} (${anchor.x.toFixed(2)}, ${anchor.z.toFixed(2)}) yaw ${anchor.yaw.toFixed(2)}; her lowest ${lowest(her.root, "Female").toFixed(3)} (shoes ${lowest(her.root, "Female", true).toFixed(3)}), his ${lowest(men[0].group, "Male").toFixed(3)} (shoes ${lowest(men[0].group, "Male", true).toFixed(3)}); camera r ${focus.radius.toFixed(2)} -> ${camera.position.distanceTo(focus.center).toFixed(2)} -> ${file}`);
    }
    live.release();
    for (const member of cast) member.tick?.(0);
  }
  writeFileSync(join(out, `report${process.env.TAG ?? ""}.txt`), [...notes, ...report, ...debugNotes].join("\n"));
});

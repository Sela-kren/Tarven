/**
 * Her phone (selfie.ts, phonecam.ts) on the real model, off screen, without a browser: for each selfie angle (front,
 * over the shoulder, from above, from low) and the rear camera, her holding the phone out in a photo pose, drawn twice:
 * from the side of the room (is the arm right, is her head on the phone?) and through the phone's own camera (does the
 * shot frame her?). Each picture's framing score (phoneshot.ts) is printed. Pictures are written as PNG to PHONE_OUT
 * (default tools/posepreview/out/phone).
 *
 * POSE picks the photo pose (stew, pour, mirror, bar, candle, apron; default each angle's own).
 * Run: ONLY=tools/posepreview/phone.preview.ts npx vitest run --config tools/posepreview/vitest.config.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { test } from "vitest";
import { Mesh, PerspectiveCamera, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { Sibling } from "../../src/game/player";
import { applySelfie, armForShot, eyesPoint, lensPoint, putBackArm, SELFIE_FOV, SELFIE_NEAR, selfieRig, selfieView, type SelfiePose } from "../../src/game/selfie";
import { framingScore, type FramePoint } from "../../src/game/phoneshot";
import { colourOf, draw, H, stripImages, W } from "./raster";
import type { ShootAngle } from "../../src/game/feedstar";

/** A PNG from raw RGBA. */
function png(rgba: Uint8Array, w: number, h: number): Buffer {
  const table = new Int32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c;
  });
  const crc = (buf: Buffer) => {
    let c = -1;
    for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const rows = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    rows[y * (w * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(rows, y * (w * 4 + 1) + 1);
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

const POSE_FOR: Record<ShootAngle | "rear", SelfiePose> = { front: "mirror", shoulder: "candle", above: "bar", low: "apron", rear: "stew" };

test("render her phone shots", async () => {
  const name = "Female";
  const out = process.env.PHONE_OUT ?? join("tools", "posepreview", "out", "phone");
  mkdirSync(out, { recursive: true });
  const source = stripImages(readFileSync(join(process.env.MODELS ?? join("public", "models"), "female.glb")));
  const project = (p: Vector3, cam: PerspectiveCamera): FramePoint => {
    const v = p.clone().project(cam);
    return { x: v.x, y: v.y, front: v.z < 1 && v.z > -1 };
  };
  for (const angle of ["front", "shoulder", "above", "low", "rear"] as const) {
    const gltf = await new GLTFLoader().parseAsync(source.slice(0), "");
    gltf.scene.traverse((o) => {
      if (o instanceof Mesh) o.visible = colourOf(o, name) !== null;
    });
    const her = new Sibling(gltf.scene, name, new Vector3());
    const rig = selfieRig(her.root, name)!;
    const pose = (process.env.POSE as SelfiePose | undefined) ?? POSE_FOR[angle];
    her.setOverlay(() =>
      applySelfie(rig, {
        grip: angle === "rear" ? "rear" : "selfie",
        angle: angle === "rear" ? "front" : angle,
        heading: her.facing,
        arm: 1,
        lookWeight: 1,
        pose,
        posed: 1,
        turnAway: angle === "shoulder" ? 1 : 0,
      }),
    );
    // A few frames, so her head's on the lens where her arm left it.
    for (let i = 0; i < 3; i++) her.rest(1 / 60);
    her.root.updateMatrixWorld(true);
    const palm = new Vector3();
    const target = new Vector3();
    const phone = new PerspectiveCamera(SELFIE_FOV, W / H, angle === "rear" ? 0.06 : SELFIE_NEAR, 30);
    if (angle === "rear") {
      phone.position.copy(lensPoint(rig, -1, palm));
      phone.lookAt(palm.x, palm.y - 0.5, palm.z - 1);
    } else {
      selfieView(rig, angle, palm, target);
      phone.position.copy(palm);
      phone.lookAt(target);
    }
    phone.updateMatrixWorld(true);
    const eyes = eyesPoint(rig, new Vector3());
    const chest = rig.bones.torso!.getWorldPosition(new Vector3()).setY(eyes.y - 0.3);
    const score = framingScore({ eyes: project(eyes, phone), chest: project(chest, phone), blocked: false });
    console.log(`${angle} (${pose}): lens at ${palm.toArray().map((n) => n.toFixed(2)).join(", ")}, framing ${score}`);
    // Through the phone (with her phone arm swung out of its shot, as the game draws it), then from the room.
    const held = angle === "rear" ? null : armForShot(rig, her.facing, angle);
    her.root.updateMatrixWorld(true);
    const picture = draw(her.root, name, phone);
    putBackArm(rig, held);
    her.root.updateMatrixWorld(true);
    writeFileSync(join(out, `${angle}_phone.png`), png(picture, W, H));
    // From her right side, and from in front and to her right, her upper half filling the picture.
    const views: [string, [number, number, number]][] = [["side", [2.4, 1.35, -0.25]], ["front", [1.1, 1.45, -2.2]]];
    for (const [label, at] of views) {
      const cam = new PerspectiveCamera(30, W / H, 0.05, 40);
      cam.position.set(...at);
      cam.lookAt(0, 1.2, -0.2);
      cam.updateMatrixWorld(true);
      const rgba = draw(her.root, name, cam);
      // The lens, as a red cross.
      const v = palm.clone().project(cam);
      const px = Math.round(((v.x + 1) / 2) * W);
      const py = Math.round(((1 - v.y) / 2) * H);
      for (let d = -6; d <= 6; d++) {
        for (const [x, y] of [[px + d, py], [px, py + d]]) if (x >= 0 && x < W && y >= 0 && y < H) rgba.set([255, 40, 40, 255], (y * W + x) * 4);
      }
      writeFileSync(join(out, `${angle}_${label}.png`), png(rgba, W, H));
    }
  }
});

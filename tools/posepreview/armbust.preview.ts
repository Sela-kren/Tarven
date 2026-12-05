/**
 * How far her arms go into her bust through the run and sprint, on her body dressed as the game shows her (Dresser,
 * the look at a cup size, her build's arm spread set by refreshRest): for each of 16 pictures of a cycle, how many
 * forearm and hand points lie under her skin round her chest, and the deepest, in centimetres. A point is under the
 * skin when it's behind the nearest chest point's surface (against its normal). For checking that a gait doesn't swing
 * her arms through her breasts (2026-12-04: the sprint's did, at every cup from F up).
 * CUPS (default F,J), GAITS (run,sprint), GAIT= overrides as in gait.preview.ts; writes one line per cup and gait to
 * ARMBUST_OUT (default tools/posepreview/out/armbust.txt).
 * Run: ONLY=tools/posepreview/armbust.preview.ts npx vitest run --config tools/posepreview/vitest.config.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "vitest";
import { type Bone, BufferAttribute, type SkinnedMesh, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { CUPS, Dresser, newLook, stopValue } from "../../src/game/appearance";
import { softHeft } from "../../src/game/heft";
import { Body, FEMALE_WALK_STYLE } from "../../src/game/player";
import { stripImages } from "./raster";

const NAME = "Female";
const ARM = /_(ForeArm|Hand(Fingers|Tips|Thumb)?)_[LR]$/;
const ANY_ARM = /_(UpperArm|ForeArm|Hand(Fingers|Tips|Thumb)?)_[LR]$/;
/** How far round her bust the chest is searched, and the depth under the skin that counts as through it. */
const NEAR_BUST = 0.32;
const THROUGH = 0.005;

test("measure her arms against her bust, dressed", async () => {
  const file = readFileSync(join(process.env.MODELS ?? join("public", "models"), "female.glb"));
  const lines: string[] = [];
  for (const cup of (process.env.CUPS ?? "F,J").split(",")) {
    const gltf = await new GLTFLoader().parseAsync(stripImages(file), "");
    const model = gltf.scene;
    const root = model.getObjectByName(NAME) ?? model;
    const look = newLook();
    look.outfit = process.env.OUTFIT_ID ?? "tee";
    look.sliders.bust = stopValue(CUPS, CUPS.labels.indexOf(cup));
    const body = new Body(model, NAME);
    body.setWalkStyle(Number(process.env.STYLE ?? FEMALE_WALK_STYLE));
    const dresser = new Dresser(root, NAME);
    dresser.apply(look);
    model.updateMatrixWorld(true);
    body.refreshRest(dresser.legSize(), dresser.armSpread(), dresser.posture(), softHeft(look.sliders));
    for (const pair of process.env.GAIT?.split(",").filter(Boolean) ?? []) {
      const [path, value] = pair.split("=");
      const [which, key] = path.split(".") as ["walk" | "run" | "sprint", string];
      body.gait = { ...body.gait, [which]: { ...body.gait[which], [key]: Number(value) } };
    }
    // Her skin: the biggest of the skinned meshes under her body's node.
    const parts: SkinnedMesh[] = [];
    model.getObjectByName(`${NAME}_Body`)!.traverse((o) => {
      if ((o as SkinnedMesh).isSkinnedMesh) parts.push(o as SkinnedMesh);
    });
    const skin = parts.reduce((a, b) => (a.geometry.attributes.position.count >= b.geometry.attributes.position.count ? a : b));
    const { skinIndex, skinWeight, position } = skin.geometry.attributes;
    const bones = skin.skeleton.bones as Bone[];
    const owner = (i: number) => {
      let best = 0;
      for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, best)) best = k;
      return bones[skinIndex.getComponent(i, best)]?.name ?? "";
    };
    const arm: number[] = [];
    const notArm: number[] = [];
    for (let i = 0; i < position.count; i++) {
      const bone = owner(i);
      if (ARM.test(bone)) {
        if (i % 3 === 0) arm.push(i);
      } else if (!ANY_ARM.test(bone)) notArm.push(i);
    }
    const posedGeometry = skin.geometry.clone();
    const posed = new Float32Array(position.count * 3);
    posedGeometry.setAttribute("position", new BufferAttribute(posed, 3));
    const bustBone = model.getObjectByName(`${NAME}_Bust`)!;
    const v = new Vector3();
    for (const gait of (process.env.GAITS ?? "run,sprint").split(",")) {
      const sprinting = gait === "sprint" ? 1 : 0;
      const frames = 16;
      let total = 0;
      let deepest = 0;
      const each: string[] = [];
      for (let f = 0; f < frames; f++) {
        body.advance(1 / 60);
        body.pose((f / frames) * Math.PI * 2, 1, 0, 0, 1, sprinting);
        model.updateMatrixWorld(true);
        for (let i = 0; i < position.count; i++) {
          skin.getVertexPosition(i, v).applyMatrix4(skin.matrixWorld);
          posed[i * 3] = v.x;
          posed[i * 3 + 1] = v.y;
          posed[i * 3 + 2] = v.z;
        }
        posedGeometry.computeVertexNormals();
        const normal = posedGeometry.attributes.normal;
        const bust = bustBone.getWorldPosition(new Vector3());
        const near = (i: number) => Math.hypot(posed[i * 3] - bust.x, posed[i * 3 + 1] - bust.y, posed[i * 3 + 2] - bust.z) < NEAR_BUST;
        const chest = notArm.filter(near);
        let count = 0;
        let worst = 0;
        for (const a of arm) {
          if (!near(a)) continue;
          const ax = posed[a * 3], ay = posed[a * 3 + 1], az = posed[a * 3 + 2];
          let best = -1;
          let bestD = Infinity;
          for (const c of chest) {
            const d = (posed[c * 3] - ax) ** 2 + (posed[c * 3 + 1] - ay) ** 2 + (posed[c * 3 + 2] - az) ** 2;
            if (d < bestD) {
              bestD = d;
              best = c;
            }
          }
          if (best < 0) continue;
          const depth =
            -((ax - posed[best * 3]) * normal.getX(best) + (ay - posed[best * 3 + 1]) * normal.getY(best) + (az - posed[best * 3 + 2]) * normal.getZ(best));
          if (depth > THROUGH && Math.sqrt(bestD) < 0.06) {
            count++;
            worst = Math.max(worst, depth);
          }
        }
        total += count;
        deepest = Math.max(deepest, worst);
        each.push(`${f}:${count}/${(worst * 100).toFixed(1)}`);
      }
      lines.push(`ARMBUST cup ${cup} ${gait}: ${total} arm points through her chest, deepest ${(deepest * 100).toFixed(1)} cm | ${each.join(" ")}`);
    }
  }
  const out = process.env.ARMBUST_OUT ?? join("tools", "posepreview", "out", "armbust.txt");
  mkdirSync(dirname(out), { recursive: true });
  const newline = String.fromCharCode(10);
  writeFileSync(out, lines.join(newline) + newline);
}, 600_000);

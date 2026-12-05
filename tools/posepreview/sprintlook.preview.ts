/**
 * Her run and sprint as the game shows her: dressed by the Dresser in a look (the tee by default) at a cup size, her
 * build's arm spread and posture set as the game sets them (refreshRest), so her arms swing past her reshaped bust as
 * they do in play. The plain gait preview poses her base mesh, whose bust is much smaller, and missed her arms
 * swinging into it (2026-12-04). Writes raw RGBA and an index JSON to POSE_OUT (default tools/posepreview/out/
 * sprintlook). CUPS picks the sizes (default F,J), VIEWS the views (side,front,quarter), GAITS (run,sprint), FRAMES
 * per cycle (8), GAIT= overrides as in gait.preview.ts, TAG a prefix. Run with OUTFIT=Tee to see the tee.
 * Run: ONLY=tools/posepreview/sprintlook.preview.ts OUTFIT=Tee npx vitest run --config tools/posepreview/vitest.config.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "vitest";
import { Mesh, PerspectiveCamera } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { CUPS, Dresser, newLook, stopValue } from "../../src/game/appearance";
import { softHeft } from "../../src/game/heft";
import { Body, FEMALE_WALK_STYLE } from "../../src/game/player";
import { colourOf, draw, H, stripImages, W } from "./raster";

const NAME = "Female";

test("render her run and sprint dressed, at her bust size", async () => {
  const out = process.env.POSE_OUT ?? join("tools", "posepreview", "out", "sprintlook");
  mkdirSync(out, { recursive: true });
  const tag = process.env.TAG ?? "";
  const frames = Number(process.env.FRAMES ?? 8);
  const file = readFileSync(join(process.env.MODELS ?? join("public", "models"), "female.glb"));
  const index: { cup: string; gait: string; view: string; frame: number; file: string }[] = [];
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
    model.traverse((o) => {
      if (o instanceof Mesh) o.visible = o.visible && colourOf(o, NAME) !== null;
    });
    for (const gait of (process.env.GAITS ?? "run,sprint").split(",")) {
      const sprinting = gait === "sprint" ? 1 : 0;
      for (let i = 0; i < frames; i++) {
        body.advance(1 / 60);
        body.pose((i / frames) * Math.PI * 2, 1, 0, 0, 1, sprinting);
        model.updateMatrixWorld(true);
        for (const view of (process.env.VIEWS ?? "side,front,quarter").split(",")) {
          // She faces -Z; the camera looks at her chest from 2.4 m.
          const camera = new PerspectiveCamera(30, W / H, 0.05, 30);
          if (view === "front") camera.position.set(0, 1.2, -2.4);
          else if (view === "quarter") camera.position.set(-1.7, 1.2, -1.7);
          else camera.position.set(-2.4, 1.2, 0);
          camera.lookAt(0, 1.0, 0);
          camera.updateProjectionMatrix();
          const name = `${tag}${cup}_${gait}_${view}_${i}.rgba`;
          writeFileSync(join(out, name), draw(model, NAME, camera));
          index.push({ cup, gait, view, frame: i, file: name });
        }
      }
    }
  }
  writeFileSync(join(out, `${tag}index.json`), JSON.stringify({ w: W, h: H, items: index }));
});

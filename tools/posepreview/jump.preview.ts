/**
 * Her jump as the game plays it (Sibling.jump, jump.ts), seen from her side, in a strip of FRAMES pictures (default 14)
 * from just before the press to just after she's back in her gait: from standing, from a run and from a sprint (the
 * sprint started as in the game, by tapping Shift twice while running). The camera keeps level with her as she goes,
 * and the floor sits above the bottom of the picture so a foot through it would show.
 * Writes raw RGBA to POSE_OUT (default tools/posepreview/out/jump) with an index JSON (the floor line's row, each
 * picture's phase), and prints, for each jump, the biggest frame-to-frame jumps in her hips' height and her limbs'
 * angles at 60 frames a second (a pop between phases shows up there) and how far below the floor any of her goes.
 * Run: ONLY=tools/posepreview/jump.preview.ts BARE=1 npx vitest run --config tools/posepreview/vitest.config.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "vitest";
import { Mesh, Object3D, PerspectiveCamera, SkinnedMesh, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { Input } from "../../src/game/input";
import { Sibling } from "../../src/game/player";
import { colourOf, draw, H, stripImages, W } from "./raster";

const DT = 1 / 60;

/** Keys held, as the game's Input reports them. */
function keys(): Input & { up: boolean; run: boolean } {
  return { left: false, right: false, up: false, down: false, run: false } as unknown as Input & { up: boolean; run: boolean };
}

/** The lowest point of any part of her that's drawn, in the world. */
function lowest(root: Object3D, name: string): number {
  let low = Infinity;
  const v = new Vector3();
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!(o instanceof Mesh) || !o.visible || !colourOf(o, name)) return;
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 3) {
      if (o instanceof SkinnedMesh) o.getVertexPosition(i, v);
      else v.fromBufferAttribute(pos, i);
      v.applyMatrix4(o.matrixWorld);
      low = Math.min(low, v.y);
    }
  });
  return low;
}

test("render her jumps", async () => {
  const name = "Female";
  const out = process.env.POSE_OUT ?? join("tools", "posepreview", "out", "jump");
  mkdirSync(out, { recursive: true });
  const file = readFileSync(join(process.env.MODELS ?? join("public", "models"), "female.glb"));
  const source = stripImages(file);
  const frames = Number(process.env.FRAMES ?? 14);
  const tag = process.env.TAG ?? "";
  const camera = new PerspectiveCamera(28, W / H, 0.05, 40);
  const items: { gait: string; frame: number; file: string; label: string }[] = [];
  let floorRow = 0;

  for (const kind of ["stand", "run", "sprint"] as const) {
    const gltf = await new GLTFLoader().parseAsync(source.slice(0), "");
    gltf.scene.traverse((o) => {
      if (o instanceof Mesh) o.visible = colourOf(o, name) !== null;
    });
    const her = new Sibling(gltf.scene, name, new Vector3());
    const input = keys();
    const bones = ["Hips", "Thigh_L", "Thigh_R", "Shin_L", "Shin_R", "UpperArm_L", "UpperArm_R", "ForeArm_L", "ForeArm_R", "Torso"]
      .map((label) => her.root.getObjectByName(`${name}_${label}`)!);
    // Getting going: standing still a moment, or running (and for the sprint, Shift tapped twice) up to speed.
    const step = () => her.move(DT, input, [], 0);
    if (kind !== "stand") {
      input.up = true;
      input.run = true;
    }
    for (let i = 0; i < 90; i++) {
      if (kind === "sprint") input.run = !(i >= 10 && i < 16);
      step();
    }
    // The press, and on until she's well back in her gait; every frame kept, a strip of them drawn.
    type Sample = { t: number; phase: string; hipsY: number; angles: number[] };
    const samples: Sample[] = [];
    const picks: number[] = [];
    const lead = 6;
    const record = (t: number) => {
      her.root.updateMatrixWorld(true);
      samples.push({
        t,
        phase: her.jumping ? (her.airborne ? "air" : samples.some((s) => s.phase === "air") ? "land" : "crouch") : "gait",
        hipsY: bones[0].getWorldPosition(new Vector3()).y,
        angles: bones.slice(1).map((b) => b.rotation.x),
      });
    };
    for (let i = 0; i < lead; i++) {
      step();
      record((i - lead) * DT);
    }
    her.jump();
    let t = 0;
    let after = 0;
    while (after < 12) {
      step();
      t += DT;
      record(t);
      if (!her.jumping) after++;
    }
    for (let i = 0; i < frames; i++) picks.push(Math.round((i / (frames - 1)) * (samples.length - 1)));

    // Pops: the biggest change from one frame to the next, in her hips' height (mm) and any limb's angle (degrees).
    let hipPop = { by: 0, at: "" };
    let limbPop = { by: 0, at: "" };
    for (let i = 1; i < samples.length; i++) {
      const [a, b] = [samples[i - 1], samples[i]];
      // The gait's own steps aren't the jump's to answer for (a sprint's knees fold fast): only frames in the jump.
      if (a.phase === "gait" && b.phase === "gait") continue;
      const dy = Math.abs(b.hipsY - a.hipsY) * 1000;
      if (dy > hipPop.by) hipPop = { by: dy, at: `${a.phase}->${b.phase} t=${b.t.toFixed(3)}` };
      b.angles.forEach((angle, k) => {
        const d = (Math.abs(angle - a.angles[k]) * 180) / Math.PI;
        if (d > limbPop.by) limbPop = { by: d, at: `${bones[k + 1].name} ${a.phase}->${b.phase} t=${b.t.toFixed(3)}` };
      });
    }
    const top = Math.max(...samples.map((s) => s.hipsY)) - samples[0].hipsY;

    // Then the whole thing again on a fresh body, drawing as the picked frames come round, the camera level with her.
    let lowestSeen = Infinity;
    const lows: string[] = [];
    const gltf3 = await new GLTFLoader().parseAsync(source.slice(0), "");
    gltf3.scene.traverse((o) => {
      if (o instanceof Mesh) o.visible = colourOf(o, name) !== null;
    });
    const again = new Sibling(gltf3.scene, name, new Vector3());
    const input2 = keys();
    if (kind !== "stand") {
      input2.up = true;
      input2.run = true;
    }
    const step2 = () => again.move(DT, input2, [], 0);
    for (let i = 0; i < 90; i++) {
      if (kind === "sprint") input2.run = !(i >= 10 && i < 16);
      step2();
    }
    let n = 0;
    const shoot = (sampleIndex: number) => {
      const at = again.position;
      camera.position.set(at.x + 5.6, 1.05, at.z);
      camera.lookAt(at.x, 1.05, at.z);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      floorRow = Math.round(((1 - new Vector3(at.x, 0, at.z).project(camera).y) / 2) * H);
      const low = lowest(again.root, name);
      lowestSeen = Math.min(lowestSeen, low);
      lows.push(`${samples[sampleIndex].phase}:${Math.round(low * 1000)}`);
      const fileName = `${tag}${kind}_${n}.rgba`;
      writeFileSync(join(out, fileName), draw(again.root, name, camera));
      const s = samples[sampleIndex];
      items.push({ gait: kind, frame: n, file: fileName, label: `${s.phase} ${s.t.toFixed(2)}s` });
      n++;
    };
    let index = 0;
    for (let i = 0; i < lead; i++, index++) {
      step2();
      while (picks[n] === index) shoot(index);
    }
    again.jump();
    while (index < samples.length) {
      step2();
      while (picks[n] === index) shoot(index);
      index++;
    }
    console.log(
      `${kind}: apex +${(top * 1000).toFixed(0)} mm, in the air ${(samples.filter((s) => s.phase === "air").length * DT).toFixed(2)} s, ` +
      `biggest hip step ${hipPop.by.toFixed(1)} mm (${hipPop.at}), biggest limb step ${limbPop.by.toFixed(1)} deg (${limbPop.at}), ` +
      `lowest point drawn ${(lowestSeen * 1000).toFixed(0)} mm
  lowest by picture (mm): ${lows.join(" ")}`,
    );
  }
  writeFileSync(join(out, `${tag}index_side.json`), JSON.stringify({ w: W, h: H, floorRow, items }));
});

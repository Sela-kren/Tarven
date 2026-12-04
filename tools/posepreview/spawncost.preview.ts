/**
 * Times what a guest's arrival and a talk's portraits cost on the CPU (in Node, so without the GPU's part): cloning a
 * whole character (SkeletonUtils.clone, as makeGuestBody and renderPortrait do), dressing the clone (Dresser + apply),
 * and posing it. Writes to COST_OUT (default spawncost.txt).
 *   ONLY=tools/posepreview/spawncost.preview.ts npx vitest run --config tools/posepreview/vitest.config.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "vitest";
import type { Object3D } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import { applyPhysique, Dresser, dressColors, guestHairstyle, guestPersonColors, startLook } from "../../src/game/appearance";
import { guestMan } from "../../src/game/physique";
import { Body } from "../../src/game/player";
import { unpackModel } from "../../src/game/unpack";
import { stripImages } from "./raster";

async function load(name: string): Promise<Object3D> {
  const file = readFileSync(join("public", "models", `${name}.glb`));
  const gltf = await new GLTFLoader().parseAsync(stripImages(file), "");
  unpackModel(gltf.scene);
  return gltf.scene;
}

const time = (fn: () => unknown, runs = 3) => {
  const each: number[] = [];
  let out: unknown;
  for (let i = 0; i < runs; i++) {
    const t = performance.now();
    out = fn();
    each.push(performance.now() - t);
  }
  return { ms: each.map((v) => v.toFixed(1)).join(" / "), out };
};

test("spawn cost", async () => {
  const lines: string[] = [];
  for (const [name, body] of [["female", "Female"], ["male", "Male"]] as const) {
    const model = await load(name);
    let objects = 0;
    model.traverse(() => objects++);
    lines.push(`${name}: ${objects} objects`);
    const cloned = time(() => cloneSkinned(model));
    lines.push(`  clone the whole model: ${cloned.ms} ms`);
    if (body === "Female") continue;
    const fresh = cloneSkinned(model);
    const dressed = time(() => new Dresser(fresh, body), 1);
    lines.push(`  new Dresser (first, on a fresh clone): ${dressed.ms} ms`);
    const dresser = dressed.out as Dresser;
    lines.push(`  dresser.apply(start look): ${time(() => dresser.apply(startLook(body)), 2).ms} ms`);
    const posed = time(() => new Body(fresh, body), 1);
    lines.push(`  new Body: ${posed.ms} ms`);
  }
  // A guest as makeGuestBody makes one: clone, colours (and outfit and hairstyle), a man's physique, a Body.
  lines.push("guest bodies (makeGuestBody's steps):");
  for (const [name, body] of [["male", "Male"], ["female", "Female"]] as const) {
    const model = await load(name);
    for (const look of [1, 4, 7]) {
      const t0 = performance.now();
      const copy = cloneSkinned(model);
      const t1 = performance.now();
      const man = body === "Male" ? guestMan(look) : null;
      dressColors(copy, body, man ? man.colors : guestPersonColors(look), undefined, undefined, guestHairstyle(body, look));
      const t2 = performance.now();
      if (man) applyPhysique(copy, body, man.sliders);
      const t3 = performance.now();
      new Body(copy, body);
      const t4 = performance.now();
      lines.push(`  ${name} look ${look}: clone ${(t1 - t0).toFixed(1)} ms, colours ${(t2 - t1).toFixed(1)} ms, physique ${(t3 - t2).toFixed(1)} ms, body ${(t4 - t3).toFixed(1)} ms, all ${(t4 - t0).toFixed(1)} ms`);
    }
  }
  writeFileSync(process.env.COST_OUT ?? "spawncost.txt", lines.join("\n"));
});

"""Lifts her leggings (Female_ClothTee's T_hose* bands) clear of her crotch as it is now (2026-12-04).

The leggings were built (rebuild_cloth.py, 2026-11-20) over her crotch as it was then. Her vulva was rebuilt and
hand-sculpted after (perineum_patch, anus_rebuild, the user's sculpt), and the game keeps a sculpted vulva as
sculpted even while covered, so her outer lips stood up to 18 mm out through the leggings: skin-coloured spots at her
crotch and in her groin creases in the game (hidden till then under her briefs' patch, which itself poked through as white ones).

Round her hips and crotch (LOW to HIGH) each leggings point is pushed out along its normal till it's GAP off
the outermost skin there, then the cloth round those points (by SPREAD) is eased as a taut sheet (each point toward its neighbours' middle, pushed
back out each pass), so it bridges her lips as real leggings do instead of tenting over each one. Every shape key
of the cloth gets the same move. Point count and order are unchanged.

  D:/blender/blender.exe -b art/female_master.blend --python tools/blender/tarven_bridge/leggings_clear.py [-- <out.blend>]

With no out.blend the master is saved in place. Re-run after her crotch is sculpted again, then Send.
"""
import os
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
import core  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = argv[0] if argv else None

GAP = 0.002        # the leggings' gap off her skin elsewhere (rebuild_cloth FIT["leggings_gap"])
LOW, HIGH = 0.76, 1.12   # the heights checked (master metres): her thighs' tops to over her hip bones
SPREAD = 0.03     # the cloth is eased round each point pushed out, fading out by this far
BEHIND = 0.03      # how far behind a point its ray starts, so skin already through the cloth is found
AHEAD = 0.025      # ...and how far out past it skin is looked for (her lips stood 18 mm out)
PASSES = 80
# What covers her under the leggings: her skin and the vulva's outer pieces, not the overlays (hidden under them)
# or what's inside her.
NOT_SURFACE = {"T_areola", "T_lingerie", "T_pubic", "T_canal", "T_anus", "T_mouth", "T_teeth", "T_teeth_low",
               "T_tongue", "T_hair_f"}

coll = bpy.data.collections[core.MASTER_COLLECTION].all_objects
body, cloth = coll["Female_Body"], coll["Female_ClothTee"]
assert body.matrix_world == cloth.matrix_world, "body and cloth must share a transform"

bnames = [s.material.name if s.material else "" for s in body.material_slots]
bme = body.data
bco = np.empty(len(bme.vertices) * 3)
bme.vertices.foreach_get("co", bco)
bco = bco.reshape(-1, 3)
bme.calc_loop_triangles()
btris = [t.vertices[:] for t in bme.loop_triangles if bnames[t.material_index] not in NOT_SURFACE]
skin = BVHTree.FromPolygons([Vector(p) for p in bco], btris)

me = cloth.data
cnames = [s.material.name if s.material else "" for s in cloth.material_slots]
legs = sorted({v for p in me.polygons if cnames[p.material_index].startswith("T_hose") for v in p.vertices})
keys = me.shape_keys.key_blocks if me.shape_keys else None
basis = keys[0] if keys else None
co = np.empty(len(me.vertices) * 3)
(basis.data if basis else me.vertices).foreach_get("co", co)
co = co.reshape(-1, 3)
start = co.copy()
# Every leggings point round her hips and crotch is checked (her groin creases too, not only round her vulva).
zone = np.array([i for i in legs if LOW < co[i, 2] < HIGH])
print(f"leggings_clear: {len(legs)} leggings points, {len(zone)} round her hips")

# Each point's normal (the cloth's own, as it was): the way it's pushed out and its rays go.
me.update()
normals = np.array([tuple(me.vertices[i].normal) for i in range(len(me.vertices))])
# The cloth's normals must face out of her: the nearest skin is behind most points.
facing = []
for i in zone[::7]:
    loc, n, _f, _d = skin.find_nearest(Vector(co[i]), 0.05)
    if loc is not None:
        facing.append(np.dot(co[i] - np.array(loc), normals[i]) > -0.005)
print(f"leggings_clear: normals out at {np.mean(facing):.0%} of sampled points")
assert np.mean(facing) > 0.6, "cloth normals don't face out of her"

nb = [[] for _ in range(len(me.vertices))]
for e in me.edges:
    a, b = e.vertices
    nb[a].append(b)
    nb[b].append(a)


def through(i):
    """How far the outermost skin along point i's normal stands past it (negative: it's that far under it)."""
    n = Vector(normals[i])
    origin = Vector(co[i]) - n * BEHIND
    worst, travelled = -1.0, 0.0
    while travelled < BEHIND + AHEAD:
        loc, sn, _f, d = skin.ray_cast(origin, n, BEHIND + AHEAD - travelled)
        if loc is None:
            break
        travelled += d + 1e-5
        origin = loc + n * 1e-5
        # Only skin whose outside faces the way the cloth does (where the ray comes out of her), not a thigh across.
        if sn.dot(n) > 0.2:
            worst = travelled - BEHIND
    return worst


def push_out(points):
    moved = 0
    for i in points:
        t = through(i)
        if t > -GAP:
            co[i] += normals[i] * (t + GAP)
            moved += 1
    return moved


before = [through(i) for i in zone]
print(f"leggings_clear: skin through the cloth at {sum(t > 0 for t in before)} points, most {max(before) * 1000:.1f} mm")
push_out(zone)
# Eased only round what was pushed out: each zone point weighted by how near the nearest pushed point is.
pushed = co[zone][np.linalg.norm(co[zone] - start[zone], axis=1) > 1e-5]
from mathutils.kdtree import KDTree
kd = KDTree(len(pushed))
for k, p in enumerate(pushed):
    kd.insert(Vector(p), k)
kd.balance()
w = {}
for i in zone:
    _p, _k, d = kd.find(Vector(start[i]))
    if d is not None and d < SPREAD:
        w[int(i)] = min(1.0, (SPREAD - d) / (SPREAD * 0.5))
zone = np.array(sorted(w))
print(f"leggings_clear: {len(pushed)} pushed out, {len(zone)} eased round them")
for k in range(PASSES):
    mid = np.array([co[nb[i]].mean(axis=0) if nb[i] else co[i] for i in zone])
    co[zone] += 0.5 * np.array([w[int(i)] for i in zone])[:, None] * (mid - co[zone])
    # Only ever out from where it was: easing never pulls the cloth into her.
    out = np.einsum("ij,ij->i", co[zone] - start[zone], normals[zone])
    co[zone] -= np.minimum(out, 0)[:, None] * normals[zone]
    push_out(zone)
after = [through(i) for i in zone]
moves = np.linalg.norm(co - start, axis=1)
print(f"leggings_clear: after, skin through at {sum(t > -GAP * 0.5 for t in after)} points, "
      f"most {max(after) * 1000:.1f} mm; cloth moved up to {moves.max() * 1000:.1f} mm, {int((moves > 1e-4).sum())} points")

delta = co - start
if keys:
    for kb in keys:
        kco = np.empty(len(me.vertices) * 3)
        kb.data.foreach_get("co", kco)
        kb.data.foreach_set("co", (kco.reshape(-1, 3) + delta).ravel())
me.vertices.foreach_set("co", co.ravel())
me.update()

core.save_blend(OUT)
print("leggings_clear: saved", OUT or bpy.data.filepath)

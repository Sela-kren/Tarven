"""Lays her underwear layer (T_lingerie) and pubic patch (T_pubic) back onto her skin as it is now, at every cup key
(2026-11-23). Both were laid on her sculpt on 2026-11-20 (overlays.py) and then hidden while she was sculpted: the
crotch rebuild left the pubic patch up to 3 cm off her mound or under it, and the cup keys (_BUST_KEY_<cup>) moved her
skin past the underwear layer in places, so in the game her skin showed through both in blotches.

Each point is put back on the skin a set height out (build_world's PUBES_LIFT / LINGERIE_LIFT): at the nearest place
on it if it was close, else straight back onto her from the front (or from behind, for the underwear's back frame),
so it keeps its place across and up her and the game's drawing (by UV: pubes.ts, lingerie.ts) stays where it was. Then, for every cup key, it gets the same place on her keyed skin, so it rides her bust at every size.
Where a face spans a bulge (her vulva, her mound) its points are lifted till it clears the skin. Its UVs are drawn
afresh from where it now is (the old ones came from another build and were warped by centimetres, so her briefs
drew as a string and her pubic hair ran down over her vulva). Its weights are the nearest skin point's on that
triangle. Point count and order are unchanged.

  D:/blender/blender.exe -b art/female_master.blend --python tools/blender/tarven_bridge/overlays_refit.py [-- <out.blend>]

Run after the skin is re-sculpted, then Send. Running it again on its own result keeps nearly every point (median
0.05 mm) but can move a few bridged ones over her vulva by up to 2 cm; first applied 2026-11-24 from
art/_backup/female_master_preoverlayfit_20261123_2314.blend.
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

LIFT = {"T_pubic": 0.0009, "T_lingerie": 0.0012}
# What she's covered by: her skin and the vulva's outer pieces, not the overlays or what's inside her or her mouth.
NOT_SURFACE = {"T_areola", "T_lingerie", "T_pubic", "T_canal", "T_anus", "T_mouth", "T_teeth", "T_teeth_low",
               "T_tongue", "T_hair_f"}
# A point this near her skin goes to the nearest place on it; one further off is moved straight back onto her
# (front to back) from up to NEAR either side, onto skin facing the way its frame looks. CLOSE is past the most a
# point is lifted here (LIFT + MAX_EXTRA), so running this again on its own result keeps every point where it is.
CLOSE = 0.012
FACING = 0.3
NEAR = 0.035

body = bpy.data.collections[core.MASTER_COLLECTION].all_objects["Female_Body"]
me = body.data
names = [s.material.name if s.material else "" for s in body.material_slots]
nv = len(me.vertices)
co = np.empty(nv * 3)
me.vertices.foreach_get("co", co)
co = co.reshape(-1, 3)

me.calc_loop_triangles()
tris = np.array([t.vertices[:] for t in me.loop_triangles if names[t.material_index] not in NOT_SURFACE], dtype=np.int64)
basis_tree = BVHTree.FromPolygons([Vector(p) for p in co], tris.tolist())


def vertex_normals(positions):
    """Smooth vertex normals of the whole mesh at these positions (area-weighted, as Blender's)."""
    a, b, c = (positions[tris[:, k]] for k in range(3))
    fn = np.cross(b - a, c - a)
    n = np.zeros_like(positions)
    for k in range(3):
        np.add.at(n, tris[:, k], fn)
    length = np.linalg.norm(n, axis=1, keepdims=True)
    return n / np.maximum(length, 1e-12)


def barycentric(p, a, b, c):
    v0, v1, v2 = b - a, c - a, p - a
    d00, d01, d11 = v0 @ v0, v0 @ v1, v1 @ v1
    d20, d21 = v2 @ v0, v2 @ v1
    den = d00 * d11 - d01 * d01
    if abs(den) < 1e-20:
        return np.array([1.0, 0.0, 0.0])
    v = (d11 * d20 - d01 * d21) / den
    w = (d00 * d21 - d01 * d20) / den
    return np.array([1 - v - w, v, w])


# Each overlay point's material and its UVs.
mat_of = {}
areola = names.index("T_areola") if "T_areola" in names else -1
on_areola = set()
for p in me.polygons:
    n = names[p.material_index]
    if n in LIFT:
        for i in p.vertices:
            mat_of[i] = n
    elif p.material_index == areola:
        on_areola.update(p.vertices)
uvs = {}
uv_layer = me.uv_layers.active.data
for p in me.polygons:
    if names[p.material_index] in LIFT:
        for li, vi in zip(p.loop_indices, p.vertices):
            uvs.setdefault(vi, []).append(tuple(uv_layer[li].uv))

where = {}  # point -> (triangle row, barycentric)
by_ray = 0
for i, mat in mat_of.items():
    if i in on_areola:
        continue
    p = Vector(co[i])
    loc, _n, tri, dist = basis_tree.find_nearest(p)
    hit = (loc, tri)
    if dist > CLOSE:
        # Drifted off: straight back onto her along the way its frame looks (front or back), keeping it where it
        # was across and up her, so the drawing stays put; the nearest skin if that finds nothing facing it.
        front = mat == "T_pubic" or all(uv[0] < 0.5 for uv in uvs[i])
        back = mat != "T_pubic" and all(uv[0] >= 0.5 for uv in uvs[i])
        if front or back:
            axis = Vector((0, 1 if front else -1, 0))
            rloc, normal, rtri, _d = basis_tree.ray_cast(p + axis * NEAR, -axis, 2 * NEAR)
            if rloc is not None and normal.dot(axis) > FACING:
                hit = (rloc, rtri)
                by_ray += 1
    loc, tri = hit
    a, b, c = (co[tris[tri, k]] for k in range(3))
    where[i] = (tri, barycentric(np.array(loc[:]), a, b, c))


extra = {i: 0.0 for i in where}  # each point's lift past LIFT, so its faces clear the skin (see below)


def place(positions):
    """Each overlay point on these skin positions: the same triangle place, out along the smooth normal."""
    normals = vertex_normals(positions)
    out = {}
    for i, (tri, bc) in where.items():
        corner = tris[tri]
        point = bc @ positions[corner]
        n = bc @ normals[corner]
        n /= max(np.linalg.norm(n), 1e-12)
        out[i] = point + n * (LIFT[mat_of[i]] + extra[i])
    return out


before = co.copy()
basis = place(co)
for i, p in basis.items():
    co[i] = p

# Clearance: a face is flat between its points, and where it spans a rounded bit of her (her vulva, her mound) the
# skin bulges through it. Each face is sampled; where the skin stands over a sample (or within CLEAR of it), its
# points are lifted by that much, a few rounds over, up to MAX_EXTRA. Bulges deeper than FOLD are left alone.
CLEAR = 0.0006
MAX_EXTRA = 0.01
FOLD = 0.012
# Samples over each face: a grid of barycentric points, the corners left out (they are its points, already clear).
STEPS = 5
SAMPLES = np.array([[a / STEPS, b / STEPS, (STEPS - a - b) / STEPS]
                    for a in range(STEPS + 1) for b in range(STEPS + 1 - a) if max(a, b, STEPS - a - b) < STEPS])
# Only round her crotch and lower belly (below CLEAR_TOP, in the master's metres): higher up (her armpits, under her
# bust) the bulges are folds the layer sits in, and lifting it there only stands it off her.
CLEAR_TOP = 1.02
over_tris = np.array([t.vertices[:] for t in me.loop_triangles if names[t.material_index] in LIFT
                      and all(v in where for v in t.vertices)
                      and co[list(t.vertices)][:, 2].mean() < CLEAR_TOP], dtype=np.int64)
for _round in range(8):
    need = {}
    for corner in over_tris:
        p = co[corner]
        n = np.cross(p[1] - p[0], p[2] - p[0])
        length = np.linalg.norm(n)
        if length < 1e-12:
            continue
        n = Vector(n / length)
        worst = 0.0
        for s in SAMPLES:
            at = Vector(s @ p)
            hit, hn, _t, d = basis_tree.ray_cast(at + n * 0.02, -n, 0.04)
            if hit is None or hn.dot(n) <= 0:
                continue
            short = (0.02 - d) + CLEAR  # how far the skin stands over this sample, plus the clearance wanted
            if FOLD > short > worst:
                worst = short
        if worst > 0:
            for v in corner:
                need[int(v)] = max(need.get(int(v), 0.0), worst)
    if not need:
        break
    for i, amount in need.items():
        extra[i] = min(MAX_EXTRA, extra[i] + amount)
    for i, p in place(co).items():
        co[i] = p
    print(f"overlays_refit: clearance round {_round + 1}: {len(need)} points lifted")

# Each cup key: the overlay's keyed place less its new basis.
keys = sorted(a.name for a in me.attributes if a.name.startswith("_BUST_KEY_"))
for name in keys:
    attr = me.attributes[name]
    delta = np.empty(nv * 3)
    attr.data.foreach_get("vector", delta)
    delta = delta.reshape(-1, 3)
    keyed = place(co + delta)
    for i, p in keyed.items():
        delta[i] = p - co[i]
    attr.data.foreach_set("vector", delta.ravel())

me.vertices.foreach_set("co", co.ravel())

# UVs, drawn afresh from where each point now is, as build_world lays them (add_pubes, add_lingerie): flat frames seen
# from the front (and, for the underwear, from behind), in the metres the game's styles are drawn in (pubes.ts,
# lingerie.ts). Those metres are the old built body's, so her own heights and widths are mapped onto it by
# landmarks: her nipple (lingerie.ts NIPPLE) and, for the underwear, the bottom of her crotch between her legs
# (lingerie.ts CROTCH), for the pubic hair the top of her cleft (pubes.ts PUBIC_CLEFT). On the old body both were
# 0.746, its vulva tucked under her; hers faces the front, from her cleft down to her crotch.
CLEFT = 0.746
NIPPLE = (0.078, 1.149)
PUBES_FRAME = (0.11, 0.68, 0.96)
LINGERIE_FRAME = (0.208, 0.6, 1.4)
lv = np.empty(len(me.loops), np.int32)
me.loops.foreach_get("vertex_index", lv)
pm = np.empty(len(me.polygons), np.int32)
me.polygons.foreach_get("material_index", pm)
lt = np.empty(len(me.polygons), np.int32)
me.polygons.foreach_get("loop_total", lt)
lmat = np.repeat(pm, lt)
mid = co[np.unique(lv[lmat == names.index("T_labia")])]
cleft_z = mid[np.abs(mid[:, 0]) < 0.003][:, 2].max()
crotch_z = mid[:, 2].min()
disc = co[np.unique(lv[lmat == areola])]
disc = disc[disc[:, 0] > 0]
nipple_x, nipple_z = disc[:, 0].mean(), disc[:, 2].mean()
across = NIPPLE[0] / nipple_x
up = (NIPPLE[1] - CLEFT) / (nipple_z - crotch_z)
print(f"overlays_refit: cleft top z {cleft_z:.4f}, crotch z {crotch_z:.4f}, nipple x {nipple_x:.4f} z {nipple_z:.4f}; "
      f"frame scale across {across:.3f}, up {up:.3f}")
uv = np.empty(len(me.loops) * 2)
uv_layer = me.uv_layers["UVMap"]
uv_layer.data.foreach_get("uv", uv)
uv = uv.reshape(-1, 2)
for mat, (half, bottom, top) in (("T_pubic", PUBES_FRAME), ("T_lingerie", LINGERIE_FRAME)):
    m = lmat == names.index(mat)
    p = co[lv[m]]
    fx = p[:, 0] * across
    fz = CLEFT + (p[:, 2] - (cleft_z if mat == "T_pubic" else crotch_z)) * up
    u = 0.5 + fx / (2 * half)
    if mat == "T_lingerie":
        # Each face keeps the half it was in (its middle facing front or back).
        faces = np.repeat(np.arange(len(pm)), lt)[m]
        mean_u = np.bincount(faces, weights=uv[m][:, 0], minlength=len(pm)) / np.maximum(np.bincount(faces, minlength=len(pm)), 1)
        u = (u + (mean_u[faces] >= 0.5)) / 2
    uv[m] = np.c_[u, (fz - bottom) / (top - bottom)]
uv_layer.data.foreach_set("uv", uv.ravel())

# Weights: the skin point of its triangle it lies nearest.
groups = body.vertex_groups
for i, (tri, bc) in where.items():
    src = me.vertices[int(tris[tri, int(np.argmax(bc))])]
    dst = me.vertices[i]
    for g in list(dst.groups):
        groups[g.group].remove([i])
    for g in src.groups:
        groups[g.group].add([i], g.weight, "REPLACE")

# Normals: her skin's own, smooth, at each point's place. The mesh keeps custom normals, and the overlay's old ones
# belonged to where its points were, so moved faces shaded in facets.
skin_normals = vertex_normals(co)
corner = np.empty(len(me.loops) * 3)
me.corner_normals.foreach_get("vector", corner)
corner = corner.reshape(-1, 3)
for li in np.nonzero(np.isin(lmat, [names.index(m) for m in LIFT]))[0]:
    i = int(lv[li])
    if i in where:
        tri, bc = where[i]
        n = bc @ skin_normals[tris[tri]]
        corner[li] = n / max(np.linalg.norm(n), 1e-12)
me.normals_split_custom_set(corner.tolist())

me.update()
moved = np.linalg.norm(co - before, axis=1)
for mat in LIFT:
    idx = [i for i in where if mat_of[i] == mat]
    m = moved[idx] * 1000
    print(f"overlays_refit: {mat} {len(idx)} points moved median {np.median(m):.2f} mm, max {m.max():.2f} mm")
print(f"overlays_refit: {by_ray} moved straight back onto her, {len(where) - by_ray} to the nearest skin; keys {len(keys)}")
core.relink_textures()
print("saved", core.save_blend(OUT))

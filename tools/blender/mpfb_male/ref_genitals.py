"""
His penis and scrotum cut out of the male reference (ref/rigged-naked-male-for-nsfw.zip, RiggedMale.blend: the
"MaleGenitals" faces of its Body, as built: hard, standing straight out) into art/male_genitals.blend, for
mpfb_swap.py to lay on his MPFB skin in place of the old tube and sack.

NOT CLEARED FOR RELEASE: the reference is a smutba.se repost with no licence (see CREDITS.md). It's a dev
placeholder, like the downloaded hair; it has to be replaced by our own before the game ships.

In the file, object "RefGenitals", in our frame: metres, its root (the reference's Gen1 joint) at the origin, standing
out along +y, up +z, scaled from the reference's height to his. Its faces wear three materials:
  T_penis (the shaft), T_glans (the glans, past the sulcus), T_scrotum (the sack),
all three painted with the reference's own texture (UV map "UVMap"). A second UV map, "Rig", carries what the game
bends it by (penis.ts): u how far along the shaft a corner is, as a share of its length (0 at the root, 1 at the tip,
less than 0 behind the root), v for the sack how far down it a corner hangs (0 at its top, 1 at its bottom), and for
the shaft 0. The vertex group "Seam" holds the corners on its open edge, where it meets his skin.

(2026-12-05) Three things the game needed from it:
- The glans' material (T_glans) starts where its texture does: at the corona's line in the reference's own painting
  (RIM_UV, traced off it), not at a plane across the shaft, which cut through the rings slanting along the corona and
  left a zig-zag of the shaft's skin wearing the glans' colour (the game flushes and dyes the glans alone).
- The collar of the reference's pubic skin left round the root is cut round (ROOT_ROUND), not square (a flat top
  with a corner at each side, which stood proud of his skin once the soft shaft dropped away from it), and its corners
  ride in "Rig" u below 0 (COLLAR), so the game leaves them on his skin and only the shaft bends.
- A foreskin (FORESKIN): the reference is circumcised. A sleeve of skin, its outer layer running on from the shaft
  over the glans to a lip and its inner layer folding back from the lip to the sulcus, built collapsed inside the shaft
  just behind the glans, out of sight. Its corners carry "Rig" v = 2 + f, f its share along the sleeve (0 the outer
  layer's back end, 0.5 the lip, 1 where the inner layer meets the sulcus), and are in the vertex group "Foreskin";
  the game (genitals.ts) draws it over the glans or back behind the corona by type and arousal, and leaves it hidden
  for a cut one. A game that doesn't know v (u alone) shapes them as corners inside the shaft: still hidden.

Run: D:/blender/blender.exe -b --factory-startup --disable-autoexec <RiggedMale.blend> --python ref_genitals.py
     -- <out.blend> <his height in metres>
"""
import math
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.interpolate import poly_3d_calc

argv = sys.argv[sys.argv.index("--") + 1:]
OUT = argv[0]
HEIGHT = float(argv[1]) if len(argv) > 1 else 1.87
# How far behind the root (metres, at his size) the sack ends and the perineum strip starts.
BACK = -0.05
# Behind this far in front of the root, the reference's own pubic skin round the root: what stands further than
# ROOT_ROUND from the shaft's middle line (at height AXIS_Z) above ROOT_FROM, or out to the side past WING_X above
# WING_Z (down the sides of the sack's neck).
ROOT_SKIN = 0.012
AXIS_Z = -0.003
ROOT_ROUND = 0.0285
ROOT_FROM = -0.012
WING_X = 0.03
WING_Z = -0.022
# The collar left round the root: corners nearer the root than "near" (along it) and further than "radius" from its
# middle line take "Rig" u less by "steep" times how much further (as a share of its length), so they lie behind it.
COLLAR = {"near": 0.016, "radius": 0.0245, "steep": 4.0}
# The corona's line in the reference's texture (2048 px, x right and y down from its top left), traced off it: the
# glans is inside it and below its ends (the underside, out to the edge of its UV island).
RIM_PX = [(790, 1886), (797, 1826), (802, 1766), (827, 1696), (857, 1646), (897, 1596), (952, 1566), (1022, 1553),
          (1092, 1566), (1142, 1596), (1182, 1646), (1217, 1706), (1242, 1766), (1249, 1826), (1257, 1886)]
# The foreskin's sleeve: spokes round it, rings along its outer layer and its inner one (besides the lip); built
# collapsed at COLLAPSED["radius"] of the shaft's radius, from "back" to "front" metres behind the glans' start. Its
# texture, in glans lengths behind the corona's line: the outer layer the shaft's skin from "uv_outer" up to "uv_lip"
# (behind the pale band round the sulcus), the inner layer that pale band, from "uv_lip" to "uv_inner".
FORESKIN = {"spokes": 48, "outer": 14, "inner": 10, "uv_outer": 0.6, "uv_lip": 0.22, "uv_inner": 0.02}
COLLAPSED = {"radius": 0.55, "back": 0.024, "front": 0.008}

body = bpy.data.objects["Body"]
rig = bpy.data.objects["Male_Rig"]
for m in body.modifiers:
    if m.type != "ARMATURE":
        m.show_viewport = False
dg = bpy.context.evaluated_depsgraph_get()
ev = body.evaluated_get(dg)
me = ev.to_mesh()
mw = body.matrix_world.copy()

zs = [(mw @ v.co).z for v in me.vertices]
ref_h = max(zs) - min(zs)
k = HEIGHT / ref_h
root_w = rig.matrix_world @ rig.data.bones["Gen1"].head_local
tip_w = rig.matrix_world @ rig.data.bones["Gen6"].tail_local
print(f"ref height {ref_h:.3f}, scale {k:.5f}, chain {((tip_w - root_w).length * k) * 100:.1f} cm")
# The reference faces -y; ours +y: half a turn round z, about the root.
to_ours = Matrix.Scale(k, 4) @ Matrix.Rotation(np.pi, 4, "Z") @ Matrix.Translation(-root_w) @ mw

gen = [i for i, mat in enumerate(body.data.materials) if mat and mat.name == "MaleGenitals"][0]
groups = {g.index: g.name for g in body.vertex_groups}
sack_g = {"Testes", "lTeste", "rTeste"}
shaft_g = {f"Gen{i}" for i in range(1, 7)}

bm = bmesh.new()
bm.from_mesh(me)
ev.to_mesh_clear()
bm.faces.ensure_lookup_table()
bm.verts.ensure_lookup_table()
deform = bm.verts.layers.deform.active
drop = [f for f in bm.faces if f.material_index != gen]
bmesh.ops.delete(bm, geom=drop, context="FACES")
bm.transform(to_ours)
# Not the strip of perineum running back from behind the sack towards the anus, nor the flap of pubic skin above the
# root or the wings at either side of it: his own skin has those.
def skin_bit(c):
    if c.y < BACK:
        return True
    if c.y >= ROOT_SKIN:
        return False
    round_out = c.z > ROOT_FROM and math.hypot(c.x, c.z - AXIS_Z) > ROOT_ROUND
    return round_out or (abs(c.x) > WING_X and c.z > WING_Z)


drop = [f for f in bm.faces if skin_bit(f.calc_center_median())]
bmesh.ops.delete(bm, geom=drop, context="FACES")
loose = [v for v in bm.verts if not v.link_faces]
bmesh.ops.delete(bm, geom=loose, context="VERTS")
# and whatever that leaves cut off from the rest
bm.verts.ensure_lookup_table()
seen = set()
pieces = []
for v in bm.verts:
    if v in seen:
        continue
    piece, todo = [], [v]
    seen.add(v)
    while todo:
        a = todo.pop()
        piece.append(a)
        for e in a.link_edges:
            b = e.other_vert(a)
            if b not in seen:
                seen.add(b)
                todo.append(b)
    pieces.append(piece)
pieces.sort(key=len, reverse=True)
for piece in pieces[1:]:
    bmesh.ops.delete(bm, geom=piece, context="VERTS")


def share(v, names):
    return sum(w for g, w in v[deform].items() if groups.get(g) in names)


# Which part each face is: the sack where the testes' bones weigh more than the shaft's.
part = {}
for f in bm.faces:
    s = sum(share(v, sack_g) for v in f.verts)
    p = sum(share(v, shaft_g) for v in f.verts)
    c = f.calc_center_median()
    part[f] = "sack" if (s > p or (s == p and c.z < -0.02)) else "shaft"

new = bpy.data.meshes.new("RefGenitals")
bm.to_mesh(new)
bm.free()
obj = bpy.data.objects.new("RefGenitals", new)
bpy.context.scene.collection.objects.link(obj)
mats = []
img = bpy.data.images["MaleGenitals 2.png.000"]
img.name = "male_genitals"
for name in ("T_penis", "T_glans", "T_scrotum"):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.links.new(tex.outputs["Color"], nt.nodes["Principled BSDF"].inputs["Base Color"])
    mats.append(mat)
new.materials.clear()
for mat in mats:
    new.materials.append(mat)
# (bm faces map one to one onto the new mesh's polygons, in order)
parts = list(part.values())
for poly in new.polygons:
    poly.material_index = 2 if parts[poly.index] == "sack" else 0
# Only the UV map the genitals' texture uses.
uv_names = [u.name for u in new.uv_layers]
print("uv maps", uv_names)
while len(new.uv_layers) > 1:
    new.uv_layers.remove(new.uv_layers[-1])
new.uv_layers[0].name = "UVMap"

# Smoother: one level of subdivision, applied.
bpy.context.view_layer.objects.active = obj
mod = obj.modifiers.new("sub", "SUBSURF")
mod.levels = 1
mod.uv_smooth = "PRESERVE_BOUNDARIES"
bpy.ops.object.modifier_apply(modifier=mod.name)
new = obj.data

P = np.array([v.co[:] for v in new.vertices])
mat_of = np.array([p.material_index for p in new.polygons])
shaft_v = np.zeros(len(P), bool)
sack_v = np.zeros(len(P), bool)
for poly in new.polygons:
    (sack_v if poly.material_index == 2 else shaft_v)[list(poly.vertices)] = True

# Along the shaft: +y from the root.
d = P[:, 1]
length = float(d[shaft_v].max())


def inside(poly, u, v):
    """Whether (u, v) is inside a closed polygon of (u, v) points (even-odd rule)."""
    hit = False
    for (u0, v0), (u1, v1) in zip(poly, poly[1:] + poly[:1]):
        if (v0 > v) != (v1 > v) and u < u0 + (v - v0) * (u1 - u0) / (v1 - v0):
            hit = not hit
    return hit


# The glans: the shaft's faces whose texture is the glans' (inside the corona's line, RIM_PX), out on its far part.
rim = [(x / 2047.0, 1.0 - y / 2047.0) for x, y in RIM_PX]
rim = rim + [(rim[-1][0], -0.5), (rim[0][0], -0.5)]
uvd = new.uv_layers["UVMap"].data
glans_f = np.zeros(len(new.polygons), bool)
for poly in new.polygons:
    if poly.material_index != 0 or d[list(poly.vertices)].mean() < 0.6 * length:
        continue
    u = sum(uvd[li].uv[0] for li in poly.loop_indices) / poly.loop_total
    v = sum(uvd[li].uv[1] for li in poly.loop_indices) / poly.loop_total
    glans_f[poly.index] = inside(rim, u, v)
# Tidied: a face of one standing alone among the other's (three of its four neighbours or more) goes over to them.
edge_faces = {}
for poly in new.polygons:
    if poly.material_index == 2:
        continue
    for ek in poly.edge_keys:
        edge_faces.setdefault(ek, []).append(poly.index)
for _ in range(3):
    flip = []
    for poly in new.polygons:
        if poly.material_index == 2:
            continue
        near = [f for ek in poly.edge_keys for f in edge_faces[ek] if f != poly.index]
        other = sum(1 for f in near if glans_f[f] != glans_f[poly.index])
        if near and other >= max(3, len(near) - 1):
            flip.append(poly.index)
    for f in flip:
        glans_f[f] = not glans_f[f]
for poly in new.polygons:
    if glans_f[poly.index]:
        poly.material_index = 1
glans_v = np.zeros(len(P), bool)
for poly in new.polygons:
    if poly.material_index == 1:
        glans_v[list(poly.vertices)] = True
sulcus = float(d[glans_v].min())
print(f"shaft {length * 100:.1f} cm, glans from {sulcus / length:.3f} of it (its texture's corona, over his top), "
      f"{int(glans_f.sum())} glans faces")

# The shaft's middle line and radius near the root and behind the glans, for the collar and the sleeve.
def ring_at(y0, y1):
    sel = shaft_v & ~glans_v & (d >= y0) & (d < y1)
    c = P[sel][:, [0, 2]].mean(0)
    return c, float(np.linalg.norm(P[sel][:, [0, 2]] - c, axis=1).mean())


top = P[sack_v, 2].max()
bot = P[sack_v, 2].min()
rig_uv = new.uv_layers.new(name="Rig")
collar = 0
for poly in new.polygons:
    for li in poly.loop_indices:
        vi = new.loops[li].vertex_index
        if poly.material_index == 2:
            rig_uv.data[li].uv = (0.0, float((top - P[vi, 2]) / (top - bot)))
        else:
            u = d[vi] / length
            # The collar of pubic skin round the root: behind it.
            off = math.hypot(P[vi, 0], P[vi, 2] - AXIS_Z) - COLLAR["radius"]
            if d[vi] < COLLAR["near"] and off > 0:
                u -= COLLAR["steep"] * off / length
                collar += 1
            rig_uv.data[li].uv = (float(u), 0.0)
print(f"collar: {collar} corner loops behind the root")

# The open edge, where it meets his skin (before the sleeve, whose open ends are its own).
bm = bmesh.new()
bm.from_mesh(new)
seam = [v.index for v in bm.verts if v.is_boundary]
bm.free()

# The foreskin's sleeve, collapsed inside the shaft behind the glans.
cfg = FORESKIN
NS, NO, NI = cfg["spokes"], cfg["outer"], cfg["inner"]
fs = [0.5 * i / NO for i in range(NO)] + [0.5] + [0.5 + 0.5 * j / NI for j in range(1, NI + 1)]
glans_len = length - sulcus
mid, radius = ring_at(sulcus - 0.03, sulcus - 0.01)
# Where the corona's line runs round it (its texture's), by spoke: the sleeve's texture is taken from behind it.
rim_y = np.full(NS, sulcus)
ang_v = np.arctan2(P[:, 2] - mid[1], P[:, 0] - mid[0])
for k in range(NS):
    th = 2 * math.pi * k / NS
    near_k = glans_v & (np.abs((ang_v - th + math.pi) % (2 * math.pi) - math.pi) < math.pi / NS * 1.5)
    if near_k.any():
        rim_y[k] = d[near_k].min()
# The shaft's surface (T_penis faces) to read its texture off.
shaft_polys = [p for p in new.polygons if p.material_index == 0]
tree = BVHTree.FromPolygons([Vector(v.co) for v in new.vertices], [tuple(p.vertices) for p in shaft_polys])


def skin_uv(th, y):
    """The shaft's texture at angle `th` round it, `y` along it (on its surface, outside)."""
    far = Vector((mid[0] + 2 * radius * math.cos(th), y, mid[1] + 2 * radius * math.sin(th)))
    hit = tree.ray_cast(far, Vector((-math.cos(th), 0.0, -math.sin(th))), 4 * radius)
    loc, _n, fi, _d = hit if hit[0] is not None else tree.find_nearest(far)
    poly = shaft_polys[fi]
    co = [new.vertices[v].co for v in poly.vertices]
    w = poly_3d_calc(co, loc)
    uv = Vector((0.0, 0.0))
    for wk, li in zip(w, poly.loop_indices):
        uv += wk * uvd[li].uv
    return (uv.x, uv.y)


def texture_y(k, f):
    """Where along the shaft the sleeve's texture at spoke `k` and share `f` comes from."""
    line = rim_y[k % NS]
    if f <= 0.5:
        return line - glans_len * (cfg["uv_outer"] + (cfg["uv_lip"] - cfg["uv_outer"]) * (f / 0.5))
    return line - glans_len * (cfg["uv_lip"] + (cfg["uv_inner"] - cfg["uv_lip"]) * ((f - 0.5) / 0.5))


bm = bmesh.new()
bm.from_mesh(new)
bm.verts.ensure_lookup_table()
uv0 = bm.loops.layers.uv["UVMap"]
urig = bm.loops.layers.uv["Rig"]
first = len(bm.verts)
grid = []
for f in fs:
    y = sulcus - COLLAPSED["back"] + (COLLAPSED["back"] - COLLAPSED["front"]) * f
    r = radius * COLLAPSED["radius"]
    row = []
    for k in range(NS):
        th = 2 * math.pi * k / NS
        row.append(bm.verts.new((mid[0] + r * math.cos(th), y, mid[1] + r * math.sin(th))))
    grid.append(row)
# Each corner's texture, shared by the faces round it (so they shade smooth: no corner split but at the seams).
corner_uv = [[skin_uv(2 * math.pi * k / NS, texture_y(k, f)) for k in range(NS)] for f in fs]
made = 0
for i in range(len(fs) - 1):
    for k in range(NS):
        quad = [grid[i][k], grid[i][(k + 1) % NS], grid[i + 1][(k + 1) % NS], grid[i + 1][k]]
        face = bm.faces.new(quad)
        face.material_index = 0
        face.smooth = True
        spots = [(i, k), (i, k + 1), (i + 1, k + 1), (i + 1, k)]
        uvs = [corner_uv[ri][kk % NS] for ri, kk in spots]
        # A face over the shaft's own UV seam: its corners read a little in towards its middle, so all on one side
        # of it; if they still span it, the face takes its middle's.
        if max(u for u, _ in uvs) - min(u for u, _ in uvs) > 0.08:
            uvs = [skin_uv(2 * math.pi * (0.7 * kk + 0.3 * (k + 0.5)) / NS, texture_y(k, fs[ri])) for ri, kk in spots]
        if max(u for u, _ in uvs) - min(u for u, _ in uvs) > 0.08:
            uvs = [skin_uv(2 * math.pi * (k + 0.5) / NS, texture_y(k, (fs[i] + fs[i + 1]) / 2))] * 4
        for loop, (ri, kk), uv in zip(face.loops, spots, uvs):
            loop[uv0].uv = uv
            loop[urig].uv = (loop.vert.co.y / length, 2.0 + fs[ri])
        made += 1
bm.to_mesh(new)
bm.free()
new.update()
fore = list(range(first, len(new.vertices)))

g = obj.vertex_groups.new(name="Seam")
g.add(seam, 1.0, "REPLACE")
# Only Seam and Foreskin: the reference's bone groups mean nothing on him.
for vg in list(obj.vertex_groups):
    if vg.name != "Seam":
        obj.vertex_groups.remove(vg)
obj.vertex_groups.new(name="Foreskin").add(fore, 1.0, "REPLACE")
for poly in new.polygons:
    poly.use_smooth = True
obj["penis_length"] = length
obj["sulcus"] = sulcus
obj["foreskin"] = len(fore)
print(f"foreskin: {len(fore)} corners, {made} faces, collapsed at {radius * COLLAPSED['radius'] * 1000:.1f} mm "
      f"round the shaft {COLLAPSED['back'] * 100:.1f} to {COLLAPSED['front'] * 100:.1f} cm behind the glans")
print(f"RefGenitals: {len(new.vertices)} corners, {len(new.polygons)} faces, seam {len(seam)}, "
      f"sack {int(sack_v.sum())} corners, bbox {np.round(P.min(0), 3)} {np.round(P.max(0), 3)}")

# Only it (and what it uses) in the file.
img.pack()
bpy.data.libraries.write(OUT, {obj}, fake_user=True, compress=True)
print("wrote", OUT)

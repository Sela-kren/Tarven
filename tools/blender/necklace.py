"""
Her necklace (Female_JewelNecklace) made again on her as she is (2026-12-05). The build's was a few hundred points
laid round the old body: on her sculpt its cord ran out over her collarbones and the tops of her shoulders in kinks, a
third of its faces inside her skin, and its pendant hung apart from the cord.

The new one:
  - a fine round chain (CHAIN) round the base of her neck: on her trapezius at the back and sides, just under where
    her neck meets them (the same base shoulder_bones finds for her neck's weights, so no Head weight reaches it), and
    dropping in a smooth U in front to the top of her breastbone (DROP), kept CHAIN["gap"] off her skin and eased so it
    bridges hollows as a chain does;
  - a pendant (PENDANT): a small cut gem hanging from a ring at the bottom of the U, lying on her chest.
Its materials are the old one's (T_gem for the stone, T_pewter for the chain and ring), its object and mesh keep their
names (the game finds it as <Name>_JewelNecklace), and each point takes the bone weights of the skin under it (the game
takes the skin's too, as she's shaped, minus her head's: appearance.ts prepareSlots).
"""
import math

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

import shoulder_bones as sb

CHAIN = {"points": 120, "sides": 6, "radius": 0.0011, "gap": 0.0009, "below": 0.006, "ease": 6}
# How far below her neck's base the chain hangs, all the way round: nothing at the back, DROP in front, in a U.
DROP = {"front": 0.05, "power": 3.0}
PENDANT = {"ring": 0.0028, "ring_wire": 0.0007, "gem": (0.0042, 0.0062, 0.0022), "gap": 0.0008}


def _skin(body):
    from cloth_fit import Skin
    return Skin(body)


def chain_path(body, skin):
    """The chain's middle line: CHAIN['points'] points round her neck's base, front first (her right is +x)."""
    tree = skin.tree
    zs, angles, centres, radii = sb.neck_profile(body, tree)
    base = sb.neck_base(zs, radii)
    n = CHAIN["points"]
    out = []
    for k in range(n):
        a = 2 * math.pi * k / n
        f = (a / (2 * math.pi)) * len(base)
        k0 = int(math.floor(f)) % len(base)
        t = f - math.floor(f)
        b = base[k0] * (1 - t) + base[(k0 + 1) % len(base)] * t
        # On her neck's base, then down her skin as a chain falls (gravity along the surface), as far as it hangs there.
        i = int(np.argmin(np.abs(zs - b)))
        c = Vector((centres[i][0], centres[i][1], b))
        d = Vector((math.sin(a), math.cos(a), 0.0))
        hit = tree.ray_cast(c + d * 0.3, -d, 0.3)[0]
        p = np.array(hit if hit is not None else c + d * 0.06)
        length = CHAIN["below"] + DROP["front"] * ((1 + math.cos(a)) / 2) ** DROP["power"]
        walked = 0.0
        while walked < length:
            found = skin.nearest(p, 0.05)
            if found is None:
                break
            loc, nrm, _fi, _d = found
            g = np.array([0.0, 0.0, -1.0])
            g = g - nrm * np.dot(g, nrm)
            gl = np.linalg.norm(g)
            if gl < 1e-6:
                break
            p = loc + g / gl * 0.001
            walked += 0.001
        out.append(p)
    P = np.array(out)
    lift = CHAIN["radius"] + CHAIN["gap"]
    for _ in range(CHAIN["ease"]):
        # Out of her skin, then eased (a chain bridges hollows), then out again.
        for i in range(n):
            found = skin.nearest(P[i], 0.05)
            if found is not None:
                loc, nrm, _fi, _d = found
                h = float(np.dot(P[i] - loc, nrm))
                if h < lift:
                    P[i] = P[i] + nrm * (lift - h)
        P = (np.roll(P, 1, 0) + 2 * P + np.roll(P, -1, 0)) / 4
    for i in range(n):
        found = skin.nearest(P[i], 0.05)
        if found is not None:
            loc, nrm, _fi, _d = found
            h = float(np.dot(P[i] - loc, nrm))
            if h < lift:
                P[i] = P[i] + nrm * (lift - h)
    return P


def build_mesh(body, skin, name):
    """The new necklace's mesh (materials: 0 T_gem, 1 T_pewter) and its points' places, in world space."""
    P = chain_path(body, skin)
    n, sides, r = len(P), CHAIN["sides"], CHAIN["radius"]
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    rings = []
    for i in range(n):
        t = P[(i + 1) % n] - P[i - 1]
        t /= np.linalg.norm(t)
        found = skin.nearest(P[i], 0.05)
        out = found[1] if found is not None else np.array([0.0, 0.0, 1.0])
        u = out - t * np.dot(out, t)
        u /= np.linalg.norm(u)
        w = np.cross(t, u)
        ring = []
        for s in range(sides):
            a = 2 * math.pi * s / sides
            ring.append(bm.verts.new(Vector(P[i] + r * (math.cos(a) * u + math.sin(a) * w))))
        rings.append(ring)
    for i in range(n):
        a, b = rings[i], rings[(i + 1) % n]
        for s in range(sides):
            f = bm.faces.new((a[s], a[(s + 1) % sides], b[(s + 1) % sides], b[s]))
            f.material_index = 1
            f.smooth = True
            for lp, (uu, vv) in zip(f.loops, ((i / n, s / sides), (i / n, (s + 1) / sides), ((i + 1) / n, (s + 1) / sides), ((i + 1) / n, s / sides))):
                lp[uv].uv = (uu, vv)
    # The pendant at the bottom of the U (the front, point 0): a ring through the chain, the stone hanging from it.
    bottom = P[0]
    found = skin.nearest(bottom, 0.05)
    out = found[1] if found is not None else np.array([0.0, 1.0, 0.0])
    down = np.array([0.0, 0.0, -1.0])
    down = down - out * np.dot(down, out)
    down /= np.linalg.norm(down)
    side = np.cross(out, down)
    rr, wire = PENDANT["ring"], PENDANT["ring_wire"]
    ring_centre = bottom + down * rr
    segs = 10
    ring_rings = []
    for k in range(segs):
        a = 2 * math.pi * k / segs
        c = ring_centre + rr * (math.cos(a) * -down + math.sin(a) * out)
        tang = -math.sin(a) * -down + math.cos(a) * out
        n1 = c - ring_centre
        n1 /= np.linalg.norm(n1)
        n2 = np.cross(tang, n1)
        ring_rings.append([bm.verts.new(Vector(c + wire * (math.cos(2 * math.pi * s / 4) * n1 + math.sin(2 * math.pi * s / 4) * n2))) for s in range(4)])
    for k in range(segs):
        a, b = ring_rings[k], ring_rings[(k + 1) % segs]
        for s in range(4):
            f = bm.faces.new((a[s], a[(s + 1) % 4], b[(s + 1) % 4], b[s]))
            f.material_index = 1
            f.smooth = True
            for lp in f.loops:
                lp[uv].uv = (0.5, 0.5)
    # The stone: an eight-sided double point, its long axis down her chest, flat against it.
    gw, gl, gd = PENDANT["gem"]
    top = ring_centre + down * rr
    centre = top + down * (gl / 2)
    found = skin.nearest(centre, 0.05)
    if found is not None:
        loc, nrm, _fi, _d = found
        h = float(np.dot(centre - loc, nrm))
        need = gd / 2 + PENDANT["gap"]
        if h < need:
            centre = centre + nrm * (need - h)
    tip_top = bm.verts.new(Vector(centre - down * gl / 2))
    tip_bottom = bm.verts.new(Vector(centre + down * gl / 2))
    girdle = []
    for k in range(8):
        a = 2 * math.pi * k / 8
        girdle.append(bm.verts.new(Vector(centre - down * gl * 0.12 + side * gw / 2 * math.cos(a) + out * gd / 2 * math.sin(a))))
    for k in range(8):
        for tip, order in ((tip_top, (girdle[k], girdle[(k + 1) % 8])), (tip_bottom, (girdle[(k + 1) % 8], girdle[k]))):
            f = bm.faces.new((tip,) + order)
            f.material_index = 0
            f.smooth = False
            for lp in f.loops:
                lp[uv].uv = (0.5, 0.5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new(name + "_new")
    bm.to_mesh(me)
    bm.free()
    return me


def rebuild(obj, body, name="Female"):
    """Puts the new necklace's mesh on obj (its object, modifiers and data name kept) with the skin's weights under
    each point. Returns its point count."""
    skin = _skin(body)
    old = obj.data
    mats = [s.material for s in obj.material_slots]
    gem = next((m for m in mats if m and m.name.startswith("T_gem")), None)
    pewter = next((m for m in mats if m and m.name.startswith("T_pewter")), None)
    me = build_mesh(body, skin, old.name)
    # World to the object's own space.
    inv = obj.matrix_world.inverted()
    for v in me.vertices:
        v.co = inv @ v.co
    me.materials.append(gem)
    me.materials.append(pewter)
    data_name = old.name
    obj.data = me
    bpy.data.meshes.remove(old)
    me.name = data_name
    # Weights: the skin's under each point (cloth_fit's weights, from no weights at all).
    for vg in list(obj.vertex_groups):
        obj.vertex_groups.remove(vg)
    from cloth_fit import weights
    torso = obj.vertex_groups.new(name=f"{name}_Torso")
    torso.add(list(range(len(me.vertices))), 1.0, "REPLACE")
    weights(obj, skin)
    return len(me.vertices)

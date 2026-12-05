"""
Her legwear made again as clean quads on her own skin (2026-12-05): the leggings and tights on every outfit (the bands
T_hose .. T_hose_ankle), so they lie on her like skin and bend as it does.

Before this every dress's seat band (T_hose, her hips and the tops of her thighs) was her old skin's faces copied out
(22,000 faces, triangles and quads from 0.1 mm at her crotch to 1 cm on her hips), the bands down her legs coarse rings
split three ways by cloth_fit, and her T-shirt outfit's leggings (rebuild_cloth.py) thinned triangles. Sat down, the
seat band's uneven faces folded into lumps across her lap and bunched at her crotch.

build(body, garment) makes the legwear as a pair of tights is cut (pants topology):
  - her hips: rings round her middle (TORSO columns), from the waistband (where the garment's own top was, by the way
    round her) down to her crotch (JUNCTION);
  - each leg: rings of LEG points round it from there to the cuff (where the garment's own cuff was), a ring at each of
    the garment's band cuts (measured off its old bands), so every band (and the game's legwear styles and rolled-down
    leggings, which show and hide bands: appearance.ts) ends on a clean ring;
  - the crotch: a seam of SEAM points under her from her mound to the top of her cleft, shared by both legs.
Each point is her skin (cast from inside each leg, or her middle, outwards) GAP out along its normal; over her vulva
and in the cleft of her rear the cloth is eased into a taut sheet (TAUT) kept GAP off her (her vulva's and anus's outer
pieces count as her surface here) and OVER_GAP off the patches drawn on her (cloth_fit's rule). Then:
  - the waistband and cuffs turned under (LIP) and the waistband's seam pressed in (SEAM_PRESS);
  - UVs by the dresses' frame (u: metres round, v: VSCALE a metre up: the bands' 32 px knit tiles);
  - every point takes the skin's bone weights under it (cloth_fit's weights);
  - its stains (<Name>_CumOn<Outfit>_T_hose...) moved to keep their height over the new cloth;
  - the garter belt and straps (T_garter) kept GARTER_GAP out of it.
The roll (T_legroll), the leg warmers and every other piece are left as they are.
"""
import math

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

import cloth_fit

BANDS = ("T_hose", "T_hose_thigh", "T_hose_over", "T_hose_knee", "T_hose_calf", "T_hose_shin", "T_hose_low",
         "T_hose_ankle")
GAP = 0.0025
OVER_GAP = 0.0015
GARTER_GAP = 0.0015
LEG = 48              # points round each leg (1.3 cm apart at the top of her thigh)
TORSO_HALF = 35       # points from her front's middle round one hip to her back's middle (both ends included)
SEAM = LEG - TORSO_HALF   # the crotch seam's own points (shared by both legs)
TORSO = 2 * (TORSO_HALF - 1)
STEP = 0.012          # rings at most this far apart (m)
# ...and over her hips and the tops of her thighs (above FINE_BELOW), where she folds as she sits: the fold across her
# lap is drawn by these points, and at 12 mm rings it came out as a sawtooth in the game.
STEP_FINE = 0.008
FINE_BELOW = 0.8
JUNCTION = 0.95       # her hips' rings come down to here; below, each leg
LEG_TOP = 0.872       # each leg's own rings start here (her thighs apart enough below it)
CROTCH_LOW = 0.886    # the seam's lowest, under her crotch
TAUT = {"passes": 80, "crotch": (0.075, 0.84, 1.0), "cleft": (0.05, 0.86, 1.04)}
# The weights blurred over her crotch (|x|, z from, z to; passes), so no face spans one thigh's weights to the other's.
BLUR = (0.07, 0.84, 1.0, 40)
LIP = (0.0015, 0.005)  # a hem turned under: this far in towards her, this far back up (or down) inside
WAIST_SEAM = (0.055, 0.0006)  # the waistband's seam: this far below the top, pressed in this much
VSCALE = 1.94
VZERO = 0.113
# Her surface for the cloth: her skin and her vulva's and anus's outer pieces; not the patches drawn on her, nor what's
# inside her, nor her eyes and mouth.
INNER = {"T_areola", "T_lingerie", "T_pubic", "T_hair_f", "T_mouth", "T_teeth", "T_teeth_low", "T_tongue", "T_canal",
         "T_anus", "T_hole", "T_nail"}
ARM = ("UpperArm", "ElbowBend", "ForeArm", "ForeTwist", "Hand", "Thumb", "Index", "Middle", "Ring", "Pinky", "Head",
       "Clavicle")


def _ss(a, b, x):
    t = np.clip((np.asarray(x, dtype=float) - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


class Surface:
    """Her outer surface (skin and her crotch's outer pieces), without her arms and hands."""

    def __init__(self, body, name):
        me = body.data
        mats = [m.name if m else "" for m in me.materials]
        self.co = cloth_fit._coords(body)
        arm_groups = {g.index for g in body.vertex_groups if any(f"{name}_{a}" in g.name for a in ARM)}
        armw = np.zeros(len(self.co))
        for v in me.vertices:
            for g in v.groups:
                if g.group in arm_groups:
                    armw[v.index] += g.weight
        self.arm = armw > 0.5
        faces = [p.vertices[:] for p in me.polygons
                 if mats[p.material_index] not in INNER and not all(self.arm[list(p.vertices)])]
        self.tree = BVHTree.FromPolygons([Vector(c) for c in self.co], faces)
        crotch = [p.vertices[:] for p in me.polygons if mats[p.material_index] in ("T_labia", "T_vulva", "T_anus_skin", "T_smalls")]
        self.crotch = BVHTree.FromPolygons([Vector(c) for c in self.co], crotch)
        skinv = np.zeros(len(self.co), bool)
        for p in me.polygons:
            if mats[p.material_index] not in INNER:
                skinv[list(p.vertices)] = True
        self.leg_pts = skinv & ~self.arm
        rig = body.parent if body.parent and body.parent.type == "ARMATURE" else None
        bones = rig.data.bones
        mw = rig.matrix_world
        self.legs = {sx: [np.array(mw @ bones[f"{name}_{b}_{side}"].head_local) for b in ("Thigh", "Shin", "Foot")]
                     for side, sx in (("R", 1), ("L", -1))}

    def cast(self, origin, direction, far=0.5):
        loc, nrm, _i, _d = self.tree.ray_cast(Vector(origin), Vector(direction), far)
        return (None, None) if loc is None else (np.array(loc), np.array(nrm))

    def nearest(self, p, reach=0.08):
        loc, nrm, _i, d = self.tree.find_nearest(Vector(p), reach)
        return (None, None, None) if loc is None else (np.array(loc), np.array(nrm), d)

    def leg_centre(self, z, sx):
        """The middle of her leg's outline at height z: from a point on its bone line, the mid of where 16 rays out
        meet her skin (twice, from the first answer)."""
        c = np.array(self.bone_point(z, sx))
        for _ in range(2):
            hits = []
            for k in range(16):
                a = 2 * math.pi * k / 16
                loc, _n = self.cast(np.array([c[0], c[1], z]), np.array([math.sin(a), math.cos(a), 0.0]), 0.3)
                if loc is not None:
                    hits.append(loc[:2])
            if len(hits) < 8:
                break
            hits = np.array(hits)
            c = (hits.min(0) + hits.max(0)) / 2
        return c

    def bone_point(self, z, sx):
        line = self.legs[sx]
        zs = [p[2] for p in line]
        for (p, q) in zip(line, line[1:]):
            if q[2] <= z <= p[2]:
                t = (p[2] - z) / max(p[2] - q[2], 1e-9)
                r = p + (q - p) * t
                return r[0], r[1]
        p = line[0] if z > zs[0] else line[-1]
        return p[0], p[1]

    def middle_y(self, z):
        sel = self.leg_pts & (np.abs(self.co[:, 2] - z) < 0.008) & (np.abs(self.co[:, 0]) < 0.04)
        pts = self.co[sel]
        return (pts[:, 1].min() + pts[:, 1].max()) / 2


# ---- what the garment had -----------------------------------------------------------------------------------------------

def old_layout(garment):
    """The garment's own legwear: its top by the way round her (24 ways: z), each leg's cuff, and each band cut per leg
    (z), and its old cloth as a BVH (for its stains)."""
    me = garment.data
    mats = [m.name if m else "" for m in me.materials]
    co = cloth_fit._coords(garment)
    band_of = {i: BANDS.index(n) for i, n in enumerate(mats) if n in BANDS}
    vband = {}
    hose_faces = []
    for p in me.polygons:
        b = band_of.get(p.material_index)
        if b is None:
            continue
        hose_faces.append(p.vertices[:])
        for v in p.vertices:
            vband.setdefault(v, set()).add(b)
    present = sorted({b for s in vband.values() for b in s})
    cuts = {}
    gaps = {}
    for side, sx in (("R", 1), ("L", -1)):
        cuts[side] = {}
        # The bands this leg has (a dress may leave one out on one leg), each with the next one down.
        here = sorted({b for v, s in vband.items() if co[v, 0] * sx > 0.02 and co[v, 2] < 0.86 for b in s} | {0})
        gaps[side] = []
        for b in here[:-1]:
            nxt = here[here.index(b) + 1]
            vs = [v for v, s in vband.items() if b in s and nxt in s and co[v, 0] * sx > 0]
            if vs:
                cuts[side][nxt] = float(np.median(co[vs, 2]))
                continue
            # No ring between them: a gap in the legwear (the priestess's tights are open over her right thigh). The
            # band below starts at its own top; the one above ends at its own bottom; nothing between.
            mine_b = np.array([co[v, 2] for v, s in vband.items() if b in s and co[v, 0] * sx > 0.02 and co[v, 2] < 0.86])
            mine_n = np.array([co[v, 2] for v, s in vband.items() if nxt in s and co[v, 0] * sx > 0.02])
            if len(mine_b) and len(mine_n):
                top_n = float(np.median(mine_n[mine_n > mine_n.max() - 0.015]))
                low_b = float(np.median(mine_b[mine_b < mine_b.min() + 0.015]))
                cuts[side][nxt] = top_n
                gaps[side].append((top_n, low_b))
    # Open edges: the top (above 0.8) and the cuffs (below 0.3).
    edge_count = {}
    for f in hose_faces:
        for a, b in zip(f, f[1:] + f[:1]):
            k = (min(a, b), max(a, b))
            edge_count[k] = edge_count.get(k, 0) + 1
    open_v = {v for k, c in edge_count.items() if c == 1 for v in k}
    # Its top by the way round her: the highest of its seat band each way (a hem turned under lies below it, so this
    # finds the same line again on legwear made by this script), eased round her.
    seat = np.array([v for v, s in vband.items() if 0 in s and co[v, 2] > 0.8])
    ways = 24
    tz = np.full(ways, np.nan)
    if len(seat):
        tp = co[seat]
        ang = np.arctan2(tp[:, 0], tp[:, 1]) % (2 * math.pi)
        k = (ang / (2 * math.pi) * ways).astype(int) % ways
        for w in range(ways):
            sel = tp[k == w, 2]
            if len(sel):
                tz[w] = sel.max()
    ok = ~np.isnan(tz)
    if ok.any():
        idx = np.arange(ways)
        tz = np.interp(idx, idx[ok], tz[ok], period=ways)
        for _ in range(3):
            tz = (np.roll(tz, 1) + 2 * tz + np.roll(tz, -1)) / 4
    # Each cuff: the lowest of its ankle band (a cuff turned under lies above it).
    cuff = {}
    ankle = BANDS.index("T_hose_ankle")
    for side, sx in (("R", 1), ("L", -1)):
        vs = [v for v, s in vband.items() if ankle in s and co[v, 0] * sx > 0]
        cuff[side] = float(co[vs, 2].min()) if vs else None
    tree = BVHTree.FromPolygons([Vector(c) for c in co], hose_faces) if hose_faces else None
    return {"top": tz, "cuff": cuff, "cuts": cuts, "gaps": gaps, "bands": present, "tree": tree}


# ---- the new legwear ----------------------------------------------------------------------------------------------------

def _ring_levels(top, bottom, fixed):
    """Heights from top down to bottom, through every fixed one, no two more than STEP apart."""
    marks = sorted({top, bottom, *[f for f in fixed if bottom < f < top]}, reverse=True)
    out = [marks[0]]
    for a, b in zip(marks, marks[1:]):
        step = STEP_FINE if b >= FINE_BELOW - 1e-6 else STEP
        n = max(1, int(math.ceil((a - b) / step)))
        out += [a + (b - a) * k / n for k in range(1, n + 1)]
    return out


def build_points(surf, layout):
    """The pants grid: points (n, 3), outward normals, quads (as point indices, with their band), and each point's
    role. Returns a dict."""
    P, N = [], []

    def add(p, n):
        P.append(np.asarray(p, float))
        N.append(np.asarray(n, float))
        return len(P) - 1

    quads = []  # (a, b, c, d, band)
    top_z = layout["top"]
    ways = len(top_z)
    # Her hips: TORSO columns at angles phi (0 her front, +x her right), rings from the top down to JUNCTION.
    phis = np.arange(TORSO) * 2 * math.pi / TORSO
    tops = np.interp(phis / (2 * math.pi) * ways, np.arange(ways + 1), np.append(top_z, top_z[0]))
    nrings = max(2, int(math.ceil((tops.max() - JUNCTION) / STEP_FINE)) + 1)
    torso = []
    for r in range(nrings):
        ring = []
        for k, phi in enumerate(phis):
            z = tops[k] + (JUNCTION - tops[k]) * r / (nrings - 1)
            d = np.array([math.sin(phi), math.cos(phi), 0.0])
            o = np.array([0.0, surf.middle_y(z), z])
            loc, nrm = surf.cast(o, d)
            if loc is None:
                loc, nrm, _ = surf.nearest(o + d * 0.15, 0.2)
            ring.append(add(loc + nrm * GAP, nrm))
        torso.append(ring)
    for r in range(nrings - 1):
        for k in range(TORSO):
            a, b = torso[r][k], torso[r][(k + 1) % TORSO]
            c, d = torso[r + 1][(k + 1) % TORSO], torso[r + 1][k]
            quads.append((a, d, c, b, 0))
    last = torso[-1]
    front, back = last[0], last[TORSO // 2]
    # The crotch seam: SEAM points under her from her mound to her cleft, on her middle line.
    yf, yb = P[front][1], P[back][1]
    seam = []
    for k in range(1, SEAM + 1):
        s = k / (SEAM + 1)
        y = yf + (yb - yf) * s
        z = JUNCTION - (JUNCTION - CROTCH_LOW) * math.sin(math.pi * s) ** 0.6
        loc, nrm, _i, _d = surf.crotch.find_nearest(Vector((0.0, y, z)), 0.1)
        loc = np.array(loc) if loc is not None else np.array([0.0, y, z])
        nrm = np.array(nrm) if nrm is not None else np.array([0.0, 0.0, -1.0])
        if nrm[2] > 0:
            nrm = -nrm
        seam.append(add(loc + nrm * GAP, nrm))
    legs = {}
    for side, sx in (("R", 1), ("L", -1)):
        # Her hip's half of the junction ring, front to back round her outside, then the seam back to the front.
        half = [last[k] for k in range(0, TORSO // 2 + 1)] if sx > 0 else [last[(-k) % TORSO] for k in range(0, TORSO // 2 + 1)]
        loop = half + seam[::-1]
        c0 = surf.leg_centre(LEG_TOP, sx)
        psi = np.array([math.atan2(P[i][0] - c0[0], P[i][1] - c0[1]) for i in loop])
        psi = np.unwrap(psi)
        if psi[-1] < psi[0]:
            psi = psi[::-1]
            loop = loop[::-1]
        cuts = layout["cuts"][side]
        cuff = layout["cuff"][side] or 0.1
        gaps = layout.get("gaps", {}).get(side, [])
        levels = _ring_levels(LEG_TOP, cuff, list(cuts.values()) + [hi for _lo, hi in gaps] + [FINE_BELOW])
        # From the junction loop down to LEG_TOP: rings eased between, laid onto her.
        trans = 4
        rings = [loop]
        start = []
        for i, a in enumerate(psi):
            d = np.array([math.sin(a), math.cos(a), 0.0])
            loc, nrm = surf.cast(np.array([c0[0], c0[1], LEG_TOP]), d)
            if loc is None:
                loc, nrm, _ = surf.nearest(np.array([c0[0], c0[1], LEG_TOP]) + d * 0.08)
            start.append((loc, nrm))
        for t in range(1, trans):
            ring = []
            for i, idx in enumerate(loop):
                q = P[idx] + (start[i][0] + start[i][1] * GAP - P[idx]) * t / trans
                loc, nrm, _ = surf.nearest(q, 0.05)
                ring.append(add(loc + nrm * GAP, nrm) if loc is not None else add(q, N[idx]))
            rings.append(ring)
        uniform = psi[0] + (np.arange(LEG) / LEG) * 2 * math.pi
        ring_z = []
        for j, z in enumerate(levels):
            c = surf.leg_centre(z, sx)
            # The points' ways round the leg eased from the junction's to even over the first 12 rings.
            w = min(1.0, j / 12)
            ang = psi + (uniform - psi) * w
            ring = []
            for a in ang:
                d = np.array([math.sin(a), math.cos(a), 0.0])
                loc, nrm = surf.cast(np.array([c[0], c[1], z]), d, 0.3)
                if loc is None:
                    loc, nrm, _ = surf.nearest(np.array([c[0], c[1], z]) + d * 0.06)
                ring.append(add(loc + nrm * GAP, nrm))
            rings.append(ring)
            ring_z.append(z)
        # Band of each ring gap, by its upper ring's height.
        cut_list = sorted(((z, b) for b, z in cuts.items()), reverse=True)

        def band_at(z):
            band = 0
            for cz, b in cut_list:
                if z <= cz + 1e-6:
                    band = b
            return band

        for r in range(len(rings) - 1):
            upper_z = ring_z[r - trans] if r >= trans else LEG_TOP + 1
            band = band_at(upper_z - 1e-4) if r >= trans else 0
            if any(lo + 1e-4 < upper_z <= hi + 1e-4 for lo, hi in gaps):
                continue
            for k in range(LEG):
                a, b = rings[r][k], rings[r][(k + 1) % LEG]
                c, d = rings[r + 1][(k + 1) % LEG], rings[r + 1][k]
                quads.append((a, d, c, b, band))
        legs[side] = rings
    return {"P": np.array(P), "N": np.array(N), "quads": quads, "torso": torso, "legs": legs, "seam": seam}


def make_mesh(grid, garment, surf, skin):
    """The grid as a mesh object with the garment's materials, lips at its hems, the crotch and cleft taut, kept off
    her, with UVs. Returns the object (not linked to her collection)."""
    P, quads = grid["P"].copy(), grid["quads"]
    mats = [m.name if m else "" for m in garment.data.materials]
    bm = bmesh.new()
    verts = [bm.verts.new(p) for p in P]
    bm.verts.ensure_lookup_table()
    for a, b, c, d, band in quads:
        try:
            f = bm.faces.new((verts[a], verts[b], verts[c], verts[d]))
        except ValueError:
            continue
        f.material_index = mats.index(BANDS[band]) if BANDS[band] in mats else mats.index("T_hose")
        f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.normal_update()
    # Faces must face out of her: flip all if most face in.
    out = sum(1 for f in bm.faces if surf.nearest(f.calc_center_median())[1] is not None and
              np.dot(np.array(f.normal), surf.nearest(f.calc_center_median())[1]) > 0)
    if out < len(bm.faces) / 2:
        bmesh.ops.reverse_faces(bm, faces=list(bm.faces))
        bm.normal_update()
    # Taut over her crotch and in her cleft: each point eased to its neighbours' middle, pushed back out each pass.
    co = np.array([v.co[:] for v in bm.verts])
    half_c, lo_c, hi_c = TAUT["crotch"]
    half_b, lo_b, hi_b = TAUT["cleft"]
    crotch = (1 - _ss(half_c * 0.6, half_c, np.abs(co[:, 0]))) * _ss(lo_c, lo_c + 0.02, co[:, 2]) * (1 - _ss(hi_c - 0.03, hi_c, co[:, 2]))
    cleft = (1 - _ss(half_b * 0.5, half_b, np.abs(co[:, 0]))) * _ss(lo_b, lo_b + 0.02, co[:, 2]) * (1 - _ss(hi_b - 0.03, hi_b, co[:, 2])) * (co[:, 1] < 0.02)
    fade = np.maximum(crotch, cleft)
    nbr = [[e.other_vert(v).index for e in v.link_edges] for v in bm.verts]
    boundary = np.array([v.is_boundary for v in bm.verts])
    move = np.nonzero((fade > 0.01) & ~boundary)[0]
    for _ in range(TAUT["passes"]):
        mid = np.array([co[nbr[i]].mean(0) for i in move])
        co[move] += (mid - co[move]) * 0.5 * fade[move][:, None]
        for i in move:
            loc, nrm, _d = surf.nearest(co[i], 0.05)
            if loc is None:
                continue
            h = float(np.dot(co[i] - loc, nrm))
            if h < GAP:
                co[i] += nrm * (GAP - h)
    for v in bm.verts:
        v.co = co[v.index]
    # The waistband's seam pressed in.
    torso = grid["torso"]
    if len(torso) > 6:
        top_z = np.array([co[i, 2] for i in torso[0]])
        for r, ring in enumerate(torso):
            dz = np.mean(top_z - co[ring, 2])
            if abs(dz - WAIST_SEAM[0]) < STEP / 2:
                for i in ring:
                    loc, nrm, _d = surf.nearest(co[i])
                    if loc is not None:
                        bm.verts[i].co = Vector(co[i] - nrm * WAIST_SEAM[1])
                break
    # Hems turned under: the waistband and both cuffs.
    bm.normal_update()
    hems = [(torso[0], -1.0)] + [(grid["legs"][s][-1], 1.0) for s in ("R", "L")]
    for ring, up in hems:
        bm.verts.ensure_lookup_table()
        ring_v = [bm.verts[i] for i in ring]
        inner = []
        for v in ring_v:
            p = np.array(v.co[:])
            n = np.array(v.normal[:])
            inner.append(bm.verts.new(p - n * LIP[0] + np.array([0, 0, up * LIP[1]])))
        mat = ring_v[0].link_faces[0].material_index
        k = len(ring_v)
        for j in range(k):
            a, b = ring_v[j], ring_v[(j + 1) % k]
            c, d = inner[(j + 1) % k], inner[j]
            try:
                f = bm.faces.new((a, d, c, b))
            except ValueError:
                continue
            f.material_index = mat
            f.smooth = True
    bm.normal_update()
    # The rolled edge's faces point the right way (out of the hem, round to the inside).
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    flip = sum(1 for f in bm.faces if f.is_valid and surf.nearest(f.calc_center_median())[1] is not None and
               np.dot(np.array(f.normal), surf.nearest(f.calc_center_median())[1]) < 0)
    if flip > len(bm.faces) / 2:
        bmesh.ops.reverse_faces(bm, faces=list(bm.faces))
    # UVs: u metres round (each ring's own arc), v by height (the dresses' frame for the bands' tiles).
    uv = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        c = f.calc_center_median()
        for loop in f.loops:
            p = loop.vert.co
            # Round her: the angle round her middle (hips) or round her leg, as a length.
            if p.z > JUNCTION - 0.01:
                ang = math.atan2(p.x, p.y - 0.0)
                rad = 0.17
            else:
                cx = 0.1 if c.x > 0 else -0.1
                ang = math.atan2(p.x - cx, p.y)
                rad = 0.07
            ang_c = math.atan2(c.x - (0 if p.z > JUNCTION - 0.01 else (0.1 if c.x > 0 else -0.1)), c.y)
            # One face's corners kept on one side of the seam at her back.
            if ang - ang_c > math.pi:
                ang -= 2 * math.pi
            elif ang_c - ang > math.pi:
                ang += 2 * math.pi
            loop[uv].uv = (ang * rad, VSCALE * (p.z - VZERO))
    me = bpy.data.meshes.new(f"{garment.data.name}_legwear_new")
    bm.to_mesh(me)
    bm.free()
    for m in garment.data.materials:
        me.materials.append(m)
    obj = bpy.data.objects.new(f"{garment.name}_legwear_new", me)
    bpy.context.scene.collection.objects.link(obj)
    obj.matrix_world = garment.matrix_world.copy()
    return obj


def keep_clear(obj, surf, skin, passes=4):
    """Every corner, edge middle and face middle GAP off her surface and OVER_GAP off the patches on her."""
    me = obj.data
    co = cloth_fit._coords(obj)
    edges = cloth_fit._edges(me)
    faces = [np.array(p.vertices[:]) for p in me.polygons]
    moved_total = 0
    for _ in range(passes):
        push = np.zeros_like(co)
        hits = np.zeros(len(co))
        samples = [((i,), co[i]) for i in range(len(co))]
        samples += [((a, b), (co[a] + co[b]) / 2) for a, b in edges]
        samples += [(tuple(f), co[f].mean(0)) for f in faces]
        for corners, q in samples:
            loc, nrm, _d = surf.nearest(q, 0.05)
            if loc is None:
                continue
            h = float(np.dot(q - loc, nrm))
            need = nrm * (GAP - h) if h < GAP else None
            if h < GAP + 0.01:
                ov = skin.over_height(q, nrm)
                if ov is not None and -0.01 < ov[0] < OVER_GAP:
                    more = ov[1] * (OVER_GAP - ov[0])
                    if need is None or np.linalg.norm(more) > np.linalg.norm(need):
                        need = more
            if need is not None:
                for c in corners:
                    push[c] += need
                    hits[c] += 1
        m = hits > 0
        if not m.any():
            break
        co[m] += push[m] / hits[m][:, None]
        moved_total = int(m.sum())
    cloth_fit._set_coords(obj, co)
    return moved_total


def skin_weights(obj, skin, body):
    """Every point the skin's bone weights at the nearest place on her (cloth_fit's), at most four bones."""
    co = cloth_fit._coords(obj)
    groups = {}
    for i, p in enumerate(co):
        loc, _nrm, fi, _d = skin.tree.find_nearest(Vector(p), 0.2)
        if loc is None:
            continue
        w = skin.weights_at(np.array(loc), fi)
        top = np.argsort(w)[-4:]
        row = np.zeros_like(w)
        row[top] = w[top]
        row[row < 0.004] = 0
        s = row.sum()
        for k in np.nonzero(row > 0)[0]:
            gname = skin.names[k]
            if gname not in groups:
                groups[gname] = obj.vertex_groups.get(gname) or obj.vertex_groups.new(name=gname)
            groups[gname].add([i], float(row[k] / s), "REPLACE")


def blur_crotch(obj):
    """The weights over her crotch blurred (BLUR), the rest held."""
    me = obj.data
    co = cloth_fit._coords(obj)
    half, lo, hi, passes = BLUR
    names = [g.name for g in obj.vertex_groups]
    W = np.zeros((len(co), len(names)))
    for v in me.vertices:
        for g in v.groups:
            W[v.index, g.group] = g.weight
    # Over her crotch, not under her rear (the cloth there lies on her as her skin moves).
    fade = (1 - _ss(half * 0.6, half, np.abs(co[:, 0]))) * _ss(lo, lo + 0.02, co[:, 2]) * (1 - _ss(hi - 0.02, hi, co[:, 2]))
    fade *= _ss(0.0, 0.03, co[:, 1])
    edges = cloth_fit._edges(me)
    a, b = edges[:, 0], edges[:, 1]
    n = len(co)
    deg = np.bincount(a, minlength=n) + np.bincount(b, minlength=n)
    for _ in range(passes):
        s = np.zeros_like(W)
        np.add.at(s, a, W[b])
        np.add.at(s, b, W[a])
        mean = s / np.maximum(deg, 1)[:, None]
        W = W + (mean - W) * (0.5 * fade)[:, None]
    touched = np.nonzero(fade > 0.01)[0]
    for k in touched:
        row = W[k].copy()
        top = np.argsort(row)[-4:]
        keep = np.zeros_like(row)
        keep[top] = row[top]
        keep[keep < 0.004] = 0
        W[k] = keep / max(keep.sum(), 1e-9)
    idx = [int(i) for i in touched]
    for c, g in enumerate(obj.vertex_groups):
        g.remove(idx)
        for k in idx:
            if W[k, c] > 0:
                g.add([k], float(W[k, c]), "REPLACE")
    return len(idx)


def carry_stains(stains, old_tree, new_obj):
    """Each stain point kept at its height over the cloth: over the old cloth's nearest place, then over the new's."""
    co = cloth_fit._coords(new_obj)
    faces = [p.vertices[:] for p in new_obj.data.polygons]
    new_tree = BVHTree.FromPolygons([Vector(c) for c in co], faces)
    moved = {}
    for st in stains:
        sco = cloth_fit._coords(st)
        n = 0
        for i, p in enumerate(sco):
            loc, nrm, _f, d = old_tree.find_nearest(Vector(p), 0.03)
            if loc is None:
                continue
            h = (Vector(p) - loc).dot(nrm)
            loc2, nrm2, _f2, _d2 = new_tree.find_nearest(loc, 0.03)
            if loc2 is None:
                continue
            if nrm2.dot(nrm) < 0:
                nrm2 = -nrm2
            sco[i] = np.array(loc2 + nrm2 * abs(h))
            n += 1
        cloth_fit._set_coords(st, sco)
        moved[st.name] = n
    return moved


def clear_garter(garment, new_obj):
    """The garter belt and straps kept GARTER_GAP out of the new cloth."""
    me = garment.data
    mats = [m.name if m else "" for m in me.materials]
    if "T_garter" not in mats:
        return 0
    gi = mats.index("T_garter")
    gv = sorted({v for p in me.polygons if p.material_index == gi for v in p.vertices})
    co = cloth_fit._coords(new_obj)
    tree = BVHTree.FromPolygons([Vector(c) for c in co], [p.vertices[:] for p in new_obj.data.polygons])
    gco = cloth_fit._coords(garment)
    n = 0
    for v in gv:
        loc, nrm, _f, _d = tree.find_nearest(Vector(gco[v]), 0.01)
        if loc is None:
            continue
        h = (Vector(gco[v]) - loc).dot(nrm)
        if h < GARTER_GAP:
            gco[v] = np.array(Vector(gco[v]) + nrm * (GARTER_GAP - h))
            n += 1
    cloth_fit._set_coords(garment, gco)
    return n


def replace_legwear(garment, new_obj):
    """The garment's old legwear bands out (faces, and points only they used), the new in (joined)."""
    me = garment.data
    mats = [m.name if m else "" for m in me.materials]
    band_slots = {i for i, n in enumerate(mats) if n in BANDS}
    bm = bmesh.new()
    bm.from_mesh(me)
    old = [f for f in bm.faces if f.material_index in band_slots]
    own = [v for v in {v for f in old for v in f.verts} if all(g.material_index in band_slots for g in v.link_faces)]
    removed = (len(old), len(own))
    bmesh.ops.delete(bm, geom=own, context="VERTS")
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.is_valid and f.material_index in band_slots], context="FACES_ONLY")
    bm.to_mesh(me)
    bm.free()
    me.update()
    view = bpy.context.view_layer
    hidden = garment.hide_get()
    garment.hide_set(False)
    for o in view.objects:
        o.select_set(False)
    garment.select_set(True)
    new_obj.select_set(True)
    view.objects.active = garment
    with bpy.context.temp_override(active_object=garment, selected_editable_objects=[garment, new_obj],
                                   selected_objects=[garment, new_obj]):
        bpy.ops.object.join()
    garment.hide_set(hidden)
    return removed


def build(body, garment, objects=(), name="Female"):
    """Makes the garment's legwear again (see the module). Returns a report."""
    surf = Surface(body, name)
    skin = cloth_fit.Skin(body)
    layout = old_layout(garment)
    grid = build_points(surf, layout)
    obj = make_mesh(grid, garment, surf, skin)
    report = {"top": [round(float(z), 3) for z in layout["top"][::6]], "cuff": layout["cuff"],
              "cuts": {s: {BANDS[b]: round(z, 3) for b, z in c.items()} for s, c in layout["cuts"].items()}}
    report["cleared"] = keep_clear(obj, surf, skin)
    skin_weights(obj, skin, body)
    report["blurred"] = blur_crotch(obj)
    stains = [o for o in cloth_fit.stains_of(garment, objects, name) if "_T_hose" in o.name]
    if stains and layout["tree"] is not None:
        report["stains"] = len(carry_stains(stains, layout["tree"], obj))
    report["garter_cleared"] = clear_garter(garment, obj)
    report["faces"] = len(obj.data.polygons)
    report["points"] = len(obj.data.vertices)
    sizes = [len(p.vertices) for p in obj.data.polygons]
    report["quads"] = round(sizes.count(4) / max(1, len(sizes)), 3)
    report["removed_faces_points"] = replace_legwear(garment, obj)
    return report

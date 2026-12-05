"""
Her underwear's patch (T_lingerie) and pubic patch (T_pubic) made again from her skin as it is (2026-12-05), the way
build_world lays them on a build (add_lingerie, add_pubes): her own skin's faces, copied a set height out along its
normals, so each patch has her skin's points, its weights and its per-cup keys, and bends exactly as she does.

Why: both were copied from a swap build's body (real_heroin's, overlays.py, 2026-11-20) and laid onto her sculpt
(overlays_refit.py), so they kept that build's coarse faces (6 mm, up to 5 cm on the pubic patch) over her finer
skin: they bridged her cleft, crumpled into overlapping slivers over her sacrum and crotch, folded so 890 of the
underwear's triangles faced into her (dark triangles on her upper back, in her armpits and down her sides), and kept
the bust weights her skin had lost at her armpits (shoulder_bones.py), so they tore out of her skin as her arm rose.
The game hides them while she's nude and gives them her skin's weights as it loads (appearance.ts
skinWeightsOnto), but drew the folds as holes in her bra and briefs, and Blender showed all of it.

rebuild(body, which):
  1. The old patch (its faces and its own points) goes.
  2. Her skin's faces in the patch's frame (build_world's: LINGERIE_SKINS and her vulva's grid from LINGERIE_BOTTOM
     to LINGERIE_REACH, not her arms, hands or head; for the pubic patch the front of her mound, PUBES_REACH) are
     copied out by the patch's lift along her skin's normal, every point with all of its skin point's data (weights,
     bust keys, skin detail, the vulva's attributes).
     Where her skin closes on itself (her cleft, between her thighs) a point goes out only to a third of the gap, so
     the patch follows her into the cleft without passing the other side's.
  3. The holes it has over her vulva and anus (their faces aren't skin) are closed with a fine membrane (FILL_EDGE),
     eased smooth from its rim and kept its lift out from whatever of her lies under it, as briefs lie over them; its
     points take the data of the body point nearest them.
  4. UVs: build_world's flat frames over her body mapped onto the built one's by landmarks, as overlays_refit.py drew
     them (the game draws the styles by them: lingerie.ts, pubes.ts); Paint UV clear.
     Custom normals: her skin's own stay; the patch's are left to Blender (smooth, as her skin's).

Run on the master with tarven_bridge/overlay_rebuild.py. Her body is kept through merges (tarven_keep), so it stays.
"""
import bmesh
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

# Her arms, hands, fingers and head aren't the patch's (build_world's LINGERIE_SKIPS, with the bones her hands and
# shoulders have now).
SKIPS = ("UpperArm", "ForeArm", "ForeTwist", "Hand", "Thumb", "Index", "Middle", "Ring", "Pinky", "Head")
# Where the patch's skin closes on itself, a point goes at most this share of the way to the other side.
GAP_SHARE = 1 / 3
# The membrane over her vulva and anus: edges about this long, eased this many passes, kept LIFT off her.
FILL_EDGE = 0.004
FILL_PASSES = 40
MEMBRANE_BLUR = 30
# A hole in the copied skin is closed if its middle is this near her middle line and below this height (her vulva and
# anus; never a neckline, armhole or leg opening).
FILL_MID = 0.05
FILL_BELOW = 1.0
# Her vulva's and anus's own pieces (not skin): the copied skin within OPENING_BAND of them is taken back before the
# holes are closed.
OPENINGS = ("T_labia", "T_canal", "T_anus", "T_anus_skin", "T_hole")
# Her vulva's grid (add_vulva) is the skin of her mound and outer lips: the patches copy it as skin, up to OPENINGS.
VULVA_SKIN = ("T_vulva",)
OPENING_BAND = 0.006
# ...and the rim tidied (faces hanging on by a corner or sticking out by two sides) within OPENING_TIDY of them.
OPENING_TIDY = 0.02
PAINT_CLEAR = (-100.0, -100.0)
# Set on her body once the patches are rebuilt: they face out of her by construction (copies of her skin), and
# cloth_fit.overlay_normals, which judges by the nearest skin face, would wrongly turn ~600 of them (over her vulva,
# where her skin isn't "skin" to it, and in her armpit creases), so cloth_refit.py skips it.
REBUILT_PROP = "tarven_overlays_rebuilt"
# The old built body's landmarks the game's frames were measured on (overlays_refit.py): the top of its cleft and the
# bottom of its crotch (both 0.746 m: its vulva tucked under it) and its right nipple (lingerie.ts NIPPLE).
CLEFT = 0.746
NIPPLE = (0.078, 1.149)
# The underwear's patch reaches over the tops of her shoulders to the base of her neck (as it did), past its UV frame's
# top (LINGERIE_TOP, 1.4 m: the game's texture clamps there, so a bra's straps run on over her shoulders). Cut at
# 1.4 it ended in a ragged line along her shoulders' flat tops; at 1.43 it ends round her neck.
LINGERIE_REACH = 1.43
RIM_PASSES = 3
# The pubic patch covers what it did on her sculpt (2026-12-05: x within 0.106 m of her middle, z 0.847-1.086 m): her
# mound sits higher than on the build build_world's frame (PUBES_BOTTOM..TOP, 0.68-0.96) was measured on. Its UVs
# keep that frame (the game draws by it, pubes.ts); above its top the game's texture clamps, as it did.
PUBES_REACH = (0.106, 0.845, 1.087)


def landmarks(bm, mats):
    """How her body maps onto the old built body's metres that the game's frames are measured in (as overlays_refit.py
    found them): across by her nipple's x, up by her nipple's height over the bottom of her crotch, and the top of her
    cleft and the bottom of her crotch (her labia's highest point on her middle line, and lowest)."""
    labia = mats.index("T_labia")
    areola = mats.index("T_areola")
    lab = {v for f in bm.faces if f.material_index == labia for v in f.verts}
    mid = [v.co for v in lab if abs(v.co.x) < 0.003]
    cleft_z = max(c.z for c in mid)
    crotch_z = min(v.co.z for v in lab)
    disc = [v.co for f in bm.faces if f.material_index == areola for v in f.verts if v.co.x > 0]
    nipple_x = sum(c.x for c in disc) / len(disc)
    nipple_z = sum(c.z for c in disc) / len(disc)
    return {"across": NIPPLE[0] / nipple_x, "up": (NIPPLE[1] - CLEFT) / (nipple_z - crotch_z),
            "cleft_z": cleft_z, "crotch_z": crotch_z}


def frames(bw, marks):
    """Each patch: its material, lift, which skin faces it copies, and its UV for a point (at a face facing back). The
    UVs are build_world's frames (lingerie.ts LINGERIE_FRAME, pubes.ts PUBIC_FRAME) over her body mapped onto the
    built one's by `marks` (landmarks), as overlays_refit.py drew them, so the game's drawing lands where it did."""
    across, up = marks["across"], marks["up"]

    def lingerie_uv(co, back):
        u = 0.5 + co.x * across / (2 * bw.LINGERIE_HALF)
        z = CLEFT + (co.z - marks["crotch_z"]) * up
        return ((u + (1 if back else 0)) / 2, (z - bw.LINGERIE_BOTTOM) / (bw.LINGERIE_TOP - bw.LINGERIE_BOTTOM))

    def pubes_uv(co, back):
        z = CLEFT + (co.z - marks["cleft_z"]) * up
        return (0.5 + co.x * across / (2 * bw.PUBES_HALF), (z - bw.PUBES_BOTTOM) / (bw.PUBES_TOP - bw.PUBES_BOTTOM))

    def lingerie_takes(f, c):
        return bw.LINGERIE_BOTTOM < c.z < LINGERIE_REACH

    def pubes_takes(f, c):
        # build_world's add_pubes (the front of her, facing forwards), over the stretch the patch lay on her sculpt.
        half, bottom, top = PUBES_REACH
        return f.normal.y > 0.25 and c.y > 0.02 and abs(c.x) < half and bottom < c.z < top

    return {
        "T_lingerie": {"lift": bw.LINGERIE_LIFT, "skins": bw.LINGERIE_SKINS + VULVA_SKIN, "takes": lingerie_takes, "uv": lingerie_uv,
                       "close": True},
        # Her pubic hair is drawn on her skin round her vulva, not over it: no membrane.
        "T_pubic": {"lift": bw.PUBES_LIFT, "skins": bw.LINGERIE_SKINS + VULVA_SKIN, "takes": pubes_takes, "uv": pubes_uv,
                    "close": False},
    }


def _loops(edges):
    """Boundary edges joined into closed loops of verts."""
    nxt = {}
    for e in edges:
        a, b = e.verts
        nxt.setdefault(a, []).append(b)
        nxt.setdefault(b, []).append(a)
    seen, out = set(), []
    for start in nxt:
        if start in seen:
            continue
        loop, prev, cur = [start], None, start
        seen.add(start)
        while True:
            options = [v for v in nxt[cur] if v is not prev and v not in seen]
            if not options:
                break
            prev, cur = cur, options[0]
            seen.add(cur)
            loop.append(cur)
        out.append(loop)
    return out


def rebuild(body, which, bw, name="Female"):
    """Makes the patch `which` ("T_lingerie" or "T_pubic") again from her skin (see the module). Returns a report."""
    me = body.data
    mats = [m.name if m else "" for m in me.materials]
    slot = mats.index(which)
    overlay_slots = {i for i, n in enumerate(mats) if n in ("T_lingerie", "T_pubic", "T_areola")}
    skipped = {g.index for g in body.vertex_groups if any(f"{name}_{s}" in g.name for s in SKIPS)}
    custom = me.has_custom_normals
    temp = "_overlay_rebuild_normal"
    if custom:
        cn = np.array([n.vector[:] for n in me.corner_normals])
        me.attributes.new(temp, "FLOAT_VECTOR", "CORNER").data.foreach_set("vector", cn.ravel())

    bm = bmesh.new()
    bm.from_mesh(me)
    deform = bm.verts.layers.deform.active
    uv = bm.loops.layers.uv["UVMap"]
    paint = bm.loops.layers.uv.get("Paint")
    marks = landmarks(bm, mats)
    spec = frames(bw, marks)[which]
    skins = {i for i, n in enumerate(mats) if n in spec["skins"]}
    # 1. The old patch out.
    old = [f for f in bm.faces if f.material_index == slot]
    own = {v for f in old for v in f.verts if all(g.material_index == slot for g in v.link_faces)}
    report = {"old_faces": len(old), "frame": {k: round(v, 4) for k, v in marks.items()}}
    bmesh.ops.delete(bm, geom=list(own), context="VERTS")
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.is_valid and f.material_index == slot], context="FACES_ONLY")
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    bm.normal_update()

    # Her body as it lies (not the patches): for the gap to the other side, and the membrane's clearance.
    body_faces = [f for f in bm.faces if f.material_index not in overlay_slots]
    tree = BVHTree.FromPolygons([v.co.copy() for v in bm.verts], [[v.index for v in f.verts] for f in body_faces])

    # 2. Her skin's faces copied out.
    def limb(v):
        return sum(w for g, w in v[deform].items() if g in skipped) > 0.5

    faces = [f for f in bm.faces if f.material_index in skins and spec["takes"](f, f.calc_center_median())
             and not any(limb(v) for v in f.verts)]
    lift = spec["lift"]
    copies, clamped = {}, 0
    for f in faces:
        for v in f.verts:
            if v in copies:
                continue
            n = v.normal
            hit = tree.ray_cast(v.co + n * 1e-5, n, 3 * lift / GAP_SHARE)
            out = lift
            if hit[0] is not None:
                out = min(lift, hit[3] * GAP_SHARE)
                clamped += 1
            c = bm.verts.new(v.co + n * out, v)
            copies[v] = c
    new_faces = []
    for f in faces:
        nf = bm.faces.new([copies[v] for v in f.verts], f)
        nf.material_index = slot
        nf.smooth = True
        new_faces.append(nf)
    report["faces"] = len(new_faces)
    report["points_held_in_gaps"] = clamped
    # Its edges (neckline, armholes, legs) run along her skin's faces, cut where a face's middle crosses the frame or her
    # arm's or head's weight: faces sticking out of the edge by two sides (the teeth of a saw) go, a few passes.
    for _ in range(RIM_PASSES):
        patch = set(new_faces)
        teeth = [f for f in new_faces if sum(1 for e in f.edges if sum(1 for g in e.link_faces if g in patch) == 1) >= 2]
        if not teeth:
            break
        bmesh.ops.delete(bm, geom=teeth, context="FACES")
        new_faces = [f for f in new_faces if f.is_valid]

    # 3. The holes over her vulva and anus closed: first the copied skin within OPENING_BAND of them taken back, so
    # each has one clean rim (round them her skin is cut by the vulva's and anus's own pieces into slivers and
    # islands), with no point on the rim more than twice and no face hanging on by a corner.
    openings = [f for f in bm.faces if mats[f.material_index] in OPENINGS]
    report["openings"] = len(openings)
    if openings:
        bm.verts.index_update()
        otree = BVHTree.FromPolygons([v.co.copy() for v in bm.verts], [[v.index for v in f.verts] for f in openings])
        cut = [f for f in new_faces if otree.find_nearest(f.calc_center_median(), OPENING_BAND)[0] is not None]
        bmesh.ops.delete(bm, geom=cut, context="FACES")
        new_faces = [f for f in new_faces if f.is_valid]
        for _ in range(20):
            patch = set(new_faces)
            loose = set()
            for f in new_faces:
                if sum(1 for e in f.edges if sum(1 for g in e.link_faces if g in patch) == 1) >= 2:
                    loose.add(f)
            for v in {v for f in new_faces for v in f.verts}:
                rims = sum(1 for e in v.link_edges if sum(1 for g in e.link_faces if g in patch) == 1)
                if rims > 2:
                    loose |= {g for g in v.link_faces if g in patch}
            loose = [f for f in loose if otree.find_nearest(f.calc_center_median(), OPENING_TIDY)[0] is not None]
            if not loose:
                break
            bmesh.ops.delete(bm, geom=loose, context="FACES")
            new_faces = [f for f in new_faces if f.is_valid]
    rim = [e for f in new_faces for e in f.edges if e.is_boundary]
    filled = []
    report["rims"] = []
    for loop in _loops(set(rim)):
        mid = sum((v.co for v in loop), Vector()) / len(loop)
        report["rims"].append((len(loop), tuple(round(c, 3) for c in mid)))
        if not spec["close"] or abs(mid.x) > FILL_MID or mid.z > FILL_BELOW or len(loop) < 3:
            continue
        ring = set(loop)
        loop_edges = {e for v in loop for e in v.link_edges if e.is_boundary and e.other_vert(v) in ring}
        made = bmesh.ops.holes_fill(bm, edges=list(loop_edges), sides=0)["faces"]
        for f in made:
            f.material_index = slot
        filled.append((len(loop), made))
    report["holes_closed"] = [n for n, _ in filled]
    patch = set(new_faces)

    def membrane():
        return [f for f in bm.faces if f.is_valid and f.material_index == slot and f not in patch]

    if filled:
        bmesh.ops.triangulate(bm, faces=membrane(), quad_method="BEAUTY", ngon_method="BEAUTY")
        for _ in range(8):
            fill = set(membrane())
            long = [e for f in fill for e in f.edges
                    if e.calc_length() > FILL_EDGE * 1.5 and all(g in fill for g in e.link_faces)]
            if not long:
                break
            bmesh.ops.subdivide_edges(bm, edges=list(set(long)), cuts=1, use_grid_fill=False)
            bmesh.ops.triangulate(bm, faces=membrane(), quad_method="BEAUTY", ngon_method="BEAUTY")
            fill = membrane()
            bmesh.ops.beautify_fill(bm, faces=fill, edges=list({e for f in fill for e in f.edges
                                                                  if all(g in set(fill) for g in e.link_faces)}))
        fill = membrane()
        rim_verts = {v for f in new_faces for v in f.verts}
        inner = list({v for f in fill for v in f.verts if v not in rim_verts})
        # Eased smooth from its rim, then lifted off what lies under it (looking down the membrane's own normal), the
        # lift itself spread over the points round each, so it rises over her lips in a smooth swell, not in lumps.
        for _ in range(FILL_PASSES):
            for v in inner:
                v.co = v.co.lerp(sum((e.other_vert(v).co for e in v.link_edges), Vector()) / len(v.link_edges), 0.6)
            bm.normal_update()
            need = {}
            for v in inner:
                n = v.normal
                hit = tree.ray_cast(v.co + n * 0.02, -n, 0.06)
                need[v] = max(0.0, lift - (v.co - hit[0]).dot(n)) if hit[0] is not None else 0.0
            for v in inner:
                ring = [need.get(e.other_vert(v), 0.0) for e in v.link_edges]
                v.co = v.co + v.normal * max(need[v], 0.5 * need[v] + 0.5 * sum(ring) / len(ring))
        for f in fill:
            f.material_index = slot
            f.smooth = True
        # The membrane's points take the data of the nearest body point.
        src = [v for v in bm.verts if v not in inner and any(f.material_index not in overlay_slots for f in v.link_faces)]
        kd = KDTree(len(src))
        for k, v in enumerate(src):
            kd.insert(v.co, k)
        kd.balance()
        layers = [lay for kind in ("float", "float_vector", "int", "bool", "float_color", "color")
                  for lay in getattr(bm.verts.layers, kind, {}).values()]
        for v in inner:
            near = src[kd.find(v.co)[1]]
            for lay in layers:
                v[lay] = near[lay]
            v[deform].clear()
            for g, w in near[deform].items():
                v[deform][g] = w
        # ...then blurred across the membrane (its rim held), so no face spans a jump from one thigh's weights to the
        # other's (a membrane point beside her left lip next to one beside her right: blades when her legs spread).
        held = {v: dict(v[deform].items()) for f in fill for v in f.verts}
        inner_set = set(inner)
        for _ in range(MEMBRANE_BLUR):
            nxt = {}
            for v in inner:
                acc = {}
                ring = [e.other_vert(v) for e in v.link_edges]
                for u in [v] + ring:
                    for g, w in held.get(u, dict(u[deform].items())).items():
                        acc[g] = acc.get(g, 0.0) + w / (len(ring) + 1)
                nxt[v] = acc
            held.update(nxt)
        for v in inner:
            row = sorted(held[v].items(), key=lambda gw: -gw[1])[:4]
            total = sum(w for _, w in row) or 1.0
            v[deform].clear()
            for g, w in row:
                if w / total > 0.004:
                    v[deform][g] = w / total
        report["membrane_points"] = len(inner_set)
        new_faces += [f for f in fill if f.is_valid]

    # 4. UVs, Paint UV clear.
    for f in new_faces:
        back = f.calc_center_median().y < 0
        for loop in f.loops:
            loop[uv].uv = spec["uv"](loop.vert.co, back)
            if paint is not None:
                loop[paint].uv = PAINT_CLEAR
    bm.to_mesh(me)
    bm.free()
    me.update()
    body[REBUILT_PROP] = 1
    if custom:
        attr = me.attributes[temp]
        cn = np.zeros(len(me.loops) * 3)
        attr.data.foreach_get("vector", cn)
        me.attributes.remove(attr)
        # Zero (the new corners) keeps Blender's own.
        me.normals_split_custom_set([tuple(n) for n in cn.reshape(-1, 3)])
    return report

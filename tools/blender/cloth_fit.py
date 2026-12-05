"""
Her clothes made to sit on her skin as it is (2026-12-05), after her sculpt swap and reshaping had left them torn:

  - The clothes were her old skin's faces lifted off it and carried onto her sculpt (swap_sculpt.py), then only their
    corners kept off the new skin (build_world.keep_clothes_clear). The coarse ones (jeans, shorts and breeches, about
    3 cm faces) let her fuller skin stand through between their corners in patches over her rear and thighs, and the
    tops kept the old body's back muscles as crumples.
  - Their bone weights were the build's own, not her sculpt's skin's.

fit(body, cloth) does, for each garment (core.fit_clothes calls it, so a merge's clothes get it too):
  1. split: on the pieces lying on her skin, every edge longer than SPLIT["edge"] split in two, twice (the jeans'
     faces ran 3-5 cm down her legs); UVs, colours and point attributes shared out as Blender does. Not a mesh with its own cup keys (her T-shirt: its keys are
     per point).
  1b. holes: small holes lying on her skin closed (fill_holes: the build left some at the tops of her shoulders).
  2. relax: the pieces copied from her skin (RELAX["materials"]) eased smooth without shrinking (Taubin), only where
     they lie near her (fully within RELAX["near"], not at all past RELAX["far"]); an open edge (a hem, a neckline)
     only along itself, so a ragged edge runs straight and stays where it is: the old body's crumples and the
     jagged necklines go, a hood or a collar standing off her keeps its shape.
  3. clear: every corner, every edge's middle and every face's middle kept CLEAR["gap"] out of her skin, the corners
     pushed out along the skin's normal (a face's middle or an edge's pushes its corners), a few passes.
  4. weights: each point within WEIGHTS["near"] of her skin takes the bone weights of the skin under it (the nearest
     place on her surface, its corners' weights shared by where it lies), fading back to its own by WEIGHTS["far"],
     at most four bones; points on bones her skin doesn't use (a skirt's own) keep theirs. The game does the same as
     it loads her (appearance.ts skinWeightsOnto); this makes the file say it too.
  5. The stains made on a garment ("<Name>_CumOn<Outfit>_<material>_...") move as the garment under them did.
Her hair, shoes and jewellery are left alone.
"""
import re

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.interpolate import poly_3d_calc
from mathutils.kdtree import KDTree

NOT_SURFACE = {"T_areola", "T_lingerie", "T_pubic", "T_hair_f", "T_mouth", "T_teeth", "T_teeth_low", "T_tongue",
               "T_canal", "T_anus", "T_hole", "T_vulva", "T_labia", "T_anus_skin", "T_nail"}
SPLIT = {"edge": 0.02, "near": 0.015, "rounds": 2}
RELAX = {
    "materials": ("T_knit", "T_denim", "T_jerkin", "T_bodice", "T_linen", "T_robe", "T_top", "T_dress", "T_halter",
                  "T_breeches", "T_mail", "T_hose", "T_tee"),
    "near": 0.025, "far": 0.05, "rounds": 30, "lam": 0.5, "mu": -0.53,
}
HOLES = {"most": 0.3, "near": 0.008}
CLEAR = {"gap": 0.0025, "reach": 0.05, "most": 0.03, "passes": 6, "over_gap": 0.0015, "over_reach": 0.014}
OVERLAYS = ("T_lingerie", "T_pubic", "T_areola")
WEIGHTS = {"near": 0.03, "far": 0.09, "most": 4, "least": 0.004}


def _ss(a, b, x):
    t = np.clip((np.asarray(x, dtype=float) - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def _coords(obj):
    n = len(obj.data.vertices)
    co = np.zeros(n * 3)
    obj.data.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    mw = np.array(obj.matrix_world)
    return co @ mw[:3, :3].T + mw[:3, 3]


def _set_coords(obj, X):
    mw = np.array(obj.matrix_world.inverted())
    local = X @ mw[:3, :3].T + mw[:3, 3]
    obj.data.vertices.foreach_set("co", local.ravel())
    obj.data.update()


def _edges(me):
    ev = np.zeros(len(me.edges) * 2, dtype=np.int64)
    me.edges.foreach_get("vertices", ev)
    return ev.reshape(-1, 2)


class Skin:
    """Her skin as a surface: its points, faces, normals and bone weights by group name."""

    def __init__(self, body):
        me = body.data
        mats = [m.name if m else "" for m in me.materials]
        self.co = _coords(body)
        self.faces = [p.vertices[:] for p in me.polygons if mats[p.material_index] not in NOT_SURFACE]
        self.tree = BVHTree.FromPolygons([Vector(c) for c in self.co], self.faces)
        # The patches drawn on her skin (her underwear, her pubic hair, her areolae) stand a little off it, more over a
        # bulge; her clothes are kept off them too.
        over = [p.vertices[:] for p in me.polygons if mats[p.material_index] in OVERLAYS]
        self.over = BVHTree.FromPolygons([Vector(c) for c in self.co], over) if over else None
        self.names = [g.name for g in body.vertex_groups]
        W = np.zeros((len(me.vertices), len(self.names)))
        for v in me.vertices:
            for g in v.groups:
                if g.weight > 0:
                    W[v.index, g.group] += g.weight
        self.W = W / np.maximum(W.sum(1, keepdims=True), 1e-9)

    def nearest(self, p, reach):
        """(place, normal, face index, distance) of the nearest place on her skin, or None."""
        loc, nrm, fi, d = self.tree.find_nearest(Vector(p), reach)
        return None if loc is None else (np.array(loc), np.array(nrm), fi, d)

    def over_height(self, p, out):
        """How far p is out of the patches drawn on her skin (negative under them), with their normal turned out (the
        way `out`, her skin's normal there, points); None if none is near."""
        if self.over is None:
            return None
        loc, nrm, _fi, _d = self.over.find_nearest(Vector(p), CLEAR["over_reach"])
        if loc is None:
            return None
        nrm = np.array(nrm)
        if np.dot(nrm, out) < 0:
            nrm = -nrm
        return float(np.dot(p - np.array(loc), nrm)), nrm

    def weights_at(self, loc, fi):
        vs = self.faces[fi]
        ws = poly_3d_calc([Vector(self.co[j]) for j in vs], Vector(loc))
        return sum(w * self.W[j] for j, w in zip(vs, ws))


def _materials(obj):
    return [s.material.name if s.material else "" for s in obj.material_slots]


def _has_keys(obj):
    return any(re.match(r"^_(BUST_KEY|BUST_FIX|CLOTH_DRAPE)_", a.name) for a in obj.data.attributes)


def split(obj, skin):
    """Splits the long edges (over SPLIT["edge"]) of the pieces of obj lying on her skin, up to SPLIT["rounds"] times.
    Returns the materials split."""
    if _has_keys(obj):
        return []
    me = obj.data
    mats = _materials(obj)
    co = _coords(obj)
    face_mat = np.zeros(len(me.polygons), dtype=np.int64)
    me.polygons.foreach_get("material_index", face_mat)
    chosen = []
    for mi, name in enumerate(mats):
        faces = np.nonzero(face_mat == mi)[0]
        if not len(faces):
            continue
        vs = np.unique(np.concatenate([np.array(me.polygons[int(f)].vertices) for f in faces]))
        sample = vs[:: max(1, len(vs) // 400)]
        dist = np.median([(skin.nearest(co[i], 0.2) or (0, 0, 0, 0.2))[3] for i in sample])
        if dist < SPLIT["near"]:
            chosen.append(mi)
    done = set()
    for _ in range(SPLIT["rounds"]):
        bm = bmesh.new()
        bm.from_mesh(me)
        long = [e for e in {e for f in bm.faces if f.material_index in chosen for e in f.edges}
                if e.calc_length() > SPLIT["edge"]]
        if not long:
            bm.free()
            break
        done |= {f.material_index for e in long for f in e.link_faces if f.material_index in chosen}
        bmesh.ops.subdivide_edges(bm, edges=long, cuts=1, use_grid_fill=True)
        bm.to_mesh(me)
        bm.free()
        me.update()
    return [mats[i] for i in sorted(done)]


def _boundary_loops(bm):
    """The mesh's open edges, chained into loops (lists of edges)."""
    left = {e for e in bm.edges if e.is_boundary}
    loops = []
    while left:
        start = left.pop()
        loop = [start]
        v = start.verts[1]
        while True:
            nxt = next((e for e in v.link_edges if e in left), None)
            if nxt is None:
                break
            left.discard(nxt)
            loop.append(nxt)
            v = nxt.other_vert(v)
        loops.append(loop)
    return loops


def fill_holes(obj, skin):
    """Closes the holes in a garment that lie on her skin: open loops shorter than HOLES["most"] whose middle is within
    HOLES["near"] of her skin (a cuff, a neckline or a hem goes round her, its middle deep inside her, and stays open).
    The build left some at the tops of her shoulders, where its pick of her skin's faces for a sleeve and for the body
    of a top missed a few, and her skin showed through as torn shards. Each is filled, a point put in its middle, and
    takes the material and UVs of the cloth round it. Returns the holes closed."""
    if _has_keys(obj):
        return 0  # its cup keys are per point: no points added (her T-shirt)
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    mw = obj.matrix_world
    closed = 0
    uv_layers = list(bm.loops.layers.uv.values())
    for loop in _boundary_loops(bm):
        verts = {v for e in loop for v in e.verts}
        perimeter = sum(e.calc_length() for e in loop)
        if len(verts) < 3 or perimeter > HOLES["most"] or len(verts) != len(loop):
            continue
        middle = np.array(mw @ (sum((v.co for v in verts), Vector()) / len(verts)))
        found = skin.nearest(middle, HOLES["near"])
        if found is None:
            continue
        before = set(bm.faces)
        bmesh.ops.holes_fill(bm, edges=loop, sides=len(loop))
        new = [f for f in bm.faces if f not in before]
        if not new:
            continue
        for f in new:
            # The cloth round it: its material, and each corner's UVs from the same point on the faces beside it.
            near_face = next((g for v in f.verts for g in v.link_faces if g not in new), None)
            if near_face is not None:
                f.material_index = near_face.material_index
            for layer in uv_layers:
                for lp in f.loops:
                    other = [l2[layer].uv for l2 in lp.vert.link_loops if l2.face not in new]
                    if other:
                        lp[layer].uv = sum(other, Vector((0.0, 0.0))) / len(other)
        # Facing the way the cloth round it does.
        bmesh.ops.recalc_face_normals(bm, faces=list(set(new) | {g for f in new for v in f.verts for g in v.link_faces}))
        bmesh.ops.poke(bm, faces=new)
        closed += 1
    if closed:
        bm.to_mesh(me)
        me.update()
    bm.free()
    return closed


def relax(obj, skin):
    """Eases the skin-copied pieces smooth where they lie near her (Taubin), their open edges only along themselves.
    Returns points moved."""
    me = obj.data
    mats = _materials(obj)
    co = _coords(obj)
    n = len(co)
    use = np.zeros(n, bool)
    face_mat = np.zeros(len(me.polygons), dtype=np.int64)
    me.polygons.foreach_get("material_index", face_mat)
    wanted = {i for i, m in enumerate(mats) if m in RELAX["materials"]}
    other = np.zeros(n, bool)
    for p in me.polygons:
        if p.material_index in wanted:
            use[list(p.vertices)] = True
        else:
            other[list(p.vertices)] = True
    if not use.any():
        return 0
    bm = bmesh.new()
    bm.from_mesh(me)
    boundary = np.zeros(n, bool)
    rim = []
    for v in bm.verts:
        if v.is_boundary or not v.is_manifold:
            boundary[v.index] = True
    for e in bm.edges:
        if e.is_boundary:
            rim.append((e.verts[0].index, e.verts[1].index))
    bm.free()
    near = np.array([d[3] if d else 1.0 for d in (skin.nearest(p, 0.1) if use[i] else None for i, p in enumerate(co))])
    reach = (1.0 - _ss(RELAX["near"], RELAX["far"], near)) * use * ~other
    # Inside: towards its neighbours' middle. On an open edge (a hem, a neckline): along the edge only, towards its two
    # neighbours on it, so a ragged edge runs straight and the edge stays where it is across the cloth.
    amount = reach * ~boundary
    along = reach * boundary
    if not (reach > 0).any():
        return 0
    ev = _edges(me)
    a, b = ev[:, 0], ev[:, 1]
    deg = np.bincount(a, minlength=n) + np.bincount(b, minlength=n)
    rim = np.array(rim, dtype=np.int64).reshape(-1, 2)
    ra, rb = rim[:, 0], rim[:, 1]
    rdeg = np.bincount(ra, minlength=n) + np.bincount(rb, minlength=n)
    along = along * (rdeg == 2)
    P = co.copy()
    for r in range(RELAX["rounds"] * 2):
        f = RELAX["lam"] if r % 2 == 0 else RELAX["mu"]
        s = np.zeros_like(P)
        t = np.zeros_like(P)
        for k in range(3):
            s[:, k] = np.bincount(a, weights=P[b, k], minlength=n) + np.bincount(b, weights=P[a, k], minlength=n)
            t[:, k] = np.bincount(ra, weights=P[rb, k], minlength=n) + np.bincount(rb, weights=P[ra, k], minlength=n)
        mean = s / np.maximum(deg, 1)[:, None]
        rmean = t / np.maximum(rdeg, 1)[:, None]
        P = P + (f * amount)[:, None] * (mean - P) + (f * along)[:, None] * (rmean - P)
    _set_coords(obj, P)
    return int((np.linalg.norm(P - co, axis=1) > 1e-5).sum())


def _need(skin, p, h, nrm):
    """How far a point (h out of her skin, its normal nrm there) must move to be clear of her skin and the patches on it,
    or None."""
    gap, most = CLEAR["gap"], CLEAR["most"]
    out = nrm * min(gap - h, most) if h < gap else None
    if h < gap + 0.012:
        ov = skin.over_height(p, nrm)
        if ov is not None and ov[0] < CLEAR["over_gap"] and ov[0] > -0.01:
            more = ov[1] * (CLEAR["over_gap"] - ov[0])
            out = more if out is None or np.linalg.norm(more) > np.linalg.norm(out) else out
    return out


def clear(obj, skin):
    """Keeps every corner, edge middle and face middle CLEAR['gap'] out of her skin. Returns points moved."""
    me = obj.data
    co = _coords(obj)
    start = co.copy()
    gap, reach, most = CLEAR["gap"], CLEAR["reach"], CLEAR["most"]
    polys = [p.vertices[:] for p in me.polygons]
    edges = _edges(me)
    face_arr = [np.array(f) for f in polys]
    for _ in range(CLEAR["passes"]):
        push = np.zeros_like(co)
        hits = np.zeros(len(co))
        h_of = np.full(len(co), np.inf)
        # Corners.
        for i, p in enumerate(co):
            found = skin.nearest(p, reach)
            if found is None:
                continue
            loc, nrm, _fi, _d = found
            h = float(np.dot(p - loc, nrm))
            h_of[i] = h
            need = _need(skin, p, h, nrm)
            if need is not None:
                push[i] += need
                hits[i] += 1
        # Edge middles and face middles (only those with a corner near her) push their corners.
        close = h_of < gap + 0.014
        samples = [(e, (co[e[0]] + co[e[1]]) / 2) for e in edges if close[e[0]] or close[e[1]]]
        samples += [(f, co[f].mean(0)) for f in face_arr if close[f].any()]
        for corners, q in samples:
            found = skin.nearest(q, reach)
            if found is None:
                continue
            loc, nrm, _fi, _d = found
            h = float(np.dot(q - loc, nrm))
            need = _need(skin, q, h, nrm)
            if need is not None:
                for c in corners:
                    push[c] += need
                    hits[c] += 1
        moved = hits > 0
        if not moved.any():
            break
        co[moved] += push[moved] / hits[moved][:, None]
    _set_coords(obj, co)
    return int((np.linalg.norm(co - start, axis=1) > 1e-6).sum())


def weights(obj, skin):
    """Each point near her skin takes the skin's bone weights there, fading to its own further off. Returns points
    changed."""
    me = obj.data
    co = _coords(obj)
    names = [g.name for g in obj.vertex_groups]
    allnames = list(dict.fromkeys(names + skin.names))
    col = {n: i for i, n in enumerate(allnames)}
    W = np.zeros((len(co), len(allnames)))
    for v in me.vertices:
        for g in v.groups:
            if g.weight > 0:
                W[v.index, col[names[g.group]]] += g.weight
    W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
    skin_cols = [col[n] for n in skin.names]
    body_bones = np.zeros(len(allnames), bool)
    body_bones[skin_cols] = True
    before = W.copy()
    for i, p in enumerate(co):
        if (W[i, ~body_bones] > 0).any():
            continue  # on a bone of its own (a skirt panel's): kept
        found = skin.nearest(p, WEIGHTS["far"])
        if found is None:
            continue
        loc, _nrm, fi, d = found
        keep = _ss(WEIGHTS["near"], WEIGHTS["far"], d)
        row = W[i] * keep
        row[skin_cols] += (1 - keep) * skin.weights_at(loc, fi)
        row[row < WEIGHTS["least"]] = 0
        if (row > 0).sum() > WEIGHTS["most"]:
            cut = np.argsort(row)[:-WEIGHTS["most"]]
            row[cut] = 0
        s = row.sum()
        if s > 0:
            W[i] = row / s
    changed = np.abs(W - before).max(1) > 1e-6
    idx = [int(i) for i in np.nonzero(changed)[0]]
    if idx:
        for c, gname in enumerate(allnames):
            vg = obj.vertex_groups.get(gname)
            vals = W[idx, c]
            if vg is None:
                if not (vals > 0).any():
                    continue
                vg = obj.vertex_groups.new(name=gname)
            vg.remove(idx)
            for k in np.nonzero(vals > 0)[0]:
                vg.add([idx[k]], float(vals[k]), "REPLACE")
    return int(changed.sum())


def carry_stains(obj, before, stains):
    """Moves each stain point as the garment point nearest it moved (within 3 cm)."""
    after = _coords(obj)
    if len(after) != len(before):
        # Split: the old points keep their indices (Blender adds the new ones after them).
        after = after[: len(before)]
    moves = after - before
    tree = KDTree(len(before))
    for i, p in enumerate(before):
        tree.insert(p, i)
    tree.balance()
    out = {}
    for st in stains:
        sco = _coords(st)
        for i, p in enumerate(sco):
            _q, k, d = tree.find(Vector(p))
            if k is not None and d < 0.03:
                sco[i] = p + moves[k]
        _set_coords(st, sco)
        out[st.name] = len(sco)
    return out


def stains_of(obj, objects, name="Female"):
    """The stains made on a garment: "<Name>_CumOn<Outfit>_..." for "<Name>_Cloth<Outfit>"."""
    outfit = obj.name[len(f"{name}_Cloth"):]
    prefix = f"{name}_CumOn{outfit}_"
    return [o for o in objects if o.type == "MESH" and o.name.startswith(prefix)]


def overlay_normals(body):
    """Turns the patches drawn on her skin (her underwear's, her pubic hair's) to face out of her where they faced in
    (1,440 of her underwear's faces and 49 of her pubic hair's did, 2026-12-05): the game draws them one-sided and
    lifts them along their normals (appearance.ts lingerieMaterial), so turned in they lay under her skin. Each such
    face's corners' custom normals are turned out with it. Returns the faces turned."""
    me = body.data
    mats = [m.name if m else "" for m in me.materials]
    skin = Skin(body)
    flip = []
    for p in me.polygons:
        if mats[p.material_index] not in ("T_lingerie", "T_pubic"):
            continue
        found = skin.nearest(np.array(p.center), 0.05)
        if found is not None and np.dot(np.array(p.normal), found[1]) < 0:
            flip.append(p.index)
    if not flip:
        return 0
    custom = me.has_custom_normals
    old = np.array([n.vector[:] for n in me.corner_normals]) if custom else None
    loops = {}
    for f in flip:
        poly = me.polygons[f]
        out = skin.nearest(np.array(poly.center), 0.05)[1]
        for li in poly.loop_indices:
            loops[li] = out
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    bmesh.ops.reverse_faces(bm, faces=[bm.faces[f] for f in flip])
    bm.to_mesh(me)
    bm.free()
    me.update()
    if custom:
        # The corners of the turned faces now run the other way round each face: their normals are carried by vertex.
        lv = np.zeros(len(me.loops), dtype=np.int64)
        me.loops.foreach_get("vertex_index", lv)
        by_vertex = {}
        for li in range(len(me.loops)):
            by_vertex.setdefault(int(lv[li]), old[li])
        new = old.copy()
        flipped = set(flip)
        for poly in me.polygons:
            if poly.index not in flipped:
                continue
            out = skin.nearest(np.array(poly.center), 0.05)[1]
            for li in poly.loop_indices:
                n = by_vertex[int(lv[li])]
                new[li] = n if np.dot(n, out) >= 0 else -n
        me.normals_split_custom_set([tuple(n) for n in new])
    return len(flip)


def fit(body, cloth, objects=(), name="Female", steps=("split", "relax", "clear", "weights")):
    """Fits each garment in `cloth` to her skin (see the module's notes); `objects` are searched for their stains."""
    skin = Skin(body)
    report = {}
    for obj in cloth:
        if obj.type != "MESH":
            continue
        r = {}
        before = _coords(obj)
        if "split" in steps:
            r["split"] = split(obj, skin)
        if "split" in steps:
            r["holes"] = fill_holes(obj, skin)
        if "relax" in steps:
            r["relaxed"] = relax(obj, skin)
        if "clear" in steps:
            r["cleared"] = clear(obj, skin)
        if "weights" in steps:
            r["weights"] = weights(obj, skin)
        stains = stains_of(obj, objects, name)
        if stains:
            carry_stains(obj, before, stains)
            r["stains"] = len(stains)
        report[obj.name] = r
        print("cloth_fit:", obj.name, r, flush=True)
    return report

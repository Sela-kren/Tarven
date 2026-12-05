"""
Her hips (2026-12-05): a bend bone at each hip joint, and her skin's Hips/Thigh weights laid out again round it, so
sitting (her thighs 80-110 degrees forwards of her hips) folds her groin and rounds her rear instead of collapsing them.

Before this her skin blended Hips into Thigh_X by height alone, a band some 12 cm deep below the joint all the way round
her leg. Linear blend skinning puts a point that is half one bone's and half the other's on the straight line between
where each would take it, so at 100 degrees of hip flexion every point of that band came in towards the joint (by
up to 35%: tools/blender/tarven_bridge/hip_rig.py --check): the tops of her thighs flattened and twisted into the
pelvis, her groin bunched, and her rear hung down behind the seat as a sack.

Per side (<name> is "Female"; every bone points up with no roll, as all of hers do, so the game's rest is the identity):

  <name>_HipBend_<side>   a child of Hips, its joint the thigh's (Thigh_<side>'s head). The game turns it by half the
                          thigh's turn from her hips (src/engine/hip.ts, Tarven src/game/hip.ts; BEND_SHARE), every
                          frame, whoever posed the thigh.

The skin round the joint shares its Hips + Thigh weight out over Hips, HipBend and Thigh by the thigh's share t:
Hips (1-2t) and HipBend 2t up to t = 1/2, then HipBend (2-2t) and Thigh (2t-1). So a point turns by about t times the
thigh's turn along an arc instead of across its chord: at 100 degrees the worst point comes in by 1-cos(25) = 9%, not
36%. The game's sliders shape HipBend's weight as half Hips' and half Thigh's (appearance.ts linkBones, shapeSplit), so
they shape her as they did with the share t.

t itself (SHARE) is laid out by where a point lies round her leg, as a 10-12 cm blend down the thigh's line from the
joint: centred 6.5 cm below it over the front of her hip (her groin crease), 9 cm below it over her rear (her gluteal
fold) and on the inside of her thigh, 5 cm at her side; then smoothed (PASSES). Her rear's, thighs' and belly's soft bones
(Glute, ThighSoft, Belly) ride with their bones (CLASSES). Her vulva and anus keep their own t; her outer lips, from 1.2 cm
out from her middle to 4 cm, are laid out with her thighs more the further out (CROTCH_EASE). No point of her moves (her
crotch keys find their points by position, so they're unchanged).

Since 2026-12-05's corrective joints (joint_math.py, BLENDER_BRIDGE.md "Her joints"):
  - the bend is a chain, HipBendHi, HipBend and HipBendLo (a quarter, half and three quarters of the thigh's turn), each
    point between the two nearest by t (joint_math.chain): sat at 96 degrees the skin round the hip comes in by 3% at
    most (with the one half bend: 1 - cos 24 = 9% plus the front's chord, 20% measured);
  - her joint is where the build puts it (it was 3 cm further forwards for a day, at her femoral heads, which drew her
    thighs out long sat down);
  - the front of her hip is on the chain too (FRONT_CHORD 0: the straight Hips-Thigh share across her groin the first
    rework used folded the whole front of her thigh in, 12 cm down it, into the hard crease the user saw at the desk);
  - push helpers (PUSHES): HipFront (a child of HipBend) draws the fold at her groin in a little, HipRear (a child of
    Hips) holds her rear (its push is none now: pushed back and down it drew her seat into a long sweep), HipInner (a child of Thigh) draws the tops of her inner thighs
    together so sat with her knees together they close over her crotch (no pit between them at the desk).

The weights are worked out once (her body's BEND_PROP keeps the settings used); merge_build runs apply(), which makes
the bones again on the build's armature and gives the build's clothes the shares of the skin nearest them.
"""
import json
import math

import numpy as np

try:
    import bpy
    from mathutils import Vector
    from mathutils.kdtree import KDTree
except ImportError:  # the pure layout (layout(), _pushes()) is used outside Blender to measure
    bpy = Vector = KDTree = None

import joint_math as jm

SIDES = (("R", 1), ("L", -1))
BEND_PROP = "tarven_hip_bend"
BONE_LENGTH = 0.04
MOST_BONES = 4
LEAST = 0.004
# The game turns HipBend by this share of the thigh's turn from her hips (hip.ts BEND_SHARE).
BEND_SHARE = 0.5
# The thigh's share of Hips + Thigh round the joint, by h (metres down the thigh's line from its joint) and which way
# round the leg a point lies: (h where the blend is half way, its width). Measured on her (2026-12-05): her groin crease
# 4-6 cm below the joint at the front, her gluteal fold 8 cm below it at the back, her crotch 9 cm below it.
SHARE = {"front": (-0.04, 0.04), "outside": (0.05, 0.12), "back": (0.0, 0.10), "inside": (0.09, 0.10)}
# (2026-12-05, latest) Sat down the user wanted her rear flat on the seat but not too flat and her thigh meeting her belly
# in one clean crease: the back's blend at the joint (was 4 cm under it), so the bottom of her rear rolls down onto the
# seat and fills the corner behind it (Blender's reference sit: 12 cm behind her hips' bone it was 4.5 cm off the seat,
# now 1.7);
# the front's blend 4 cm above the joint, 4 wide (was 4 under, 10 wide) and smoothed FRONT_PASSES only, so the top of her
# thigh turns all the way with it up to her groin crease: spread wider, the skin there was shared over the quarter, half
# and three-quarter bends, lagged as she sat (the top of her thigh 3 cm lower by her belly than along it) and folded in
# several ripples, the user's "wave on the crease", instead of one line.
# (2026-12-05, with her hip joint 6 cm lower, joint_pivots.py) The rear's blend 4 cm below the joint (was 9): 9 cm below
# the lowered joint the bottom of her rear stayed with her hips and hung 5-7 cm below her thighs sat down; now her rear
# and the backs of her thighs sit level on the seat (21.3 / 21.1 cm under her hips' bone in the reference sit).
# (2026-12-05, later) The front's blend centred 4 cm below the joint (was 6.5) and smoothed 60 passes (was 400): spread
# further down her thigh, the top of her thigh by her groin turned only part of the way as she sat and dropped below the
# rest of it, so from the side her leg looked cut in where it met her belly (the user). Bent nearer the joint it turns
# with her thigh and the top of her thigh runs smoothly from her belly.
# How much of the front of her hip (by how far round to the front a point is) is shared straight between Hips and
# Thigh instead of over the bend (0: all over the bend).
FRONT_CHORD = 0.0
# Points between these (h) are laid out again; above and below they keep what they have (all Hips, all Thigh).
REACH = (-0.12, 0.24)
# Near her middle (|x|, metres) none of the new layout, all of it past the second: her mons and the cleft of her rear.
MID_FADE = (0.03, 0.065)
# Her crotch's own pieces keep their weights exactly; skin this near them (metres) eases from its own to the new.
CROTCH = ("T_vulva", "T_labia", "T_canal", "T_hole", "T_anus", "T_anus_skin")
CROTCH_FADE = (0.0, 0.04)
# Her crotch's own pieces this far from her middle (|x|, m) are laid out with her thighs (from none to all); None: never.
CROTCH_EASE = (0.012, 0.04)
# Whether her crotch's own pieces have their (unchanged) share split over the three bones too.
CROTCH_SPLIT = True
# Her crotch's pieces further than this from her middle (|x|, metres) are smoothed with the skin beside them (None: not).
CROTCH_LOOSE = None
PASSES = 60
# The front of her hip smoothed this little (blended in by how much a point faces the front): one crease, a full thigh.
FRONT_PASSES = 15
# Not her skin's surface (overlays and inner parts).
NOT_SURFACE = {"T_areola", "T_lingerie", "T_pubic", "T_hair_f", "T_mouth", "T_teeth", "T_teeth_low", "T_tongue",
               "T_canal", "T_anus", "T_hole"}
OVERLAYS = ("T_lingerie", "T_pubic", "T_areola")


def _ss(a, b, x):
    t = np.clip((np.asarray(x, dtype=float) - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


CHAIN = (("HipBendHi", 0.25), ("HipBend", 0.5), ("HipBendLo", 0.75))
# The push helpers: (name, parent, which of the hip's weights it takes (A: Hips and its soft bones), mask, push, ramp in
# degrees of her thigh's swing forwards). joint_math.HIP_FRONT / HIP_REAR are the pushes (her hips' frame).
PUSHES = (
    ("HipFront", "HipBend", "B", {"sector": "front", "pow": 3, "h": (0.0, 0.04, 0.08, 0.12)}, jm.HIP_FRONT, (50, 110)),
    ("HipRear", "Hips", "A", {"sector": "back", "pow": 2, "h": (-0.10, -0.04, 0.12, 0.2)}, jm.HIP_REAR, (40, 110)),
    ("HipInner", "Thigh", "C", {"sector": "inside", "pow": 2, "h": (0.0, 0.05, 0.16, 0.26)}, jm.HIP_INNER, (40, 100)),
)


def bone_names(name):
    return [f"{name}_{b}_{side}" for side, _ in SIDES for b, _s in CHAIN]


def push_names(name):
    return [f"{name}_{p[0]}_{side}" for side, _ in SIDES for p in PUSHES]


def _pushes(co, edges, W, col, name, side, sx, J, axis, region):
    """Each hip push helper takes its share of the Hips weight (and its soft bones') where its mask says."""
    front = np.array([0.0, 1.0, 0.0])
    front = front - axis * (axis @ front)
    front /= np.linalg.norm(front)
    h, r, wts, cf, cs = jm.around(co, J, axis, front, sx)
    todo = np.nonzero(region)[0]
    src_cols = {c: [col[f"{name}_{b.format(s=side)}"] for b in CLASSES[c] if f"{name}_{b.format(s=side)}" in col]
                for c in ("A", "Bh", "B", "Bl", "C")}
    # "chain": the quarter, half and three-quarter bends together (a fold's skin is shared over all three).
    src_cols["chain"] = src_cols["Bh"] + src_cols["B"] + src_cols["Bl"]
    for b, _parent, src, m, _push, _ramp in PUSHES:
        A = src_cols[src]
        c = {"front": cf, "back": -cf, "outside": cs, "inside": -cs}[m["sector"]]
        a, bb, cc, d = m["h"]
        mask = np.maximum(c, 0) ** m["pow"] * jm.ss(a, bb, h) * (1 - jm.ss(cc, d, h))
        mask = jm.smooth(edges, mask, region, 10)
        take = W[np.ix_(todo, A)] * mask[todo][:, None]
        W[todo, col[f"{name}_{b}_{side}"]] += take.sum(1)
        W[np.ix_(todo, A)] -= take


def _coords(obj):
    n = len(obj.data.vertices)
    co = np.zeros(n * 3)
    obj.data.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    mw = np.array(obj.matrix_world)
    return co @ mw[:3, :3].T + mw[:3, 3]


def _edges(me):
    ev = np.zeros(len(me.edges) * 2, dtype=np.int64)
    me.edges.foreach_get("vertices", ev)
    return ev.reshape(-1, 2)


def _weights(obj):
    names = [g.name for g in obj.vertex_groups]
    W = np.zeros((len(obj.data.vertices), len(names)))
    for v in obj.data.vertices:
        for g in v.groups:
            if g.weight > 0:
                W[v.index, g.group] += g.weight
    return W, names


def _material_mask(me, materials, invert=False):
    mats = [m.name if m else "" for m in me.materials]
    mask = np.zeros(len(me.vertices), bool)
    for p in me.polygons:
        if (mats[p.material_index] in materials) != invert:
            mask[list(p.vertices)] = True
    return mask


def smooth(edges, values, free, passes):
    """Passes of each free point halfway to its neighbours' mean."""
    x = values.astype(float).copy()
    a, b = edges[:, 0], edges[:, 1]
    use = free[a] | free[b]
    a, b = a[use], b[use]
    n = len(x)
    deg = np.bincount(a, minlength=n) + np.bincount(b, minlength=n)
    has = free & (deg > 0)
    for _ in range(passes):
        s = np.bincount(a, weights=x[b], minlength=n) + np.bincount(b, weights=x[a], minlength=n)
        x[has] = 0.5 * x[has] + 0.5 * s[has] / deg[has]
    return x


def _write(obj, W, names, touched):
    """Writes the columns back for the points touched: at most MOST_BONES bones a point, tiny weights dropped, sums
    kept."""
    for k in np.nonzero(touched)[0]:
        row = W[k]
        row[row < LEAST] = 0.0
        if (row > 0).sum() > MOST_BONES:
            keep = np.argsort(row)[-MOST_BONES:]
            mask = np.zeros_like(row, bool)
            mask[keep] = True
            row[~mask] = 0.0
        s = row.sum()
        if s > 0:
            W[k] = row / s
    idx = np.nonzero(touched)[0]
    ilist = [int(i) for i in idx]
    for c, gname in enumerate(names):
        vg = obj.vertex_groups.get(gname) or obj.vertex_groups.new(name=gname)
        vg.remove(ilist)
        vals = W[idx, c]
        for k in np.nonzero(vals > 0)[0]:
            vg.add([int(idx[k])], float(vals[k]), "REPLACE")


def split(t):
    """The (Hips, HipBend, Thigh) shares of a point whose thigh share is t."""
    t = np.clip(t, 0.0, 1.0)
    hips = np.clip(1 - 2 * t, 0.0, 1.0)
    thigh = np.clip(2 * t - 1, 0.0, 1.0)
    return hips, 1 - hips - thigh, thigh


# ---- the bones --------------------------------------------------------------------------------------------------------

def joints(rig, name):
    """Each side's hip joint (its Thigh's head) and the thigh's line down to the knee, in world space."""
    mw = rig.matrix_world
    out = {}
    for side, _ in SIDES:
        thigh = rig.data.bones[f"{name}_Thigh_{side}"]
        shin = rig.data.bones[f"{name}_Shin_{side}"]
        J = mw @ thigh.head_local
        K = mw @ shin.head_local
        out[side] = (np.array(J), np.array((K - J).normalized()))
    return out


def make_bones(rig, name):
    """A HipBend each side (made again if there): a child of Hips at the thigh's joint, pointing up with no roll."""
    view = bpy.context.view_layer
    for obj in view.objects:
        obj.select_set(False)
    hidden = rig.hide_get()
    view.objects.active = rig
    rig.hide_set(False)
    rig.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bones = rig.data.edit_bones
    for side, _ in SIDES:
        thigh = bones[f"{name}_Thigh_{side}"]
        parents = [(f"{name}_{b}_{side}", "Hips") for b, _s in CHAIN] + [(f"{name}_{p[0]}_{side}", p[1]) for p in PUSHES]
        for bname, parent in parents:
            if bname in bones:
                bones.remove(bones[bname])
            bone = bones.new(bname)
            bone.head = thigh.head.copy()
            bone.tail = bone.head + Vector((0, 0, BONE_LENGTH))
            bone.roll = 0.0
            bone.use_deform = True
            bone.use_connect = False
            bone.parent = bones[f"{name}_{parent}" if parent == "Hips" else f"{name}_{parent}_{side}"]
    bpy.ops.object.mode_set(mode="OBJECT")
    rig.hide_set(hidden)
    import joint_bones as jb
    for side, _ in SIDES:
        for bname in [f"{name}_{b}_{side}" for b, _s in CHAIN] + [f"{name}_{p[0]}_{side}" for p in PUSHES]:
            jb.copy_shape_shift(rig, f"{name}_Thigh_{side}", bname)


def add_drivers(rig, name):
    """In Blender each bend follows its share of its thigh's turn and each push its thigh's swing forwards, as the game
    does (hip.ts; quaternions, plain expressions, so they run with scripts off). Posing her by hand in Blender then
    bends her hips as the game will."""
    import joint_bones as jb
    for side, sx in SIDES:
        thigh = f"{name}_Thigh_{side}"
        for b, share in CHAIN:
            jb.share_driver(rig, f"{name}_{b}_{side}", thigh, share)
        for b, _parent, _src, _m, push, ramp in PUSHES:
            jb.push_driver(rig, f"{name}_{b}_{side}", thigh, "hip", push, ramp, sx)


# ---- her skin's weights -----------------------------------------------------------------------------------------------

def thigh_share(co, J, axis, sx, current):
    """The thigh's share of Hips + Thigh by where a point lies round the leg (SHARE)."""
    d = co - J
    h = d @ axis
    rad = d - np.outer(h, axis)
    # Round the leg: front (+y), outside (+x on her right, -x on her left), back, inside, as weights summing to 1.
    fy = rad[:, 1]
    fx = rad[:, 0] * sx
    r = np.maximum(np.hypot(fx, fy), 1e-9)
    cf, sf = fy / r, fx / r
    wts = {"front": np.maximum(cf, 0) ** 2, "back": np.maximum(-cf, 0) ** 2,
           "outside": np.maximum(sf, 0) ** 2, "inside": np.maximum(-sf, 0) ** 2}
    mid = sum(wts[k] * SHARE[k][0] for k in wts)
    width = sum(wts[k] * SHARE[k][1] for k in wts)
    return _ss(mid - width / 2, mid + width / 2, h), h, wts["front"]


# What each of her bones round the hip does as she sits: turns with her hips (A), half with her thigh (B), all of it (C).
# Glute and Belly are soft bones on Hips, ThighSoft on Thigh: they ride with their bone, so they're shared out with it.
CLASSES = {"A": ("Hips", "Glute_{s}", "Belly"), "Bh": ("HipBendHi_{s}",), "B": ("HipBend_{s}",),
           "Bl": ("HipBendLo_{s}",), "C": ("Thigh_{s}", "ThighSoft_{s}"), "P": ("HipFront_{s}", "HipRear_{s}", "HipInner_{s}")}
# Where a point had nothing of a class, it gets this mix of the class's bones (the thigh's, as it is below the hip).
FRESH = {"A": (1.0, 0.0, 0.0), "Bh": (1.0,), "B": (1.0,), "Bl": (1.0,), "C": (0.6, 0.4)}


def weight_body(body, rig, name):
    """Her skin's weight round each hip joint shared out over Hips (and its soft bones), the bend chain (HipBendHi,
    HipBend, HipBendLo) and Thigh (and its) by the thigh's share t (see the module's notes), then the push helpers' shares
    (HipFront, HipRear). Returns counts."""
    me = body.data
    co = _coords(body)
    edges = _edges(me)
    W, names = _weights(body)
    for b in bone_names(name) + push_names(name):
        if b not in names:
            names.append(b)
            W = np.hstack([W, np.zeros((len(W), 1))])
            body.vertex_groups.new(name=b)
    col = {n: i for i, n in enumerate(names)}
    skin = _material_mask(me, NOT_SURFACE, invert=True)
    crotch = _material_mask(me, CROTCH)
    # The skin round her crotch's own pieces eases in from its own share.
    ci = np.nonzero(crotch)[0]
    kd = KDTree(len(ci))
    for k, i in enumerate(ci):
        kd.insert(co[i], k)
    kd.balance()
    near = np.full(len(co), 1.0)
    cand = np.nonzero(skin & ~crotch & (co[:, 2] > 0.7) & (co[:, 2] < 1.15) & (np.abs(co[:, 0]) < 0.2))[0]
    for i in cand:
        _p, _k, dist = kd.find(co[i])
        near[i] = dist
    before = W.copy()
    J = joints(rig, name)
    counts = layout(co, edges, W, col, skin, crotch, near, J, name)
    counts["overlay_points"] = _overlays_follow(body, W, col, name, skin, co)
    W = _limit(W)
    touched = np.abs(W - before).max(1) > 1e-7
    _write(body, W, names, touched)
    counts["points_changed"] = int(touched.sum())
    body[BEND_PROP] = json.dumps({"share": SHARE, "bend": BEND_SHARE, "mid_fade": MID_FADE, "crotch_fade": CROTCH_FADE,
                                  "passes": PASSES, "steps": list(jm.STEPS), "front_chord": FRONT_CHORD})
    return counts


def _limit(W):
    return jm.limit(W, MOST_BONES, LEAST)


def layout(co, edges, W, col, skin, crotch, near, J, name):
    """The weights round each hip (no Blender): W (points x groups, columns `col` by name) laid out in place. `near` is
    each skin point's distance to her crotch's pieces, J each side's (joint, thigh line). Returns counts."""
    counts = {}
    for side, sx in SIDES:
        cls = {c: [col[f"{name}_{b.format(s=side)}"] for b in bs if f"{name}_{b.format(s=side)}" in col]
               for c, bs in CLASSES.items()}
        cls["P"] = [col[f"{name}_{p[0]}_{side}"] for p in PUSHES if f"{name}_{p[0]}_{side}" in col]
        A, Bh, B, Bl, C = (W[:, cls[c]].sum(1) for c in ("A", "Bh", "B", "Bl", "C"))
        push = W[:, cls["P"]].sum(1) if cls["P"] else 0.0
        # Each push helper's weight counts as the bone it took it from (Hips 0, the half bend 1/2, Thigh 1).
        pushed_t = sum(W[:, col[f"{name}_{b}_{side}"]] * {"A": 0.0, "Bh": 0.25, "B": 0.5, "Bl": 0.75, "chain": 0.5,
                                                         "C": 1.0}[src]
                       for b, _p, src, *_ in PUSHES if f"{name}_{b}_{side}" in col)
        P = A + Bh + B + Bl + C + push
        Jp, axis = J[side]
        mine = (co[:, 0] * sx) > 0.0
        current = np.where(P > 0, (0.25 * Bh + 0.5 * B + 0.75 * Bl + C + pushed_t) / np.maximum(P, 1e-9), 0.0)
        share, h, front = thigh_share(co, Jp, axis, sx, current)
        inreach = (h > REACH[0]) & (h < REACH[1]) & (P > 0.02) & mine
        # Laid out again on her skin; her crotch's own pieces keep their share and are only shared out over the bones.
        ease = np.minimum(_ss(MID_FADE[0], MID_FADE[1], np.abs(co[:, 0])), _ss(CROTCH_FADE[0], CROTCH_FADE[1], near))
        if CROTCH_EASE is None:
            zone = inreach & skin & ~crotch
        else:
            # The outsides of her outer lips go with her thighs too, more the further out: sat with her knees
            # together her thighs closed over her vulva instead of leaving it in a pinched V (the user, 2026-12-05).
            zone = inreach & skin
            ease = np.where(crotch, _ss(CROTCH_EASE[0], CROTCH_EASE[1], np.abs(co[:, 0])), ease)
        ease *= _ss(REACH[0], REACH[0] + 0.04, h) * (1 - _ss(REACH[1] - 0.04, REACH[1], h))
        t = np.where(zone, current + (share - current) * ease, current)
        # Smoothed over the laid-out skin, and over the outer edge of her crotch's pieces (the outsides of her outer lips,
        # into her groin crease), so her groin isn't a step in t that her thigh folds over in shards as it rises.
        loose = zone & (ease > 0.02)
        if CROTCH_LOOSE is not None:
            loose |= inreach & crotch & (np.abs(co[:, 0]) > CROTCH_LOOSE)
        # Round her side and rear smoothed PASSES; at the front FRONT_PASSES (by how much a point faces the front).
        facing = np.clip(front, 0.0, 1.0)
        t = smooth(edges, t, loose, PASSES) * (1 - facing) + smooth(edges, t, loose, FRONT_PASSES) * facing
        # Over the bend chain (joint_math.chain): Hips, a quarter, half and three-quarter bend, Thigh.
        hs, bh, bm, bl, ts = jm.chain(t)
        # Over the front of her hip the skin folds as she sits rather than turning round the joint: there it's shared
        # straight between Hips and Thigh (by t, so it shapes the same), and it creases in instead of standing up in a
        # ridge across the tops of her thighs (the user's desk webcam shot, 2026-12-05). Round her side and rear the bend
        # keeps her volume.
        chord = FRONT_CHORD * front
        hs = hs * (1 - chord) + (1 - t) * chord
        ts = ts * (1 - chord) + t * chord
        bh, bm, bl = bh * (1 - chord), bm * (1 - chord), bl * (1 - chord)
        todo = np.nonzero(inreach & ((skin & ~crotch) | (crotch if CROTCH_SPLIT else False)))[0]
        if cls["P"]:
            W[np.ix_(todo, cls["P"])] = 0.0
        for c, part in (("A", hs), ("Bh", bh), ("B", bm), ("Bl", bl), ("C", ts)):
            cols = cls[c]
            old = W[np.ix_(todo, cols)]
            tot = old.sum(1, keepdims=True)
            mix = np.where(tot > 1e-6, old / np.maximum(tot, 1e-9), np.array(FRESH[c])[None, :len(cols)])
            W[np.ix_(todo, cols)] = mix * (part[todo] * P[todo])[:, None]
        # The push helpers (HipFront, HipRear) take their shares where their masks say.
        _pushes(co, edges, W, col, name, side, sx, Jp, axis, inreach & skin & ~crotch)
        counts[f"zone_{side}"] = int(zone.sum())
        counts[f"crotch_{side}"] = int((inreach & crotch).sum())
        counts[f"bend_{side}"] = int((W[:, cls["B"][0]] > LEAST).sum())
    return counts


SHARED = ("Hips", "Glute_L", "Glute_R", "Belly", "HipBend_L", "HipBend_R", "Thigh_L", "Thigh_R", "ThighSoft_L",
          "ThighSoft_R", "HipBendHi_L", "HipBendHi_R", "HipBendLo_L", "HipBendLo_R", "HipFront_L", "HipFront_R",
          "HipRear_L", "HipRear_R", "HipInner_L", "HipInner_R")


def _overlays_follow(body, W, col, name, skin, co):
    """The patches drawn on her skin (underwear, pubic hair, areolae) take the Hips / HipBend / Thigh shares of her
    nearest skin points."""
    me = body.data
    mats = [m.name if m else "" for m in me.materials]
    overlay = np.zeros(len(co), bool)
    for p in me.polygons:
        if mats[p.material_index] in OVERLAYS:
            overlay[list(p.vertices)] = True
    overlay &= ~skin
    shared = [col[f"{name}_{g}"] for g in SHARED]
    keep = np.nonzero(skin & (W[:, shared].sum(1) > 0))[0]
    kd = KDTree(len(keep))
    for k, i in enumerate(keep):
        kd.insert(co[i], k)
    kd.balance()
    moved = 0
    for i in np.nonzero(overlay)[0]:
        total = W[i, shared].sum()
        if total <= 0:
            continue
        share = np.zeros(len(shared))
        wsum = 0.0
        for _p, q, d in kd.find_n(Vector(co[i]), 3):
            w = 1.0 / (d + 0.001)
            row = W[keep[q], shared]
            share += w * row / max(row.sum(), 1e-9)
            wsum += w
        W[i, shared] = total * share / wsum
        moved += 1
    return moved


# ---- her clothes and stains -------------------------------------------------------------------------------------------

def _keeps_own(obj, name):
    """Her hair, eyes, brows, lashes, mouth and shoes keep theirs; her piercings ride what they're through."""
    rest = obj.name[len(name) + 1:]
    return rest.startswith(("Hair", "BodyEye", "BodyBrows", "BodyLash", "BodyMouth", "Shoes")) or rest in (
        "JewelNipples", "JewelNavel", "JewelHood")


def body_share_tree(body, name):
    groups = [f"{name}_{g}" for g in SHARED]
    W, names = _weights(body)
    cols = [names.index(g) if g in names else None for g in groups]
    skin = _material_mask(body.data, NOT_SURFACE, invert=True)
    co = _coords(body)
    share = np.stack([W[:, c] if c is not None else np.zeros(len(W)) for c in cols], axis=1)
    keep = np.nonzero(skin & (share.sum(1) > 0))[0]
    kd = KDTree(len(keep))
    for k, i in enumerate(keep):
        kd.insert(co[i], k)
    kd.balance()
    s = share[keep]
    return kd, s / np.maximum(s.sum(1, keepdims=True), 1e-9)


def transfer(obj, body, name, tree=None, reach=0.04):
    """A worn mesh's Hips / HipBend / Thigh weight shared out as on the skin nearest each point (within `reach`).
    Returns points changed."""
    if _keeps_own(obj, name):
        return 0
    groups = [f"{name}_{g}" for g in SHARED]
    W, names = _weights(obj)
    for g in groups:
        if g not in names:
            names.append(g)
            W = np.hstack([W, np.zeros((len(W), 1))])
    cols = [names.index(g) for g in groups]
    total = W[:, cols].sum(1)
    idx = np.nonzero(total > 0)[0]
    if not len(idx):
        return 0
    if tree is None:
        tree = body_share_tree(body, name)
    kd, bshare = tree
    co = _coords(obj)
    before = W.copy()
    for i in idx:
        found = [f for f in kd.find_n(Vector(co[i]), 3) if f[2] <= reach]
        if not found:
            continue
        wsum = 0.0
        share = np.zeros(len(groups))
        for _p, q, d in found:
            w = 1.0 / (d + 0.002)
            share += w * bshare[q]
            wsum += w
        share /= wsum
        if share.sum() <= 0:
            continue
        W[i, cols] = total[i] * share / share.sum()
    touched = np.abs(W - before).max(1) > 1e-7
    if touched.any():
        _write(obj, W, names, touched)
    return int(touched.sum())


def apply(rig, meshes, name="Female", reweight_body=False, drivers=True):
    """Gives her the HipBend bones (at her thigh joints) and her skin's weights round them, and shares them out to
    everything she wears. Her body's own weights are kept if it has them already (a merge) unless reweight_body."""
    meshes = [o for o in meshes if o.type == "MESH"]
    body = next(o for o in meshes if o.name == f"{name}_Body")
    summary = {}
    make_bones(rig, name)
    if (reweight_body or body.vertex_groups.get(f"{name}_HipBendHi_R") is None or not body.get(BEND_PROP)
            or "steps" not in json.loads(body.get(BEND_PROP))):
        summary["body"] = weight_body(body, rig, name)
    if drivers:
        add_drivers(rig, name)
    tree = body_share_tree(body, name)
    counts = {}
    for obj in meshes:
        if obj is body:
            continue
        n = transfer(obj, body, name, tree)
        if n:
            counts[obj.name] = n
    summary["meshes"] = counts
    return summary

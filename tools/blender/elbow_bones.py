"""
Her elbows (2026-12-05): a bend bone at each elbow, and her skin's UpperArm/forearm weights laid out round it, so a
sharply bent elbow (her hand to her hair, her phone up: 120-145 degrees) creases at the inside and stays round at the
point instead of folding like a hinge in a tube.

Before this her skin blended UpperArm into the forearm's bones (ForeTwist, ForeTwistMid, ForeArm: hand_bones.py) over
some 6 cm across the joint. Linear blend skinning takes a point half one bone's and half the other's along the chord
between where each would put it, so at 130 degrees the points round the joint came in towards it by up to 58%
(1 - cos 65): the elbow thinned to a pinch and the upper arm above it looked thin.

Per side (<name> is "Female"; every bone points up with no roll):

  <name>_ElbowBend_<side>   a child of UpperArm, its joint the elbow's (ForeArm_<side>'s head). The game turns it by half
                            of the forearm's bend (its turn less its twist about its own length, the part ForeTwist
                            keeps), every frame, whoever posed the arm (src/engine/elbow.ts, Tarven src/game/elbow.ts).

The skin round the joint shares its UpperArm + forearm weight over UpperArm, ElbowBend and the forearm's bones by the
forearm's share t, as hip_bones.py does at her hips (hip_bones.split): at 130 degrees the worst point comes in by 16%.
t (SHARE) is a short blend centred on the joint at the inside of the elbow (the crease) and its sides, and shorter and a
little higher at the point of the elbow (the olecranon is the forearm's), then smoothed. The forearm's own split into
its twist bones (hand_bones.shares) is kept. The game's sliders shape ElbowBend as half UpperArm, half ForeArm.

apply() runs on the master (tarven_bridge/elbow_rig.py, merge_build after the hand and shoulder bones).
"""
import json

import bpy
import numpy as np
from mathutils import Vector
from mathutils.kdtree import KDTree

import hip_bones as hb
import joint_bones as jb
import joint_math as jm

SIDES = (("R", 1), ("L", -1))
BEND_PROP = "tarven_elbow_bend"
BONE_LENGTH = 0.025
BEND_SHARE = 0.5
# The forearm's share of the arm's weight round the elbow, by h (metres along the upper arm's line past the elbow) and
# which way round the arm a point lies: (h where the blend is half way, its width). The inside of her elbow faces +y
# (forwards) at rest; the point of her elbow -y.
SHARE = {"front": (0.0, 0.06), "outside": (0.0, 0.06), "back": (-0.008, 0.04), "inside": (0.0, 0.06)}
REACH = (-0.09, 0.09)
RADIUS = 0.08
PASSES = 120
CLASSES = {"A": ("UpperArm_{s}",), "B": ("ElbowBend_{s}",), "C": ("ForeTwist_{s}", "ForeTwistMid_{s}", "ForeArm_{s}")}
# The bend chain (joint_bones.py): a quarter, half and three-quarter bend, children of UpperArm at the elbow.
CHAIN = (("ElbowBendHi", 0.25), ("ElbowBend", 0.5), ("ElbowBendLo", 0.75))
# Push helpers: (name, parent, the weight it takes (A upper arm, B half bend, C forearm), mask, push, ramp or None).
PUSHES = (
    ("ElbowPoint", "ElbowBend", "B", {"sector": "back", "pow": 2, "h": (-0.05, -0.02, 0.025, 0.05)}, jm.ELBOW_POINT,
     None),
    ("ElbowInner", "UpperArm", "A", {"sector": "front", "pow": 3, "h": (-0.12, -0.07, -0.01, 0.01)}, jm.ELBOW_INNER,
     jm.ELBOW_DEEP),
    ("ElbowFore", "ForeTwist", "C", {"sector": "front", "pow": 3, "h": (-0.01, 0.01, 0.07, 0.12)}, jm.ELBOW_FORE,
     jm.ELBOW_DEEP),
)
# Laid out over points this far out from her middle (her arm, not her side beside it).
ARM_X = 0.11
CHAIN_PASSES = 60
FRESH = {"A": (1.0,), "B": (1.0,), "C": (1.0, 0.0, 0.0)}
NOT_SURFACE = hb.NOT_SURFACE
SHARED = ("ElbowBendHi_L", "ElbowBendHi_R", "ElbowBendLo_L", "ElbowBendLo_R", "ElbowPoint_L", "ElbowPoint_R",
          "ElbowInner_L", "ElbowInner_R", "ElbowFore_L", "ElbowFore_R",
          "UpperArm_L", "UpperArm_R", "ElbowBend_L", "ElbowBend_R", "ForeTwist_L", "ForeTwist_R", "ForeTwistMid_L",
          "ForeTwistMid_R", "ForeArm_L", "ForeArm_R")


def bone_names(name):
    return [f"{name}_{b}_{side}" for side, _ in SIDES for b in [c[0] for c in CHAIN] + [p[0] for p in PUSHES]]


def joints(rig, name):
    """Each side's elbow (ForeArm's head) and the upper arm's line down to it, in world space."""
    mw = rig.matrix_world
    out = {}
    for side, _ in SIDES:
        upper = rig.data.bones[f"{name}_UpperArm_{side}"]
        fore = rig.data.bones[f"{name}_ForeArm_{side}"]
        E = mw @ fore.head_local
        S = mw @ upper.head_local
        out[side] = (np.array(E), np.array((E - S).normalized()))
    return out


def make_bones(rig, name):
    """The bend chain at each elbow (children of UpperArm) and the push helpers, made again if there."""
    done = jb.edit(rig)
    bones = rig.data.edit_bones
    for side, _ in SIDES:
        E = bones[f"{name}_ForeArm_{side}"].head.copy()
        for b, _share in CHAIN:
            jb.make_bone(bones, f"{name}_{b}_{side}", f"{name}_UpperArm_{side}", E, BONE_LENGTH)
        for b, parent, *_ in PUSHES:
            jb.make_bone(bones, f"{name}_{b}_{side}", f"{name}_{parent}_{side}", E, BONE_LENGTH)
    done()


def add_drivers(rig, name):
    """In Blender each bend follows its share of its forearm's bend, its turn about its own length taken off after its
    bend about the elbow's hinge (the game's elbow.ts and hand.ts do the same; the forearm is carried 16 degrees out
    from square to the hinge, so a turn taken off about the forearm alone read a plain bend as a twist), and each push
    its share of the bend. The twist bones follow too, so posing her forearm by hand here twists her as the game will.
    A driver's expression holds at most 255 characters, so the forearm's twist and swing are worked out first into the
    rig's own properties (forearm_props) and the bones read those."""
    for side, sx in SIDES:
        fore = f"{name}_ForeArm_{side}"
        ax = forearm_axis(rig, name, side)
        forearm_props(rig, name, side, ax)
        for b, share in CHAIN:
            _swing_share_driver(rig, f"{name}_{b}_{side}", side, share)
        for b, _parent, _src, _m, push, ramp in PUSHES:
            jb.push_driver(rig, f"{name}_{b}_{side}", fore, "elbow", push, ramp, sx)
        twist_drivers(rig, name, side, ax)


def forearm_axis(rig, name, side):
    """The forearm's length (elbow to wrist) in its own frame (x her right, y up, z back), as hand.ts reads it."""
    d = rig.data.bones[f"{name}_Hand_{side}"].head_local - rig.data.bones[f"{name}_ForeArm_{side}"].head_local
    d = d.normalized()
    return (round(d.x, 6), round(d.z, 6), round(-d.y, 6))


def _prop_driver(rig, prop, source, expr, extra=()):
    """rig[prop] driven by `expr` of the source bone's local w, x, y, z (and rig properties `extra`, by name)."""
    rig[prop] = 0.0
    rig.driver_remove(f'["{prop}"]')
    d = rig.driver_add(f'["{prop}"]').driver
    d.type = "SCRIPTED"
    jb._vars(d, rig, source)
    for var_name, other in extra:
        v = d.variables.new()
        v.name = var_name
        v.type = "SINGLE_PROP"
        v.targets[0].id = rig
        v.targets[0].data_path = f'["{other}"]'
    d.expression = expr
    assert len(expr) < 256, (prop, len(expr))


def forearm_props(rig, name, side, ax):
    """The rig's properties tarven_tw_<side> (half the forearm's own turn about its length, its bend about the hinge taken
    off first) and tarven_sw<w|x|y|z>_<side> (the forearm's turn less that: its swing)."""
    fore = f"{name}_ForeArm_{side}"
    x0, y0, z0 = ax
    c, s = "cos(atan2(x,w))", "sin(atan2(x,w))"
    rw, rx, ry, rz = f"({c}*w+{s}*x)", f"({c}*x-{s}*w)", f"({c}*y+{s}*z)", f"({c}*z-{s}*y)"
    tw = f"tarven_tw_{side}"
    _prop_driver(rig, tw, fore, f"atan2({rx}*{x0}+{ry}*{y0}+{rz}*{z0},{rw})")
    dot = f"(x*{x0}+y*{y0}+z*{z0})"
    for ch, expr in (("w", f"w*cos(t)+{dot}*sin(t)"),
                     ("x", f"x*cos(t)-w*sin(t)*{x0}-(y*{z0}-z*{y0})*sin(t)"),
                     ("y", f"y*cos(t)-w*sin(t)*{y0}-(z*{x0}-x*{z0})*sin(t)"),
                     ("z", f"z*cos(t)-w*sin(t)*{z0}-(x*{y0}-y*{x0})*sin(t)")):
        _prop_driver(rig, f"tarven_sw{ch}_{side}", fore, expr, extra=(("t", tw),))


def _swing_share_driver(rig, bone, side, share):
    """`bone` turned by `share` of the forearm's swing (the rig's tarven_sw*_<side>)."""
    pb = rig.pose.bones[bone]
    pb.rotation_mode = "QUATERNION"
    pb.driver_remove("rotation_quaternion")
    half = "atan2(sqrt(x*x+y*y+z*z),w)"
    vlen = "sqrt(x*x+y*y+z*z+1e-12)"
    for i, expr in enumerate((f"cos({share}*{half})", f"sin({share}*{half})*x/{vlen}",
                              f"sin({share}*{half})*y/{vlen}", f"sin({share}*{half})*z/{vlen}")):
        d = pb.driver_add("rotation_quaternion", i).driver
        d.type = "SCRIPTED"
        for v in list(d.variables):
            d.variables.remove(v)
        for ch in "wxyz":
            v = d.variables.new()
            v.name = ch
            v.type = "SINGLE_PROP"
            v.targets[0].id = rig
            v.targets[0].data_path = f'["tarven_sw{ch}_{side}"]'
        d.expression = expr


def twist_drivers(rig, name, side, ax):
    """ForeTwist and ForeTwistMid turned back by all and half of the forearm's own turn about its length (hand.ts)."""
    x0, y0, z0 = ax
    for b, share in (("ForeTwist", 1.0), ("ForeTwistMid", 0.5)):
        pb = rig.pose.bones.get(f"{name}_{b}_{side}")
        if pb is None:
            continue
        pb.rotation_mode = "QUATERNION"
        pb.driver_remove("rotation_quaternion")
        for i, expr in enumerate((f"cos({share}*t)", f"-sin({share}*t)*{x0}", f"-sin({share}*t)*{y0}",
                                  f"-sin({share}*t)*{z0}")):
            d = pb.driver_add("rotation_quaternion", i).driver
            d.type = "SCRIPTED"
            for v in list(d.variables):
                d.variables.remove(v)
            v = d.variables.new()
            v.name = "t"
            v.type = "SINGLE_PROP"
            v.targets[0].id = rig
            v.targets[0].data_path = f'["tarven_tw_{side}"]'
            d.expression = expr


def _half_driver(rig, bone, source):
    pb = rig.pose.bones[bone]
    pb.rotation_mode = "QUATERNION"
    pb.driver_remove("rotation_quaternion")
    norm = "sqrt((1+w)*(1+w)+x*x+y*y+z*z)"
    for i, expr in enumerate((f"(1+w)/{norm}", f"x/{norm}", f"y/{norm}", f"z/{norm}")):
        d = pb.driver_add("rotation_quaternion", i).driver
        d.type = "SCRIPTED"
        for v in list(d.variables):
            d.variables.remove(v)
        for ch in "wxyz":
            var = d.variables.new()
            var.name = ch
            var.type = "TRANSFORMS"
            tgt = var.targets[0]
            tgt.id = rig
            tgt.bone_target = source
            tgt.transform_type = f"ROT_{ch.upper()}"
            tgt.rotation_mode = "QUATERNION"
            tgt.transform_space = "LOCAL_SPACE"
        d.expression = expr


def forearm_share(co, E, axis, sx):
    d = co - E
    h = d @ axis
    rad = d - np.outer(h, axis)
    fy, fx = rad[:, 1], rad[:, 0] * sx
    r = np.maximum(np.hypot(fx, fy), 1e-9)
    cf, sf = fy / r, fx / r
    wts = {"front": np.maximum(cf, 0) ** 2, "back": np.maximum(-cf, 0) ** 2,
           "outside": np.maximum(sf, 0) ** 2, "inside": np.maximum(-sf, 0) ** 2}
    mid = sum(wts[k] * SHARE[k][0] for k in wts)
    width = sum(wts[k] * SHARE[k][1] for k in wts)
    return hb._ss(mid - width / 2, mid + width / 2, h), h, np.linalg.norm(rad, axis=1)


def weight_body(body, rig, name):
    """Her skin round each elbow laid over UpperArm, the bend chain and the forearm's bones by the forearm's share t
    (SHARE), then the push helpers' shares (joint_bones.layout_hinge, add_pushes). Returns counts."""
    co, edges, W, names, skin = jb.body_data(body)
    n0 = len(names)
    for g in bone_names(name):
        W, _ = jb.ensure(W, names, g)
    for g in names[n0:]:
        body.vertex_groups.new(name=g)
    col = {n: i for i, n in enumerate(names)}
    before = W.copy()
    counts = {}
    J = joints(rig, name)
    for side, sx in SIDES:
        E = np.array(rig.matrix_world @ rig.data.bones[f"{name}_ForeArm_{side}"].head_local)
        H = np.array(rig.matrix_world @ rig.data.bones[f"{name}_Hand_{side}"].head_local)
        axis = (H - E) / np.linalg.norm(H - E)
        cols = {"A": [col[f"{name}_UpperArm_{side}"]],
                "C": [col[f"{name}_{b}_{side}"] for b in ("ForeTwist", "ForeTwistMid", "ForeArm")],
                "chain": [col[f"{name}_{b}_{side}"] for b, _s in CHAIN],
                "push": [col[f"{name}_{p[0]}_{side}"] for p in PUSHES],
                "push_t": [{"A": 0.0, "B": 0.5, "C": 1.0}[p[2]] for p in PUSHES]}
        region = skin & ((co[:, 0] * sx) > ARM_X)
        zone, h, cf, cs = jb.layout_hinge(co, edges, W, cols, E, axis, np.array([0, 1.0, 0]), sx, SHARE, REACH, RADIUS,
                                          CHAIN_PASSES, region, fresh_a=(1.0,), fresh_c=FRESH["C"])
        src = {"A": cols["A"], "B": [cols["chain"][1]], "C": [cols["C"][0]]}
        jb.add_pushes(edges, W, zone, h, cf, cs,
                      [(col[f"{name}_{b}_{side}"], src[sr], m) for b, _p, sr, m, _push, _r in PUSHES])
        counts[f"zone_{side}"] = int(zone.sum())
    W = jm.limit(W)
    counts["points_changed"] = jb.write(body, W, names, before)
    body[BEND_PROP] = json.dumps({"share": SHARE, "bend": BEND_SHARE, "passes": CHAIN_PASSES, "steps": list(jm.STEPS)})
    return counts


def body_share_tree(body, name):
    groups = [f"{name}_{g}" for g in SHARED]
    W, names = hb._weights(body)
    cols = [names.index(g) if g in names else None for g in groups]
    skin = hb._material_mask(body.data, NOT_SURFACE, invert=True)
    co = hb._coords(body)
    share = np.stack([W[:, c] if c is not None else np.zeros(len(W)) for c in cols], axis=1)
    keep = np.nonzero(skin & (share.sum(1) > 0))[0]
    kd = KDTree(len(keep))
    for k, i in enumerate(keep):
        kd.insert(co[i], k)
    kd.balance()
    s = share[keep]
    return kd, s / np.maximum(s.sum(1, keepdims=True), 1e-9)


def transfer(obj, body, name, tree=None, reach=0.05):
    """A worn mesh's arm weight (UpperArm, ElbowBend and the forearm's) shared out as on the skin nearest each point:
    her sleeves bend at the elbow as her arm does."""
    if hb._keeps_own(obj, name):
        return 0
    groups = [f"{name}_{g}" for g in SHARED]
    W, names = hb._weights(obj)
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
    co = hb._coords(obj)
    before = W.copy()
    for i in idx:
        found = [f for f in kd.find_n(Vector(co[i]), 3) if f[2] <= reach]
        if not found:
            continue
        share = np.zeros(len(groups))
        wsum = 0.0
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
        hb._write(obj, W, names, touched)
    return int(touched.sum())


def apply(rig, meshes, name="Female", reweight_body=False, drivers=True, refit=True):
    """Gives her the ElbowBend bones and her skin's weights round them, and shares them out to everything she wears.
    Her body's own weights are kept if it has them already (a merge) unless reweight_body."""
    meshes = [o for o in meshes if o.type == "MESH"]
    body = next(o for o in meshes if o.name == f"{name}_Body")
    summary = {}
    make_bones(rig, name)
    if (reweight_body or body.vertex_groups.get(f"{name}_ElbowBendHi_R") is None or not body.get(BEND_PROP)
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
    if refit:
        # Her garments then take the skin's whole weights under them, as cloth_fit does (and the game as it loads): her
        # sleeves bend at the elbow and her legwear at the hip as her skin does.
        import cloth_fit
        garments = [o for o in meshes if o.name.startswith(f"{name}_Cloth")]
        rep = cloth_fit.fit(body, garments, steps=("weights",))
        summary["garment_weights"] = {k: v.get("weights", 0) for k, v in rep.items()}
    return summary

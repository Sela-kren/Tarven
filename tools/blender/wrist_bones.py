"""
Her wrists (2026-12-05): a half bend. Her skin blended ForeArm into Hand over 3 cm across the wrist (hand_bones.py
WRIST_BLEND), and bent 60 degrees either way the blend's middle came in by 13% (1 - cos 30): the wrist thinned and the
heel of her hand folded into it.

Per side: <name>_WristBend_<side>, a child of ForeArm at the wrist (Hand's head), turned by half the hand's turn
(wrist.ts). The skin across the wrist is laid over ForeArm (with the twist bones it has there), WristBend and Hand by the
hand's share (a 3 cm blend just short of the joint, as hand_bones had it), so bent 60 degrees it comes in by 3.4% at
most. Her thumb's and fingers' weights are left alone. The forearm's twist needs no share here: the wrist's skin is all
ForeArm and Hand, which both carry the whole turn (hand.ts), so it doesn't wring.

The wrist's place is unchanged: the hand rig of 2026-12-05 put it at her wrist's narrowest; bent about a point 1 cm
further on (her capitate, the textbook centre) the measured draw-in was the same.
"""
import bpy
import numpy as np

import joint_bones as jb
import joint_math as jm

SIDES = (("R", 1), ("L", -1))
PROP = "tarven_wrist_bend"
STEPS = (0.0, 0.5, 1.0)
SHARE = {k: (-0.003, 0.03) for k in ("front", "back", "outside", "inside")}
REACH = (-0.06, 0.045)
RADIUS = 0.06
PASSES = 20
A_BONES = ("ForeArm", "ForeTwistMid", "ForeTwist")
C_BONES = ("Hand",)


def bone_names(name):
    return [f"{name}_WristBend_{s}" for s, _ in SIDES]


def groups(name, side):
    return [f"{name}_{b}_{side}" for b in A_BONES + ("WristBend",) + C_BONES]


def make_bones(rig, name):
    done = jb.edit(rig)
    bones = rig.data.edit_bones
    for side, _ in SIDES:
        jb.make_bone(bones, f"{name}_WristBend_{side}", f"{name}_ForeArm_{side}", bones[f"{name}_Hand_{side}"].head.copy())
    done()


def add_drivers(rig, name):
    for side, _ in SIDES:
        jb.share_driver(rig, f"{name}_WristBend_{side}", f"{name}_Hand_{side}", 0.5)


def palm_of(rig, name, side, sx):
    """Out of her palm at rest (world), from her knuckles as hand.ts frameOf reads them."""
    mw = rig.matrix_world
    b = lambda n: np.array(mw @ rig.data.bones[f"{name}_{n}_{side}"].head_local)
    across = b("Index1") - b("Pinky1")
    across /= np.linalg.norm(across)
    down = b("Middle1") - b("Hand")
    down /= np.linalg.norm(down)
    palm = np.cross(across, down) * sx
    return palm / np.linalg.norm(palm), down


def weight_body(body, rig, name):
    co, edges, W, names, skin = jb.body_data(body)
    n0 = len(names)
    for g in bone_names(name):
        W, _ = jb.ensure(W, names, g)
    for g in names[n0:]:
        body.vertex_groups.new(name=g)
    col = {n: i for i, n in enumerate(names)}
    before = W.copy()
    counts = {}
    for side, sx in SIDES:
        J = np.array(rig.matrix_world @ rig.data.bones[f"{name}_Hand_{side}"].head_local)
        palm, down = palm_of(rig, name, side, sx)
        cols = {"A": [col[f"{name}_{b}_{side}"] for b in A_BONES if f"{name}_{b}_{side}" in col],
                "C": [col[f"{name}_{b}_{side}"] for b in C_BONES], "chain": [col[f"{name}_WristBend_{side}"]]}
        region = skin & ((co[:, 0] * sx) > 0.15) & (co[:, 2] < 1.0)
        zone, *_ = jb.layout_hinge(co, edges, W, cols, J, down, palm, sx, SHARE, REACH, RADIUS, PASSES, region,
                                   fresh_a=(1.0, 0.0, 0.0), fresh_c=(1.0,), steps=STEPS)
        counts[f"zone_{side}"] = int(zone.sum())
    W = jm.limit(W)
    counts["points_changed"] = jb.write(body, W, names, before)
    jb.mark(body, PROP, {"share": SHARE, "reach": REACH, "passes": PASSES, "steps": STEPS})
    return counts


def apply(rig, meshes, name="Female", reweight_body=False, drivers=True):
    meshes = [o for o in meshes if o.type == "MESH"]
    body = next(o for o in meshes if o.name == f"{name}_Body")
    summary = {}
    make_bones(rig, name)
    if reweight_body or body.vertex_groups.get(f"{name}_WristBend_R") is None or not body.get(PROP):
        summary["body"] = weight_body(body, rig, name)
    if drivers:
        add_drivers(rig, name)
    counts = {}
    for side, _ in SIDES:
        gs = groups(name, side)
        tree = jb.share_tree(body, gs)
        for obj in meshes:
            if obj is not body:
                n = jb.transfer(obj, name, gs, tree)
                if n:
                    counts[obj.name] = counts.get(obj.name, 0) + n
    summary["meshes"] = counts
    return summary

"""
Her knees (2026-12-05): a corrective knee. Before this her skin blended Thigh into Shin evenly over some 20 cm round the
joint (from 12 cm above it to 8 cm below), and linear blend skinning drew that band in towards the joint as she bent:
at 90 degrees by up to 29%, at 150 (her foot up on the desk chair) by 74%, the front of her knee a hinge's wedge and
the back a slot the calf passed through (48 mm into her thigh at 150).

Per side (<name> is "Female"; each bone points up with no roll, as all hers do, so the game's rest is the identity):

  <name>_KneeBendHi_<side>, <name>_KneeBend_<side>, <name>_KneeBendLo_<side>
        children of Thigh at the knee (Shin's head), turned by 1/4, 1/2 and 3/4 of the shin's turn (knee.ts).
  <name>_KneeCap_<side>   a child of KneeBend: pushed out along the knee's middle line as it bends (joint_math.KNEE_CAP
                          times k = 1 - cos(bend/2)), so her kneecap stays round and stands out.
  <name>_KneeBack_<side>  a child of Thigh: the back of her thigh above the knee drawn in towards the bone (KNEE_BACK)
                          from 100 degrees on, as the calf presses on it;
  <name>_KneeCalf_<side>  a child of Shin: her calf likewise (KNEE_CALF), so the two meet instead of passing through.

The joint itself (Shin's head) is where the build puts it. (It was moved 1.2 cm back for a day, to her femur's
condyles; turned about there, and with the kneecap pushed out, her knee read as an extra segment sat down: the user.)

The skin round the knee is laid out over Thigh (and ThighSoft, its soft bone), the three bends and Shin by the shin's share t
(SHARE: a 7 cm blend centred on the joint at the front and sides, 4.5 cm a little below it at the back for a clean
crease), smoothed; then each push helper takes its share where its mask says. Measured (her right leg, the game's
skinning): worst draw-in at 150 degrees 9% (was 74%), at 90 2% (was 29%); nothing passes through at 120 or 150.

apply() runs on the master (tarven_bridge/joint_rig.py) and in merge_build after the hip and elbow bones.
"""
import bpy
import numpy as np

import hip_bones as hb
import joint_bones as jb
import joint_math as jm

SIDES = (("R", 1), ("L", -1))
PROP = "tarven_knee_bend"
CHAIN = ("KneeBendHi", "KneeBend", "KneeBendLo")
SHARE = {"front": (0.0, 0.07), "back": (0.0, 0.03), "outside": (0.0, 0.07), "inside": (0.0, 0.07)}
# (2026-12-05, later) The back's blend 3 cm wide (was 4.5) and smoothed 30 passes (was 60): wider, the back of her knee
# turned only part of the way as she sat and her calf started a notch behind it (the user); now her calf's line starts
# at the back of her knee.
REACH = (-0.14, 0.12)
RADIUS = 0.11
PASSES = 30
# (helper, parent, which weight it takes (A thigh, B half bend, C shin), mask, push, ramp in degrees or None for k)
PUSHES = (
    ("KneeCap", "KneeBend", "B", {"sector": "front", "pow": 2, "h": (-0.07, -0.035, 0.035, 0.07)}, jm.KNEE_CAP, None),
    ("KneeBack", "Thigh", "A", {"sector": "back", "pow": 2, "h": (-0.24, -0.16, -0.02, 0.01), "smooth": 40}, jm.KNEE_BACK,
     jm.KNEE_DEEP),
    ("KneeCalf", "Shin", "C", {"sector": "back", "pow": 2, "h": (-0.01, 0.02, 0.18, 0.26), "smooth": 40}, jm.KNEE_CALF,
     jm.KNEE_DEEP),
)
A_BONES = ("Thigh", "ThighSoft")
C_BONES = ("Shin",)


def bone_names(name):
    return [f"{name}_{b}_{s}" for s, _ in SIDES for b in CHAIN + tuple(p[0] for p in PUSHES)]


def groups(name, side):
    return [f"{name}_{b}_{side}" for b in A_BONES + CHAIN + tuple(p[0] for p in PUSHES) + C_BONES]


def make_bones(rig, name):
    done = jb.edit(rig)
    bones = rig.data.edit_bones
    for side, _ in SIDES:
        J = bones[f"{name}_Shin_{side}"].head.copy()
        for b in CHAIN:
            jb.make_bone(bones, f"{name}_{b}_{side}", f"{name}_Thigh_{side}", J)
        for b, parent, *_ in PUSHES:
            jb.make_bone(bones, f"{name}_{b}_{side}", f"{name}_{parent}_{side}", J)
    done()
    for side, _ in SIDES:
        for b in CHAIN + tuple(p[0] for p in PUSHES):
            jb.copy_shape_shift(rig, f"{name}_Shin_{side}", f"{name}_{b}_{side}")


def add_drivers(rig, name):
    for side, sx in SIDES:
        shin = f"{name}_Shin_{side}"
        for b, share in zip(CHAIN, jm.STEPS[1:4]):
            jb.share_driver(rig, f"{name}_{b}_{side}", shin, share)
        for b, _parent, _src, _m, push, ramp in PUSHES:
            jb.push_driver(rig, f"{name}_{b}_{side}", shin, "knee", push, ramp, sx)


def weight_body(body, rig, name):
    co, edges, W, names, skin = jb.body_data(body)
    before_names = list(names)
    for side, _ in SIDES:
        for g in groups(name, side):
            W, _ = jb.ensure(W, names, g)
    for g in names[len(before_names):]:
        body.vertex_groups.new(name=g)
    before = np.zeros_like(W)
    before[:, :] = W
    col = {n: i for i, n in enumerate(names)}
    mw = rig.matrix_world
    counts = {}
    for side, sx in SIDES:
        J = np.array(mw @ rig.data.bones[f"{name}_Shin_{side}"].head_local)
        F = np.array(mw @ rig.data.bones[f"{name}_Foot_{side}"].head_local)
        axis = (F - J) / np.linalg.norm(F - J)
        cols = {"A": [col[f"{name}_{b}_{side}"] for b in A_BONES], "C": [col[f"{name}_{b}_{side}"] for b in C_BONES],
                "chain": [col[f"{name}_{b}_{side}"] for b in CHAIN],
                "push": [col[f"{name}_{p[0]}_{side}"] for p in PUSHES],
                "push_t": [{"A": 0.0, "B": 0.5, "C": 1.0}[p[2]] for p in PUSHES]}
        region = skin & ((co[:, 0] * sx) > 0.02)
        zone, h, cf, cs = jb.layout_hinge(co, edges, W, cols, J, axis, np.array([0, 1.0, 0]), sx, SHARE, REACH, RADIUS,
                                          PASSES, region, fresh_a=(1.0, 0.0), fresh_c=(1.0,))
        src = {"A": cols["A"], "B": [cols["chain"][1]], "C": cols["C"]}
        jb.add_pushes(edges, W, zone, h, cf, cs,
                      [(col[f"{name}_{b}_{side}"], src[s], m) for b, _p, s, m, _push, _r in PUSHES])
        counts[f"zone_{side}"] = int(zone.sum())
    W = jm.limit(W)
    counts["points_changed"] = jb.write(body, W, names, before)
    jb.mark(body, PROP, {"share": SHARE, "reach": REACH, "passes": PASSES, "steps": jm.STEPS})
    return counts


def apply(rig, meshes, name="Female", reweight_body=False, drivers=True):
    """Gives her the knee helpers and her skin's weights round them, and shares them out to everything she wears. Her
    body's own weights are kept if it has them already (a merge) unless reweight_body."""
    meshes = [o for o in meshes if o.type == "MESH"]
    body = next(o for o in meshes if o.name == f"{name}_Body")
    summary = {}
    make_bones(rig, name)
    if reweight_body or body.vertex_groups.get(f"{name}_KneeBend_R") is None or not body.get(PROP):
        summary["body"] = weight_body(body, rig, name)
    if drivers:
        add_drivers(rig, name)
    counts = {}
    for side, _ in SIDES:
        gs = groups(name, side)
        tree = jb.share_tree(body, gs)
        for obj in meshes:
            if obj is body:
                continue
            n = jb.transfer(obj, name, gs, tree)
            if n:
                counts[obj.name] = counts.get(obj.name, 0) + n
    summary["meshes"] = counts
    return summary

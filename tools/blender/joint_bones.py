"""
Her corrective joints in Blender (2026-12-05): the generic parts the joint modules share (knee_bones.py, wrist_bones.py,
elbow_bones.py, hip_bones.py, shoulder_bones.py). The numbers and the reasons are in joint_math.py.

- bones: a helper is a child of its joint's parent (or of the joint's half bend) with its head at the joint, pointing up
  with no roll, so the game's rest stays the identity;
- drivers: each bend helper follows a share of its joint's turn, each push helper moves by its push times a ramp of the
  joint's bend, as the game does (src/engine/knee.ts etc.); plain expressions, so they run with scripts off;
- weights: a hinge's skin laid over the parent, the quarter-, half- and three-quarter-bend helpers and the child by the
  child's share t (layout_hinge), then each push helper takes its share of the weight of the bone it hangs from where
  its mask says (add_pushes);
- clothes: each garment point takes the joint's shares of the skin nearest it (transfer).
"""
import json

import bpy
import numpy as np
from mathutils import Vector
from mathutils.kdtree import KDTree

import hip_bones as hb
import joint_math as jm

SIDES = (("R", 1), ("L", -1))
BONE_LENGTH = 0.025


# ---- bones ------------------------------------------------------------------------------------------------------------

def edit(rig):
    """Enters the rig's edit mode (selected, visible); returns a function that leaves it as it was."""
    view = bpy.context.view_layer
    for obj in view.objects:
        obj.select_set(False)
    hidden = rig.hide_get()
    view.objects.active = rig
    rig.hide_set(False)
    rig.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")

    def done():
        bpy.ops.object.mode_set(mode="OBJECT")
        rig.hide_set(hidden)
    return done


def make_bone(bones, name, parent, head, length=BONE_LENGTH):
    """A helper bone (made again if there) at `head` (rig space) under `parent`, pointing up with no roll."""
    if name in bones:
        bones.remove(bones[name])
    bone = bones.new(name)
    bone.head = Vector(head)
    bone.tail = bone.head + Vector((0, 0, length))
    bone.roll = 0.0
    bone.use_deform = True
    bone.use_connect = False
    bone.parent = bones[parent]
    return bone


def copy_shape_shift(rig, src, dst):
    """A helper at a moved joint shapes about the same place as the joint's own bone (joint_pivots.py)."""
    s = rig.data.bones[src].get("shape_shift")
    if s is not None:
        rig.data.bones[dst]["shape_shift"] = list(s)
    elif "shape_shift" in rig.data.bones[dst]:
        del rig.data.bones[dst]["shape_shift"]


# ---- drivers ----------------------------------------------------------------------------------------------------------

def _vars(d, rig, source, channels="wxyz"):
    for v in list(d.variables):
        d.variables.remove(v)
    for ch in channels:
        var = d.variables.new()
        var.name = ch
        var.type = "TRANSFORMS"
        tgt = var.targets[0]
        tgt.id = rig
        tgt.bone_target = source
        tgt.transform_type = f"ROT_{ch.upper()}"
        tgt.rotation_mode = "QUATERNION"
        tgt.transform_space = "LOCAL_SPACE"


def share_driver(rig, bone, source, share, untwist=None):
    """`bone` turned by `share` of `source`'s local turn (slerp from rest), as plain expressions. With `untwist` (a unit
    axis (x, y, z) in source's frame), the source's own turn about that axis is taken off first, after its bend about
    x (the hinge) is: the elbow's carried forearm (joint_math.hinge_twist)."""
    pb = rig.pose.bones[bone]
    pb.rotation_mode = "QUATERNION"
    pb.driver_remove("rotation_quaternion")
    if untwist is None:
        q = ("w", "x", "y", "z")
    else:
        # q = Rx(b) * Ra(t): with b = 2 atan2(x, w) the hinge's turn, the rest r = Rx(-b) q, t its turn about a, and the
        # swing q * Ra(-t). Written out in w, x, y, z (simple expressions only).
        ax, ay, az = untwist
        hb_ = "atan2(x,w)"
        c, s = f"cos({hb_})", f"sin({hb_})"
        # r = (c w + s x, c x - s w, c y + s z, c z - s y)
        rw, rx, ry, rz = f"({c}*w+{s}*x)", f"({c}*x-{s}*w)", f"({c}*y+{s}*z)", f"({c}*z-{s}*y)"
        tw = f"atan2({rx}*{ax}+{ry}*{ay}+{rz}*{az},{rw})"
        ct, st = f"cos({tw})", f"sin({tw})"
        # swing = q * (ct, -st a)
        q = (f"(w*{ct}+(x*{ax}+y*{ay}+z*{az})*{st})",
             f"(x*{ct}-w*{st}*{ax}-(y*{az}-z*{ay})*{st})",
             f"(y*{ct}-w*{st}*{ay}-(z*{ax}-x*{az})*{st})",
             f"(z*{ct}-w*{st}*{az}-(x*{ay}-y*{ax})*{st})")
    # slerp(1, q, s) for |angle| < pi: angle a = 2 acos(w), axis = v / |v|; (cos(s a/2), sin(s a/2) v/|v|).
    w, x, y, z = q
    vlen = f"sqrt({x}*{x}+{y}*{y}+{z}*{z}+1e-12)"
    half = f"atan2({vlen},{w})"
    exprs = (f"cos({share}*{half})", f"sin({share}*{half})*{x}/{vlen}", f"sin({share}*{half})*{y}/{vlen}",
             f"sin({share}*{half})*{z}/{vlen}")
    for i, expr in enumerate(exprs):
        assert len(expr) < 256, (bone, len(expr))
        d = pb.driver_add("rotation_quaternion", i).driver
        d.type = "SCRIPTED"
        _vars(d, rig, source)
        d.expression = expr


def bend_expr(kind):
    """A joint's bend in radians from its child's local quaternion w, x, y, z (the game's knee.ts / elbow.ts / hip.ts):
    knee: the shin's turn back about x; elbow: the forearm's turn forwards about x; hip: the thigh's swing forwards (its
    hanging line's angle forwards from straight down, whatever it turned out or about)."""
    if kind == "knee":
        return "max(0,2*atan2(-x,w))"
    if kind == "elbow":
        return "max(0,2*atan2(x,w))"
    if kind == "hip":
        # The thigh's hanging line d = q * (0,-1,0): d.y = -(1 - 2(x^2 + z^2)), d.z = -2(y z + w x) ... forwards is -z.
        return "max(0,atan2(2*(y*z+w*x),1-2*(x*x+z*z)))"
    raise ValueError(kind)


def push_driver(rig, bone, source, kind, push, ramp=None, side=1):
    """`bone`'s location: `push` (x, y, z; x mirrored on her left) times k(bend) = 1 - cos(bend/2), or times
    smoothstep over `ramp` (degrees) if given."""
    pb = rig.pose.bones[bone]
    pb.driver_remove("location")
    bend = bend_expr(kind)
    if ramp is None:
        k = f"(1-cos({bend}/2))"
    else:
        k = f"smoothstep({np.radians(ramp[0]):.6f},{np.radians(ramp[1]):.6f},{bend})"
    for i in range(3):
        v = push[i] * (side if i == 0 else 1)
        d = pb.driver_add("location", i).driver
        d.type = "SCRIPTED"
        _vars(d, rig, source)
        d.expression = f"{v:.6f}*{k}" if v else "0"


# ---- weights ----------------------------------------------------------------------------------------------------------

def body_data(body):
    """Her body's points (world), edges, weights (with their group names) and her skin's mask."""
    co = hb._coords(body)
    edges = hb._edges(body.data)
    W, names = hb._weights(body)
    skin = hb._material_mask(body.data, hb.NOT_SURFACE, invert=True)
    return co, edges, W, names, skin


def ensure(W, names, group):
    if group not in names:
        names.append(group)
        W = np.hstack([W, np.zeros((len(W), 1))])
    return W, names.index(group)


def layout_hinge(co, edges, W, cols, J, axis, front, sx, share, reach, radius, passes, region_extra=None,
                 fresh_a=(1.0,), fresh_c=(1.0,), steps=jm.STEPS):
    """Lays a hinge's skin out over its parent's bones (cols["A"]), its bend chain (cols["chain"]: quarter, half,
    three-quarter; or as `steps` says) and its child's bones (cols["C"]) by the child's share t (joint_math.child_share,
    then smoothed; with share None each point keeps the share it has, only spread over the chain), each point's total
    kept. Push helpers' weight (cols["push"]) counts as the half bend's. Returns (zone, h, cf, cs)."""
    A, C, CH, PU = cols["A"], cols["C"], cols["chain"], cols.get("push", [])
    h, r, wts, cf, cs = jm.around(co, J, axis, front, sx)
    tot = W[:, A].sum(1) + W[:, C].sum(1) + W[:, CH].sum(1) + (W[:, PU].sum(1) if PU else 0)
    zone = ((co[:, 0] * sx) > 0) & (h > reach[0]) & (h < reach[1]) & (r < radius) & (tot > 0.02)
    if region_extra is not None:
        zone &= region_extra
    chain_t = sum(W[:, c] * st for c, st in zip(CH, steps[1:-1]))
    # Each push helper's weight counts as the bone it took it from (cols["push_t"]: 0 parent, 0.5 half bend, 1 child).
    pt = cols.get("push_t", [0.5] * len(PU))
    pushed = sum(W[:, c] * t for c, t in zip(PU, pt)) if PU else 0
    cur = np.where(tot > 0, (W[:, C].sum(1) + chain_t + pushed) / np.maximum(tot, 1e-9), 0.0)
    t_new = cur if share is None else jm.child_share(h, wts, share)
    ease = jm.ss(reach[0], reach[0] + 0.03, h) * (1 - jm.ss(reach[1] - 0.03, reach[1], h))
    t = np.where(zone, cur + (t_new - cur) * ease, cur)
    t = jm.smooth(edges, t, zone & (ease > 0.02), passes)
    parts = jm.chain(t, steps)
    todo = np.nonzero(zone)[0]
    if PU:
        W[np.ix_(todo, PU)] = 0.0
    jm.place(W, A, parts[0], todo, tot, fresh_a)
    jm.place(W, C, parts[-1], todo, tot, fresh_c)
    for c, part in zip(CH, parts[1:-1]):
        W[todo, c] = (part * tot)[todo]
    return zone, h, cf, cs


def add_pushes(edges, W, zone, h, cf, cs, pushes):
    """Each push helper takes, where its mask says, that share of the weight of the bones it rides with (same turn):
    pushes = [(col, source cols, mask spec)], mask = {"sector": front/back/outside/inside, "pow", "h": (a, b, c, d),
    "smooth": passes its edges are softened over (10 if not given)}."""
    todo = np.nonzero(zone)[0]
    for col, src, m in pushes:
        c = {"front": cf, "back": -cf, "outside": cs, "inside": -cs}[m["sector"]]
        a, b, cc, d = m["h"]
        mask = np.maximum(c, 0) ** m["pow"] * jm.ss(a, b, h) * (1 - jm.ss(cc, d, h))
        mask = jm.smooth(edges, mask, zone, m.get("smooth", 10))
        take = W[np.ix_(todo, src)] * mask[todo][:, None]
        W[todo, col] += take.sum(1)
        W[np.ix_(todo, src)] -= take


def write(obj, W, names, before):
    """Writes the changed rows (at most four bones a point, sums kept)."""
    touched = np.abs(W - before).max(1) > 1e-7
    hb._write(obj, W, names, touched)
    return int(touched.sum())


# ---- clothes ----------------------------------------------------------------------------------------------------------

def share_tree(body, groups):
    """Her skin's shares among `groups`, and a tree of the skin points that have any."""
    W, names = hb._weights(body)
    cols = [names.index(g) if g in names else None for g in groups]
    skin = hb._material_mask(body.data, hb.NOT_SURFACE, invert=True)
    co = hb._coords(body)
    share = np.stack([W[:, c] if c is not None else np.zeros(len(W)) for c in cols], axis=1)
    keep = np.nonzero(skin & (share.sum(1) > 0))[0]
    kd = KDTree(len(keep))
    for k, i in enumerate(keep):
        kd.insert(co[i], k)
    kd.balance()
    s = share[keep]
    return kd, s / np.maximum(s.sum(1, keepdims=True), 1e-9)


def transfer(obj, name, groups, tree, reach=0.05):
    """A worn mesh's weight among `groups` shared out as on the skin nearest each point (within `reach`). Returns
    points changed. Her hair, eyes, mouth and shoes keep theirs (hip_bones._keeps_own)."""
    if hb._keeps_own(obj, name):
        return 0
    W, names = hb._weights(obj)
    for g in groups:
        W, _ = ensure(W, names, g)
    cols = [names.index(g) for g in groups]
    total = W[:, cols].sum(1)
    idx = np.nonzero(total > 0)[0]
    if not len(idx):
        return 0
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


def overlays_follow(body, groups, overlays=("T_lingerie", "T_pubic", "T_areola")):
    """The patches drawn on her skin (her body's own underwear, pubic and areola shells) take their shares among `groups`
    from the skin nearest them, so they bend with it. Returns points changed."""
    me = body.data
    mats = [m.name if m else "" for m in me.materials]
    over = np.zeros(len(me.vertices), bool)
    for p in me.polygons:
        if mats[p.material_index] in overlays:
            over[list(p.vertices)] = True
    skin = hb._material_mask(me, hb.NOT_SURFACE, invert=True)
    over &= ~skin
    W, names = hb._weights(body)
    for g in groups:
        W, _ = ensure(W, names, g)
    cols = [names.index(g) for g in groups]
    total = W[:, cols].sum(1)
    idx = np.nonzero(over & (total > 0))[0]
    if not len(idx):
        return 0
    co = hb._coords(body)
    keep = np.nonzero(skin & (total > 0))[0]
    kd = KDTree(len(keep))
    for k, i in enumerate(keep):
        kd.insert(co[i], k)
    kd.balance()
    before = W.copy()
    for i in idx:
        share = np.zeros(len(cols))
        wsum = 0.0
        for _p, q, d in kd.find_n(Vector(co[i]), 3):
            w = 1.0 / (d + 0.001)
            row = W[keep[q], cols]
            share += w * row / max(row.sum(), 1e-9)
            wsum += w
        W[i, cols] = total[i] * share / wsum
    return write(body, W, names, before)


def mark(body, prop, settings):
    body[prop] = json.dumps(settings)

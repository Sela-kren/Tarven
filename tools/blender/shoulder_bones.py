"""
Her shoulders and neck (2026-12-05): a collarbone bone each side, and her skin's weights round her neck, shoulders and
armpits made smooth, so raising an arm opens her armpit instead of pinching it into a slot, and bowing her head (her
phone up) bends her neck instead of tearing spikes out of her upper back.

Before this her UpperArm_X hung straight off Torso, and her skin's weights (from the sculpt swap, 2026-11-20) had:
  - Female_Head on her upper back and collarbones in streaks and islands (two spots by her shoulder blades): bowing her
    head pulled those points up out of her back, through any top she wore;
  - a narrow UpperArm/Torso blend across her armpit, and the side of her breast on the bust's soft bones up into it.

Per side (<name> is "Female"; every bone points up with no roll, as all of hers do, so the game's rest is the identity):

  <name>_Clavicle_<side>   a child of Torso, its joint at the top of her breastbone (the sternoclavicular joint). Her
                           UpperArm_<side> is its child now (it was Torso's). The game raises it by a share of the arm's
                           lift past 70 degrees (src/engine/shoulder.ts), turning the arm back by as much, so the
                           shoulder rises as the arm goes up while the arm points where the pose put it.

The joints are kept on her body as "tarven_shoulder_joints" (her right side, in metres; the left is its mirror), so a
merge (merge_build) makes the same bones again: her body is hers (tarven_keep), its weights are kept, and only the
build's armature and clothes need them.

Her skin's weights (weight_body):
  - neck: Female_Head is a harmonic field over her neck (every point the average of its neighbours, no hills or
    holes, so no islands and no streaks): 1 from just under her jaw up, 0 at the base of her neck and everything below
    or outside it. Torso takes the rest.
  - armpits: the bust's soft bones fade out in her armpit (BUST_FADE), and the arm's share of UpperArm + Torso is
    laid out round her shoulder (ARM_BLEND, arm_share): short over the outside of her shoulder, so her deltoid keeps
    its volume, wide in her armpit, so it opens without a slot.
  - collarbones: the clavicle takes the torso's share over the top of her shoulder, fading out down her chest and back
    and towards her neck (a harmonic field again, CLAVICLE).
Her clothes and stains take the shares of the skin nearest them (transfer); her hair, eyes and mouth stay her head's.

apply(rig, meshes) runs on the master (tarven_bridge/shoulder_rig.py, merge_build).
"""
import json
import math

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

SIDES = (("R", 1), ("L", -1))
JOINTS_PROP = "tarven_shoulder_joints"
RESHARED_PROP = "tarven_arms_reshared"
BONE_LENGTH = 0.04
MOST_BONES = 4
LEAST = 0.004
# Not her skin's surface (overlays and inner parts) when measuring her neck.
NOT_SURFACE = {"T_areola", "T_lingerie", "T_pubic", "T_hair_f", "T_mouth", "T_teeth", "T_teeth_low", "T_tongue",
               "T_canal", "T_anus", "T_hole"}
# The patches the game draws on her skin, which bend with the skin under them.
OVERLAYS = ("T_lingerie", "T_pubic", "T_areola")
# Her neck: Head is all of a point from TOP up; the neck's base is where her outline flares out past the neck's own
# radius (measured at NECK_AT) by FLARE, seen from her neck's middle each way round.
NECK = {"top": 1.476, "at": 1.452, "flare": 0.012, "low": 1.355, "reach": 0.13, "ways": 48, "iterations": 2500}
# The bust's soft bones fade out towards her shoulder joint: none of it within the first distance, all of it by the
# second (m).
BUST_FADE = (0.075, 0.12)
# The arm's share of UpperArm + Torso round her shoulder and armpit, for points within `reach` of the shoulder joint.
# It was first eased smooth (900 passes of each point halfway to its neighbours' mean, ~4 mm edges: tried 180, 450 and
# 900 on her arm out, up, forwards and holding her phone up; 900 left the softest crease behind her armpit). That
# blend spread the arm's share some 8 cm over the top of her shoulder too, so with her arm out to the side the top of
# her shoulder bent halfway and her deltoid caved in, a dent where arm met shoulder.
# Now (arm_share) over the outside of her shoulder the share is a short blend along her arm (`top`: middle and width,
# m from the joint, down the arm at rest), so her deltoid goes with her arm; towards her armpit and the side of her
# chest it keeps the long one; `outside` eases between (how far round towards the outside, -1 to 1); then a few
# passes smooth it.
ARM_BLEND = {"reach": 0.19, "top": (-0.01, 0.08), "outside": (-0.2, 0.5), "passes": 30}
# The clavicle's share of the torso's weight: all of it within `top` of the top of her shoulder, none beyond `reach` of
# the shoulder joint, below `low`, or within `mid` of her middle line; a harmonic field between.
CLAVICLE = {"top": 0.045, "reach": 0.2, "low": 1.24, "mid": 0.035, "iterations": 2500}


def _ss(a, b, x):
    t = np.clip((np.asarray(x, dtype=float) - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def bone_names(name):
    return [f"{name}_Clavicle_{side}" for side, _ in SIDES]


# ---- reading the mesh ------------------------------------------------------------------------------------------------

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
    """Dense (n, groups) weights and the group names."""
    names = [g.name for g in obj.vertex_groups]
    W = np.zeros((len(obj.data.vertices), len(names)))
    for v in obj.data.vertices:
        for g in v.groups:
            if g.weight > 0:
                W[v.index, g.group] += g.weight
    return W, names


def _column(W, names, name):
    return W[:, names.index(name)] if name in names else np.zeros(len(W))


def _skin_tree(body):
    me = body.data
    mats = [m.name if m else "" for m in me.materials]
    co = _coords(body)
    polys = [p.vertices[:] for p in me.polygons if mats[p.material_index] not in NOT_SURFACE]
    return BVHTree.FromPolygons([Vector(c) for c in co], polys)


def _skin_mask(body):
    """Points of her skin proper (not the overlays drawn on it or what's inside her)."""
    me = body.data
    mats = [m.name if m else "" for m in me.materials]
    mask = np.zeros(len(me.vertices), bool)
    for p in me.polygons:
        if mats[p.material_index] not in NOT_SURFACE:
            mask[list(p.vertices)] = True
    return mask


def harmonic(edges, values, free, iterations):
    """Each free point the mean of its neighbours (Jacobi passes), the rest held: a smooth field with no hills or holes
    between what's held."""
    x = values.astype(float).copy()
    a, b = edges[:, 0], edges[:, 1]
    use = free[a] | free[b]
    a, b = a[use], b[use]
    n = len(x)
    deg = np.bincount(a, minlength=n) + np.bincount(b, minlength=n)
    has = free & (deg > 0)
    for _ in range(iterations):
        s = np.bincount(a, weights=x[b], minlength=n) + np.bincount(b, weights=x[a], minlength=n)
        x[has] = s[has] / deg[has]
    return x


def smooth(edges, values, free, passes):
    """A few passes of each free point halfway to its neighbours' mean (keeps the field's shape, softens its edges)."""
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


# ---- where the joints are ---------------------------------------------------------------------------------------------

def neck_profile(body, tree=None):
    """Her neck by height: its middle (x, y) and its outline each way round (NECK['ways'] directions, radius from the
    middle), from NECK['low'] up to the top, every 2.5 mm."""
    tree = tree or _skin_tree(body)
    zs = np.arange(NECK["low"], NECK["top"] + 0.03, 0.0025)
    ways = NECK["ways"]
    angles = np.arange(ways) * 2 * math.pi / ways  # 0 is her front (+y), pi/2 her right (+x)
    centres, radii = [], []
    for z in zs:
        # The middle: halfway between her front and back, and her sides, found from a first guess at y = 0.
        c = Vector((0.0, 0.0, z))
        for _ in range(2):
            hits = {}
            for name, d in (("f", Vector((0, 1, 0))), ("b", Vector((0, -1, 0))), ("r", Vector((1, 0, 0))), ("l", Vector((-1, 0, 0)))):
                hit = tree.ray_cast(c + d * 0.25, -d, 0.25)[0]
                hits[name] = hit if hit is not None else c + d * 0.06
            c = Vector(((hits["r"].x + hits["l"].x) / 2, (hits["f"].y + hits["b"].y) / 2, z))
        row = []
        for a in angles:
            d = Vector((math.sin(a), math.cos(a), 0))
            hit = tree.ray_cast(c + d * 0.3, -d, 0.3)[0]
            row.append((hit - c).length if hit is not None else np.nan)
        centres.append((c.x, c.y))
        radii.append(row)
    return zs, angles, np.array(centres), np.array(radii)


def neck_base(zs, radii):
    """The height of her neck's base each way round: going down from NECK['at'], the first height where the outline has
    flared out past the neck's radius there by NECK['flare'], eased round."""
    at = int(np.argmin(np.abs(zs - NECK["at"])))
    ways = radii.shape[1]
    base = np.full(ways, zs[0])
    for k in range(ways):
        r0 = radii[at, k]
        for i in range(at, -1, -1):
            if np.isfinite(radii[i, k]) and radii[i, k] > r0 + NECK["flare"]:
                base[k] = zs[i]
                break
    for _ in range(4):
        base = (np.roll(base, 1) + 2 * base + np.roll(base, -1)) / 4
    return base


def landmarks(rig, body, name="Female"):
    """Her right side's joints: the clavicle's at the top of her breastbone, beside and a little under the front of her
    neck's base, a third of the way in from the skin there to the middle of her neck; and the top of her shoulder (the
    acromion), on her skin straight above the shoulder joint, less a little."""
    tree = _skin_tree(body)
    zs, angles, centres, radii = neck_profile(body, tree)
    base = neck_base(zs, radii)
    notch_z = float(base[0])
    i = int(np.argmin(np.abs(zs - notch_z)))
    cx, cy = centres[i]
    front = cy + radii[i, 0]
    sc = Vector((0.018, cy + (front - cy) * 0.65, notch_z - 0.015))
    arm = rig.data.bones[f"{name}_UpperArm_R"]
    shoulder = rig.matrix_world @ arm.head_local
    top = tree.ray_cast(Vector((shoulder.x, shoulder.y, shoulder.z + 0.3)), Vector((0, 0, -1)), 0.4)[0]
    acromion = Vector((shoulder.x * 0.96, shoulder.y, (top.z if top is not None else shoulder.z + 0.05) - 0.012))
    return {"Clavicle": [round(c, 5) for c in sc], "Acromion": [round(c, 5) for c in acromion],
            "Shoulder": [round(c, 5) for c in shoulder]}


def mirrored(joints, sx):
    return {k: Vector((v[0] * sx, v[1], v[2])) for k, v in joints.items()}


def stored_joints(body):
    raw = body.get(JOINTS_PROP)
    return json.loads(raw) if raw else None


# ---- the bones --------------------------------------------------------------------------------------------------------

def make_bones(rig, name, joints):
    """A clavicle each side (made again if there), pointing up with no roll; each UpperArm its child."""
    view = bpy.context.view_layer
    for obj in view.objects:
        obj.select_set(False)
    view.objects.active = rig
    rig.hide_set(False)
    rig.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bones = rig.data.edit_bones
    to_rig = rig.matrix_world.inverted()
    for side, sx in SIDES:
        j = mirrored(joints, sx)
        cname = f"{name}_Clavicle_{side}"
        upper = bones[f"{name}_UpperArm_{side}"]
        if cname in bones:
            upper.parent = bones[cname].parent
            bones.remove(bones[cname])
        bone = bones.new(cname)
        bone.head = to_rig @ j["Clavicle"]
        bone.tail = bone.head + Vector((0, 0, BONE_LENGTH))
        bone.roll = 0.0
        bone.use_deform = True
        bone.use_connect = False
        bone.parent = bones[f"{name}_Torso"]
        upper.use_connect = False
        upper.parent = bone
    bpy.ops.object.mode_set(mode="OBJECT")


# ---- the weights ------------------------------------------------------------------------------------------------------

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


def arm_axis(co, S, share):
    """Her upper arm's line at rest from the shoulder joint: towards the middle of the points wholly the arm's 10-25 cm
    from the joint."""
    d = np.linalg.norm(co - S, axis=1)
    sel = (share > 0.99) & (d > 0.10) & (d < 0.25)
    a = co[sel].mean(0) - S
    return a / np.linalg.norm(a)


def arm_share(co, S, axis, outward, current):
    """The arm's share of UpperArm + Torso round her shoulder (ARM_BLEND): over the outside of her shoulder (her deltoid,
    which a raised arm squeezes) a short blend along her arm from just above the joint; towards her armpit and the side
    of her chest (the inside of the arm, which a raised arm stretches) the share she had, eased between."""
    d = co - S
    t = d @ axis
    rad = d - np.outer(t, axis)
    rad /= np.maximum(np.linalg.norm(rad, axis=1, keepdims=True), 1e-9)
    out = outward - (outward @ axis) * axis
    out /= np.linalg.norm(out)
    side = _ss(ARM_BLEND["outside"][0], ARM_BLEND["outside"][1], rad @ out)
    mid, width = ARM_BLEND["top"]
    tight = _ss(mid - width / 2, mid + width / 2, t)
    return current + (tight - current) * side


def reshare_arms(body, name, joints):
    """Lays the arm's share of UpperArm + Torso out again round each shoulder (arm_share, then ARM_BLEND["passes"] of
    smoothing), leaving everything else (the clavicle's and bust's weights, her neck) as it is. It starts from the
    share she has, so it's run once (2026-12-05): her body's RESHARED_PROP says it's done. Returns counts."""
    me = body.data
    co = _coords(body)
    edges = _edges(me)
    W, names = _weights(body)
    col = {n: i for i, n in enumerate(names)}
    skin = _skin_mask(body)
    torso = col[f"{name}_Torso"]
    before = W.copy()
    counts = {}
    for side, sx in SIDES:
        j = mirrored(joints, sx)
        S = np.array(j["Shoulder"])
        ua = col[f"{name}_UpperArm_{side}"]
        cl = col[f"{name}_Clavicle_{side}"]
        mine = (co[:, 0] * sx) > 0.0
        pair = W[:, ua] + W[:, torso]
        only = pair > 0.999 * W.sum(1) - W[:, cl]
        free = mine & skin & (np.linalg.norm(co - S, axis=1) < ARM_BLEND["reach"]) & (pair > 0.05) & only
        current = np.where(pair > 0, W[:, ua] / np.maximum(pair, 1e-9), 0.0)
        share = np.where(free, arm_share(co, S, arm_axis(co, S, current), np.array([sx, 0.0, 0.0]), current), current)
        share = smooth(edges, share, free, ARM_BLEND["passes"])
        W[free, ua] = share[free] * pair[free]
        W[free, torso] = (1 - share[free]) * pair[free]
        counts[f"arm_{side}"] = int(free.sum())
    touched = np.abs(W - before).max(1) > 1e-7
    _write(body, W, names, touched)
    body[RESHARED_PROP] = 1
    counts["points_changed"] = int(touched.sum())
    return counts


def weight_body(body, name, joints):
    """Her skin's neck, shoulder, armpit and collarbone weights (see the module's notes). Returns counts."""
    me = body.data
    co = _coords(body)
    edges = _edges(me)
    W, names = _weights(body)
    for b in bone_names(name):
        if b not in names:
            names.append(b)
            W = np.hstack([W, np.zeros((len(W), 1))])
            body.vertex_groups.new(name=b)
    col = {n: i for i, n in enumerate(names)}
    skin = _skin_mask(body)
    before = W.copy()
    head, torso = col[f"{name}_Head"], col[f"{name}_Torso"]
    counts = {}

    # Her neck: Head harmonic between her jaw and the base of her neck.
    tree = _skin_tree(body)
    zs, angles, centres, radii = neck_profile(body, tree)
    base = neck_base(zs, radii)
    zi = np.clip(np.searchsorted(zs, co[:, 2]), 0, len(zs) - 1)
    cx, cy = centres[zi, 0], centres[zi, 1]
    ang = np.arctan2(co[:, 0] - cx, co[:, 1] - cy) % (2 * math.pi)
    ways = len(angles)
    f = ang / (2 * math.pi) * ways
    k0 = np.floor(f).astype(int) % ways
    t = f - np.floor(f)
    base_here = base[k0] * (1 - t) + base[(k0 + 1) % ways] * t
    rad = np.hypot(co[:, 0] - cx, co[:, 1] - cy)
    # Only the Head + Torso pair is shared out again; whatever else holds a point (a little of the arm, the clavicle)
    # stays as it is.
    ht = W[:, head] + W[:, torso]
    neck = skin & (co[:, 2] > base_here) & (co[:, 2] < NECK["top"]) & (rad < NECK["reach"]) & (ht > 0)
    held = np.where(co[:, 2] >= NECK["top"], 1.0, 0.0)
    held[~skin] = W[~skin, head] / np.maximum(ht[~skin], 1e-9)
    h = harmonic(edges, held, neck, NECK["iterations"])
    # Below the base, outside it, or anywhere off the neck and under the jaw: no Head (the islands and streaks go).
    lowish = skin & ~neck & (co[:, 2] < NECK["top"]) & (ht > 0)
    newh = np.where(neck, h, 0.0)
    sel = neck | lowish
    W[sel, head] = newh[sel] * ht[sel]
    W[sel, torso] = (1 - newh[sel]) * ht[sel]
    counts["neck"] = int(neck.sum())
    counts["head_removed_below"] = int((lowish & (before[:, head] > 0)).sum())

    for side, sx in SIDES:
        j = mirrored(joints, sx)
        S = np.array(j["Shoulder"])
        A = np.array(j["Acromion"])
        ua = col[f"{name}_UpperArm_{side}"]
        cl = col[f"{name}_Clavicle_{side}"]
        mine = (co[:, 0] * sx) > 0.0
        dS = np.linalg.norm(co - S, axis=1)
        # The bust's soft bones out of her armpit.
        bust = [col[n] for n in names if n.startswith(f"{name}_Bust") and (n.endswith(f"_{side}") or n == f"{name}_Bust")]
        fade = _ss(BUST_FADE[0], BUST_FADE[1], dS)
        near = mine & skin & (dS < BUST_FADE[1])
        for b in bust:
            gone = W[near, b] * (1 - fade[near])
            W[near, b] -= gone
            W[near, torso] += gone
        counts[f"bust_faded_{side}"] = int((near & (before[:, bust].sum(1) > 0)).sum()) if bust else 0
        # The arm's share of UpperArm + Torso, laid out round her shoulder and armpit (arm_share).
        pair = W[:, ua] + W[:, torso]
        only = pair > 0.999 * W.sum(1) - W[:, cl]
        free = mine & skin & (dS < ARM_BLEND["reach"]) & (pair > 0.05) & only
        share = np.where(pair > 0, W[:, ua] / np.maximum(pair, 1e-9), 0.0)
        share = np.where(free, arm_share(co, S, arm_axis(co, S, share), np.array([sx, 0.0, 0.0]), share), share)
        share = smooth(edges, share, free, ARM_BLEND["passes"])
        W[free, ua] = share[free] * pair[free]
        W[free, torso] = (1 - share[free]) * pair[free]
        counts[f"arm_smoothed_{side}"] = int(free.sum())
        # The clavicle's share of what the torso holds there.
        dA = np.linalg.norm(co - A, axis=1)
        zone = mine & skin & (dS < CLAVICLE["reach"]) & (co[:, 2] > CLAVICLE["low"]) & (np.abs(co[:, 0]) > CLAVICLE["mid"])
        held = np.zeros(len(co))
        held[dA < CLAVICLE["top"]] = 1.0
        free = zone & (dA >= CLAVICLE["top"])
        k = harmonic(edges, held, free, CLAVICLE["iterations"])
        k[~zone & ~(dA < CLAVICLE["top"])] = 0.0
        k = np.clip(k, 0.0, 1.0)
        # Not her head's: none of the neck's Head share moves with the collarbone.
        give = W[:, torso] * k * (mine & skin)
        W[:, cl] += give
        W[:, torso] -= give
        counts[f"clavicle_{side}"] = int((give > LEAST).sum())
    # The patches drawn on her skin (her underwear's, her pubic hair's, her areolae's) bend with the skin under them:
    # their Head / Torso / arm / clavicle shares are its, from her nearest skin points. Her bra's straps had Head on
    # them down her back and stood up off it in spikes as she bowed her head.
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
    counts["overlay_points"] = moved
    touched = np.abs(W - before).max(1) > 1e-7
    _write(body, W, names, touched)
    counts["points_changed"] = int(touched.sum())
    return counts


# ---- her clothes and stains -------------------------------------------------------------------------------------------

SHARED = ("Head", "Torso", "UpperArm_L", "UpperArm_R", "Clavicle_L", "Clavicle_R")


def _keeps_own(obj, name):
    """Her hair, eyes, brows, lashes and mouth stay her head's; her piercings ride what they're through."""
    rest = obj.name[len(name) + 1:]
    return rest.startswith(("Hair", "BodyEye", "BodyBrows", "BodyLash", "BodyMouth", "Shoes")) or rest in (
        "JewelNipples", "JewelNavel", "JewelHood")


def transfer(obj, body, name, tree=None, reach=0.04):
    """A worn mesh's Head/Torso/UpperArm/Clavicle weight shared out as on the skin nearest each point (within `reach`).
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
        found = kd.find_n(Vector(co[i]), 3)
        found = [f for f in found if f[2] <= reach]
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


def body_share_tree(body, name):
    """Her skin's points in a KD tree with each one's share among SHARED."""
    groups = [f"{name}_{g}" for g in SHARED]
    W, names = _weights(body)
    cols = [names.index(g) if g in names else None for g in groups]
    skin = _skin_mask(body)
    co = _coords(body)
    share = np.stack([W[:, c] if c is not None else np.zeros(len(W)) for c in cols], axis=1)
    keep = np.nonzero(skin & (share.sum(1) > 0))[0]
    kd = KDTree(len(keep))
    for k, i in enumerate(keep):
        kd.insert(co[i], k)
    kd.balance()
    s = share[keep]
    return kd, s / np.maximum(s.sum(1, keepdims=True), 1e-9)


def apply(rig, meshes, name="Female", reweight_body=False):
    """Gives her the clavicle bones (from the joints kept on her body) and the smooth neck and shoulder weights, and
    shares them out to everything she wears. Her body's own weights are kept if it has them already (a merge) unless
    reweight_body."""
    meshes = [o for o in meshes if o.type == "MESH"]
    body = next(o for o in meshes if o.name == f"{name}_Body")
    joints = stored_joints(body)
    if joints is None:
        raise RuntimeError(f"{body.name} has no {JOINTS_PROP}: run tarven_bridge/shoulder_rig.py --find first")
    summary = {}
    if reweight_body or body.vertex_groups.get(f"{name}_Clavicle_R") is None:
        summary["body"] = weight_body(body, name, joints)
    make_bones(rig, name, joints)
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



# ---- her deltoids (2026-12-05) ----------------------------------------------------------------------------------------
# Raised out to the side, the skin over her shoulder was shared between Clavicle and UpperArm only, and drawn in across
# the chord between them: at 90 degrees the top and back of her shoulder came in by 28%, at 150 by 70% (a notch where
# her arm met her trapezius). A bend chain like her knees' and elbows' (joint_bones.py): DeltoidHi, Deltoid, DeltoidLo,
# children of Clavicle at the shoulder joint, turned by 1/4, 1/2 and 3/4 of the upper arm's turn from the clavicle
# (shoulder.ts, after the clavicle's own rise), so the deltoid turns round the joint in quarter steps and stays round.
# The arm's share of each point is the one laid out above (reshare_arms), only spread over the chain: 18% at 90 and
# 48% at 150 remain, from her torso's own share over the top of her shoulder (it doesn't turn at all).

DELTOID_CHAIN = (("DeltoidHi", 0.25), ("Deltoid", 0.5), ("DeltoidLo", 0.75))
DELTOID_PROP = "tarven_deltoid"


def deltoid_names(name):
    return [f"{name}_{b}_{s}" for s, _ in SIDES for b, _sh in DELTOID_CHAIN]


def deltoid_apply(rig, meshes, name="Female", reweight_body=False, drivers=True):
    """Gives her the deltoid chain and her skin's weights over it, and shares them out to what she wears."""
    import joint_bones as jb
    import joint_math as jm
    meshes = [o for o in meshes if o.type == "MESH"]
    body = next(o for o in meshes if o.name == f"{name}_Body")
    done = jb.edit(rig)
    bones = rig.data.edit_bones
    for side, _ in SIDES:
        S = bones[f"{name}_UpperArm_{side}"].head.copy()
        for b, _sh in DELTOID_CHAIN:
            jb.make_bone(bones, f"{name}_{b}_{side}", f"{name}_Clavicle_{side}", S)
    done()
    summary = {}
    if reweight_body or body.vertex_groups.get(f"{name}_Deltoid_R") is None or not body.get(DELTOID_PROP):
        co, edges, W, names, skin = jb.body_data(body)
        n0 = len(names)
        for g in deltoid_names(name):
            W, _ = jb.ensure(W, names, g)
        for g in names[n0:]:
            body.vertex_groups.new(name=g)
        col = {n: i for i, n in enumerate(names)}
        before = W.copy()
        mw = rig.matrix_world
        for side, sx in SIDES:
            S = np.array(mw @ rig.data.bones[f"{name}_UpperArm_{side}"].head_local)
            E = np.array(mw @ rig.data.bones[f"{name}_ForeArm_{side}"].head_local)
            axis = (E - S) / np.linalg.norm(E - S)
            cols = {"A": [col[f"{name}_Clavicle_{side}"]], "C": [col[f"{name}_UpperArm_{side}"]],
                    "chain": [col[f"{name}_{b}_{side}"] for b, _sh in DELTOID_CHAIN]}
            region = skin & ((co[:, 0] * sx) > 0.06)
            jb.layout_hinge(co, edges, W, cols, S, axis, np.array([0, 1.0, 0]), sx, None, (-0.08, 0.12), 0.12, 10,
                            region)
        W = jm.limit(W)
        summary["body"] = jb.write(body, W, names, before)
        jb.mark(body, DELTOID_PROP, {"steps": list(jm.STEPS)})
    if drivers:
        for side, _ in SIDES:
            for b, share in DELTOID_CHAIN:
                jb.share_driver(rig, f"{name}_{b}_{side}", f"{name}_UpperArm_{side}", share)
    counts = {}
    for side, _ in SIDES:
        gs = [f"{name}_{b}_{side}" for b in ("Clavicle",) + tuple(d for d, _ in DELTOID_CHAIN) + ("UpperArm",)]
        tree = jb.share_tree(body, gs)
        for obj in meshes:
            if obj is not body:
                n = jb.transfer(obj, name, gs, tree)
                if n:
                    counts[obj.name] = counts.get(obj.name, 0) + n
    summary["meshes"] = counts
    return summary

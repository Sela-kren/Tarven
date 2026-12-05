"""
Her hands' and forearms' bones (2026-12-05): a wrist, three joints in every finger and the thumb, and two forearm twist
bones, so her hand can bend at the wrist and really close round something (her phone first). Before this the whole
forearm and hand were one bone (ForeArm), the four fingers bent together on two (HandFingers at the knuckles,
HandTips at the middle joints) and the thumb on one (HandThumb).

Per side (<name> is "Female"; every bone points up with no roll, as all of hers do, so the game's rest is the identity):

  <name>_ForeArm_<side>        as before: the elbow joint. Holds the forearm by the wrist, and everything below it
                               still follows it (the game's poses that turn the forearm move the hand with it).
  <name>_ForeTwist_<side>      a child of ForeArm, its joint at the elbow too: the forearm by the elbow. The game turns
                               it back by the whole of ForeArm's turn about the forearm's length (hand.ts), so the
                               skin by the elbow doesn't wring when she turns her hand over.
  <name>_ForeTwistMid_<side>   likewise, turned back by half of it: the middle of the forearm.
  <name>_Hand_<side>           a child of ForeArm, its joint in her wrist: the palm and the back of the hand.
  <name>_Thumb1..3_<side>      the thumb from its root by the wrist (1, the metacarpal), its knuckle (2) and its last joint (3).
  <name>_Index1..3_<side>, Middle, Ring, Pinky: each finger's knuckle (1), middle joint (2) and last joint (3).

The joints were placed on her own hand (landmarks(), 2026-12-05) and are kept on her body as the custom property
"tarven_hand_joints" (her right hand, in metres; the left is its mirror), so a merge (merge_build) makes the same bones
again: her body is hers (tarven_keep), so its weights are kept, and only the build's armature and clothes need them.

Every point keeps exactly the weight the old forearm and hand bones had on it, shared out among the new ones by where
it lies (shares()), so her elbow and shoulder bend as before. Her clothes, shoes and stains take their shares from the
skin under them (transfer()).

apply(rig, meshes) runs on the master (tarven_bridge/hand_rig.py, merge_build): it folds every hand bone's weight back
onto the forearm on everything but her body first, so it can run again.
"""
import json
import math

import bpy
import numpy as np
from mathutils import Vector
from mathutils.kdtree import KDTree

SIDES = (("R", 1), ("L", -1))
FINGERS = ("Index", "Middle", "Ring", "Pinky")
DIGITS = ("Thumb",) + FINGERS
OLD = ("HandFingers", "HandTips", "HandThumb")
JOINTS_PROP = "tarven_hand_joints"
BONE_LENGTH = 0.025
# Women's phalanges, average lengths in mm (proximal, middle, distal; the thumb: metacarpal, proximal, distal), and the
# pad past the end of the bone, for placing the joints along each finger as a share of its length.
PHALANGES = {
    "Index": (39.8, 22.4, 15.8), "Middle": (44.6, 26.3, 17.4), "Ring": (41.4, 25.7, 17.3), "Pinky": (32.7, 18.1, 15.6),
    "Thumb": (44.0, 31.0, 22.0),
}
TIP_PAD = 3.5
# A knuckle joint's depth through her hand, from the palm (0) to the back (1), and how much nearer her wrist the little
# finger's is than the ring finger's (m).
MCP_DEPTH = 0.55
PINKY_BACK = 0.006
# The last joint sits this far behind where the nail starts.
NAIL_TO_JOINT = 0.005
# Where along the forearm (elbow 0, wrist 1) each of ForeTwist, ForeTwistMid and ForeArm takes all of the forearm.
TWIST_AT = (0.16, 0.47, 0.8)
# The skin shades from the forearm to the hand from this far before the wrist joint to this far past it (m).
WRIST_BLEND = (-0.018, 0.012)
# A finger's skin shades from the hand to its first bone across its knuckle, and from bone to bone across a joint.
KNUCKLE_BLEND = 0.011
JOINT_BLEND = 0.0045
THUMB_ROOT_BLEND = (-0.012, 0.014)
THUMB_KNUCKLE_BLEND = 0.008
# How near a point must be to a finger's middle line to go with it (all of it within the first, none past the second),
# and how sharply a point between two fingers is shared (m).
NEAR_FINGER = (0.0135, 0.022)
NEAR_THUMB = (0.017, 0.03)
SPREAD = 0.007
LEAST = 0.004
MOST_BONES = 4


def _ss(a, b, x):
    t = np.clip((np.asarray(x, dtype=float) - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def digit_bones(name, side, digit):
    return [f"{name}_{digit}{i}_{side}" for i in (1, 2, 3)]


def side_bones(name, side):
    """The bones this adds on one side, parents first."""
    out = [f"{name}_ForeTwist_{side}", f"{name}_ForeTwistMid_{side}", f"{name}_Hand_{side}"]
    for digit in DIGITS:
        out += digit_bones(name, side, digit)
    return out


def bone_names(name):
    return [b for side, _ in SIDES for b in side_bones(name, side)]


def lower_arm(name, side):
    """Every group that holds her forearm and hand on one side, the old ones included (folded together on a rerun)."""
    return [f"{name}_ForeArm_{side}"] + side_bones(name, side) + [f"{name}_{o}_{side}" for o in OLD]


# ---- reading the mesh ------------------------------------------------------------------------------------------------

def _coords(obj):
    n = len(obj.data.vertices)
    co = np.zeros(n * 3)
    obj.data.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    mw = np.array(obj.matrix_world)
    return co @ mw[:3, :3].T + mw[:3, 3]


def _group_weights(obj, names):
    """{name: weights (n,)} for the groups of obj named (zeros where it has none)."""
    n = len(obj.data.vertices)
    out = {g: np.zeros(n) for g in names}
    idx = {}
    for g in names:
        vg = obj.vertex_groups.get(g)
        if vg is not None:
            idx[vg.index] = g
    if not idx:
        return out
    for v in obj.data.vertices:
        for g in v.groups:
            k = idx.get(g.group)
            if k is not None:
                out[k][v.index] = g.weight
    return out


def _adjacency(me):
    n = len(me.vertices)
    ev = np.zeros(len(me.edges) * 2, dtype=np.int64)
    me.edges.foreach_get("vertices", ev)
    ev = ev.reshape(-1, 2)
    adj = [[] for _ in range(n)]
    for a, b in ev:
        adj[a].append(b)
        adj[b].append(a)
    return adj


def _components(mask, adj):
    seen = np.zeros(len(mask), bool)
    comps = []
    for s in np.nonzero(mask)[0]:
        if seen[s]:
            continue
        stack, comp = [s], []
        seen[s] = True
        while stack:
            u = stack.pop()
            comp.append(u)
            for w in adj[u]:
                if mask[w] and not seen[w]:
                    seen[w] = True
                    stack.append(w)
        comps.append(np.array(comp))
    return comps


def _nail_mask(body):
    me = body.data
    mats = [i for i, m in enumerate(me.materials) if m and m.name == "T_nail"]
    mask = np.zeros(len(me.vertices), bool)
    if not mats:
        return mask
    mi = np.zeros(len(me.polygons), dtype=np.int64)
    me.polygons.foreach_get("material_index", mi)
    for p in me.polygons:
        if mi[p.index] in mats:
            mask[list(p.vertices)] = True
    return mask


# ---- finding her joints (once, on the old rig) -----------------------------------------------------------------------

def landmarks(rig, body, name="Female"):
    """Her right hand's joints read off her skin and the old rig's weights (world positions, metres). Needs the old
    HandFingers/HandTips/HandThumb weights: run it once, before the old bones go (the result is kept on her body)."""
    side = "R"
    co = _coords(body)
    me = body.data
    W = _group_weights(body, [f"{name}_ForeArm_{side}"] + [f"{name}_{o}_{side}" for o in OLD])
    fore = W[f"{name}_ForeArm_{side}"]
    fingers_w = W[f"{name}_HandFingers_{side}"]
    tips_w = W[f"{name}_HandTips_{side}"]
    thumb_w = W[f"{name}_HandThumb_{side}"]
    hand_w = fingers_w + tips_w + thumb_w
    arm = ((fore + hand_w) > 0) & (co[:, 0] > 0)
    nail = _nail_mask(body) & (co[:, 0] > 0)
    adj = _adjacency(me)
    elbow = np.array(rig.matrix_world @ rig.data.bones[f"{name}_ForeArm_{side}"].head_local)
    ids = np.nonzero(arm)[0]
    low = co[ids[np.argmin(co[ids, 2])]]
    ax = (low - elbow) / np.linalg.norm(low - elbow)
    t = (co - elbow) @ ax

    # The four fingers: the pieces of her skin past the webs between them (the nails are pieces of their own).
    comps = None
    for th in np.arange(0.30, 0.42, 0.005):
        found = [c for c in _components(arm & ~nail & (t > th), adj) if len(c) >= 60]
        if len(found) == 4:
            comps = found
            break
    if comps is None:
        raise RuntimeError("couldn't find her four fingers")
    comps.sort(key=lambda c: -co[c].mean(0)[1])  # index (furthest forwards) first
    nails = _components(nail, adj)
    marks = {}
    # The back of her hand faces this way (the hand's thinnest direction, turned to point out of the back).
    H = co[hand_w > 0.5]
    hand_normal = np.linalg.svd(H - H.mean(0), full_matrices=False)[2][2]
    if hand_normal[0] < 0:
        hand_normal = -hand_normal

    for digit, comp in zip(FINGERS, comps):
        P = co[comp]
        m = P.mean(0)
        _u, _s, vt = np.linalg.svd(P - m, full_matrices=False)
        a = vt[0] if vt[0] @ ax > 0 else -vt[0]
        s = (co - m) @ a
        tip_s = s[comp].max()
        base_s = s[comp].min()
        # Its middle line: the middle of each 4 mm slice of the finger itself.
        pts = []
        for lo in np.arange(base_s, tip_s - 0.004, 0.004):
            sel = comp[(s[comp] >= lo) & (s[comp] < lo + 0.004)]
            if len(sel) >= 4:
                Q = co[sel]
                pts.append(((Q.max(0) + Q.min(0)) / 2, lo + 0.002))
        line = np.array([p for p, _ in pts])
        ss_ = np.array([q for _, q in pts])
        # Back along its first 2 cm into her palm, to its knuckle.
        near = ss_ < base_s + 0.02
        d0 = line[near].mean(0)
        dirp = line[near][-1] - line[near][0]
        dirp /= np.linalg.norm(dirp)
        # The old rig's knuckle: where the old weights pass from the forearm to the fingers along this line.
        probe_s = (co - d0) @ dirp
        probe_perp = np.linalg.norm((co - d0) - np.outer(probe_s, dirp), axis=1)
        knuckle = None
        for back in np.arange(0.0, 0.06, 0.002):
            sel = arm & ~nail & (probe_perp < 0.013) & (probe_s > -back - 0.004) & (probe_s <= -back)
            if sel.sum() >= 2:
                share = (fingers_w[sel] + tips_w[sel]).sum() / max(1e-9, (fingers_w[sel] + tips_w[sel] + fore[sel]).sum())
                if share < 0.5:
                    knuckle = -back
                    break
        if knuckle is None:
            knuckle = -0.03
        mcp = d0 + dirp * knuckle
        if digit == "Pinky":
            # The old weights on the little finger run into the ring finger's: its knuckle sits a little nearer the
            # wrist than the ring finger's, along her hand.
            ring = marks["Ring1"]
            knuckle = ((ring - d0) @ ax - PINKY_BACK) / (dirp @ ax)
            mcp = d0 + dirp * knuckle
        # The knuckle joint is inside her hand, a little nearer the back than the palm (the line out of the finger
        # runs along its back): put it there through the hand's thickness.
        across_hand = np.linalg.norm((co - mcp) - np.outer((co - mcp) @ hand_normal, hand_normal), axis=1)
        sel = arm & ~nail & (across_hand < 0.006)
        if sel.sum() >= 4:
            depth = (co[sel] - mcp) @ hand_normal
            mcp = mcp + hand_normal * (depth.min() + MCP_DEPTH * (depth.max() - depth.min()))
        tip = line[-1] + a * (tip_s - ss_[-1])

        def along(arc):
            """The point `arc` metres along the finger from its knuckle (straight to the first slice, then the line)."""
            chain = [mcp] + list(line) + [tip]
            left = arc
            for p, q in zip(chain[:-1], chain[1:]):
                seg = np.linalg.norm(q - p)
                if left <= seg:
                    return p + (q - p) * (left / max(seg, 1e-9))
                left -= seg
            return chain[-1]

        chain = [mcp] + list(line) + [tip]
        length = sum(np.linalg.norm(q - p) for p, q in zip(chain[:-1], chain[1:]))
        p1, p2, p3 = PHALANGES[digit]
        total = p1 + p2 + p3 + TIP_PAD
        pip_ratio = length * p1 / total
        dip_ratio = length * (p1 + p2) / total

        def arc_of(point):
            best, arc, acc = 1e9, 0.0, 0.0
            for p, q in zip(chain[:-1], chain[1:]):
                seg = np.linalg.norm(q - p)
                lam = np.clip((point - p) @ (q - p) / max(seg * seg, 1e-12), 0, 1)
                d = np.linalg.norm(p + (q - p) * lam - point)
                if d < best:
                    best, arc = d, acc + lam * seg
                acc += seg
            return arc

        # The old middle joint: where the old weights pass from HandFingers to HandTips.
        old_pip = None
        for lo in np.arange(base_s, tip_s, 0.002):
            sel = comp[(s[comp] >= lo) & (s[comp] < lo + 0.004)]
            if len(sel) and tips_w[sel].mean() > 0.5:
                old_pip = arc_of(co[sel].mean(0))
                break
        pip_arc = pip_ratio if old_pip is None else (pip_ratio + old_pip) / 2
        # The last joint, by the nail: the nail piece nearest this finger's tip.
        nail_c = min(nails, key=lambda c: np.linalg.norm(co[c].mean(0) - tip))
        nail_base = co[nail_c][np.argmin((co[nail_c] - tip) @ a)]
        dip_nail = arc_of(nail_base) - NAIL_TO_JOINT
        dip_arc = (dip_ratio + dip_nail) / 2
        marks[f"{digit}1"] = mcp
        marks[f"{digit}2"] = along(pip_arc)
        marks[f"{digit}3"] = along(dip_arc)
        marks[f"{digit}Tip"] = tip

    # The thumb: what the old thumb bone held.
    T = co[thumb_w > 0.5]
    m = T.mean(0)
    _u, _s, vt = np.linalg.svd(T - m, full_matrices=False)
    a = vt[0] if vt[0][2] < 0 else -vt[0]
    s = (co - m) @ a
    dist = np.linalg.norm((co - m) - np.outer(s, a), axis=1)
    thumbish = arm & ~nail & (dist < 0.016) & ((thumb_w + fore) > 0)
    tip_s = s[thumb_w > 0.5].max()

    def slice_mid(lo, hi):
        sel = thumbish & (s >= lo) & (s < hi)
        Q = co[sel]
        return (Q.max(0) + Q.min(0)) / 2

    tip = slice_mid(tip_s - 0.006, tip_s)
    tip = tip + a * (tip_s - (tip - m) @ a)
    nail_c = min(nails, key=lambda c: np.linalg.norm(co[c].mean(0) - tip))
    ip_nail = tip_s - ((co[nail_c] - m) @ a).min() + NAIL_TO_JOINT
    p1, p2, p3 = PHALANGES["Thumb"]
    scale = ip_nail / (p3 + TIP_PAD)
    ip_back = ip_nail
    mcp_back = ip_back + p2 * scale
    cmc_back = mcp_back + p1 * scale
    marks["ThumbTip"] = tip
    marks["Thumb3"] = slice_mid(tip_s - ip_back - 0.003, tip_s - ip_back + 0.003)
    marks["Thumb2"] = slice_mid(tip_s - mcp_back - 0.003, tip_s - mcp_back + 0.003)
    # Its root is deep in the ball of the thumb: the middle of the flesh round it there.
    root = m + a * (tip_s - cmc_back)
    sel = arm & ~nail & (np.linalg.norm(co - root, axis=1) < 0.014)
    marks["Thumb1"] = (co[sel].max(0) + co[sel].min(0)) / 2 if sel.sum() > 8 else root

    # The wrist: where the forearm is narrowest before her hand widens, and the joint a little past that crease.
    e1 = np.array([1.0, 0, 0]) - ax[0] * ax
    e1 /= np.linalg.norm(e1)
    e2 = np.cross(ax, e1)
    fore_only = arm & ~nail & (hand_w < 0.5)
    best, crease = 1e9, 0.22
    for lo in np.arange(0.17, 0.27, 0.005):
        sel = arm & ~nail & (t >= lo) & (t < lo + 0.01)
        if sel.sum() < 6:
            continue
        q = co[sel]
        area = np.ptp(q @ e1) * np.ptp(q @ e2)
        if area < best:
            best, crease = area, lo + 0.005
    joint_t = crease + 0.012
    sel = arm & ~nail & (t >= joint_t - 0.005) & (t < joint_t + 0.005)
    q = co[sel]
    centre = elbow + ax * joint_t
    off = q - centre
    centre = centre + e1 * ((off @ e1).max() + (off @ e1).min()) / 2 + e2 * ((off @ e2).max() + (off @ e2).min()) / 2
    marks["Hand"] = centre
    marks["_elbow"] = elbow
    marks["_crease"] = elbow + ax * crease
    return {k: [round(float(c), 5) for c in v] for k, v in marks.items()}


def mirrored(joints, sx):
    return {k: Vector((v[0] * sx, v[1], v[2])) for k, v in joints.items()}


def stored_joints(body):
    raw = body.get(JOINTS_PROP)
    return json.loads(raw) if raw else None


# ---- the bones --------------------------------------------------------------------------------------------------------

def make_bones(rig, name, joints):
    """The new bones on both sides (old hand bones removed), every one pointing up with no roll."""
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
        for b in side_bones(name, side) + [f"{name}_{o}_{side}" for o in OLD]:
            if b in bones:
                bones.remove(bones[b])
        j = mirrored(joints, sx)
        fore = bones[f"{name}_ForeArm_{side}"]
        place = [
            (f"{name}_ForeTwist_{side}", fore.head.copy(), fore),
            (f"{name}_ForeTwistMid_{side}", fore.head.copy(), fore),
            (f"{name}_Hand_{side}", to_rig @ j["Hand"], fore),
        ]
        for digit in DIGITS:
            parent = f"{name}_Hand_{side}"
            for i in (1, 2, 3):
                place.append((f"{name}_{digit}{i}_{side}", to_rig @ j[f"{digit}{i}"], parent))
                parent = f"{name}_{digit}{i}_{side}"
        for bname, head, parent in place:
            bone = bones.new(bname)
            bone.head = head
            bone.tail = head + Vector((0, 0, BONE_LENGTH))
            bone.roll = 0.0
            bone.use_deform = True
            bone.use_connect = False
            bone.parent = parent if not isinstance(parent, str) else bones[parent]
    bpy.ops.object.mode_set(mode="OBJECT")


# ---- the shares -------------------------------------------------------------------------------------------------------

def _chain(j, digit):
    return [np.array(j[f"{digit}1"]), np.array(j[f"{digit}2"]), np.array(j[f"{digit}3"]), np.array(j[f"{digit}Tip"])]


def _to_chain(X, chain):
    """Each point's distance to a chain of segments, and the segment it's nearest."""
    best = np.full(len(X), 1e9)
    seg = np.zeros(len(X), dtype=np.int64)
    for k, (p, q) in enumerate(zip(chain[:-1], chain[1:])):
        d = q - p
        lam = np.clip((X - p) @ d / (d @ d), 0, 1)
        dist = np.linalg.norm(X - (p + np.outer(lam, d)), axis=1)
        closer = dist < best
        best[closer] = dist[closer]
        seg[closer] = k
    return best, seg


def _unit(v):
    return v / np.linalg.norm(v)


def shares(X, joints, name, side):
    """The share of her forearm-and-hand weight each new bone takes at the points X (world, this side's own
    coordinates mirrored to the right hand's): {bone: shares (n,)}."""
    j = {k: np.array(v) for k, v in joints.items()}
    elbow, wrist = j["_elbow"], j["Hand"]
    ax = _unit(wrist - elbow)
    length = np.linalg.norm(wrist - elbow)
    f = (X - elbow) @ ax / length
    hand = _ss(WRIST_BLEND[0], WRIST_BLEND[1], (X - wrist) @ ax)
    out = {}
    arm = 1 - hand
    t1 = 1 - _ss(TWIST_AT[0], TWIST_AT[1], f)
    t3 = _ss(TWIST_AT[1], TWIST_AT[2], f)
    out[f"{name}_ForeTwist_{side}"] = arm * t1
    out[f"{name}_ForeTwistMid_{side}"] = arm * (1 - t1 - t3)
    out[f"{name}_ForeArm_{side}"] = arm * t3
    # Which digit each point goes with, and how far.
    reach, member = {}, {}
    for digit in DIGITS:
        chain = _chain(j, digit)
        dist, _seg = _to_chain(X, chain)
        near = NEAR_THUMB if digit == "Thumb" else NEAR_FINGER
        member[digit] = np.exp(-(dist / SPREAD) ** 2) + 1e-30
        d1 = _unit(chain[1] - chain[0])
        if digit == "Thumb":
            past = _ss(THUMB_ROOT_BLEND[0], THUMB_ROOT_BLEND[1], (X - chain[0]) @ d1)
        else:
            past = _ss(-KNUCKLE_BLEND, KNUCKLE_BLEND, (X - chain[0]) @ d1)
        reach[digit] = _ss(near[1], near[0], dist) * past
    total = sum(member.values())
    digits_total = np.zeros(len(X))
    for digit in DIGITS:
        chain = _chain(j, digit)
        w = member[digit] / total * reach[digit]
        digits_total += w
        bones = digit_bones(name, side, digit)
        cut = []
        for k in (1, 2):
            bis = _unit(_unit(chain[k] - chain[k - 1]) + _unit(chain[k + 1] - chain[k]))
            blend = THUMB_KNUCKLE_BLEND if (digit == "Thumb" and k == 1) else JOINT_BLEND
            cut.append(_ss(-blend, blend, (X - chain[k]) @ bis))
        out[bones[0]] = hand * w * (1 - cut[0])
        out[bones[1]] = hand * w * cut[0] * (1 - cut[1])
        out[bones[2]] = hand * w * cut[0] * cut[1]
    out[f"{name}_Hand_{side}"] = hand * (1 - digits_total)
    return out


def _right(X, sx):
    Y = X.copy()
    Y[:, 0] *= sx
    return Y


def weight_body(body, name, joints):
    """Shares her old forearm-and-hand weight out among the new bones on her skin. Returns points changed per side."""
    me = body.data
    co = _coords(body)
    nail = _nail_mask(body)
    counts = {}
    for side, sx in SIDES:
        groups = lower_arm(name, side)
        W = _group_weights(body, groups)
        total = sum(W.values())
        idx = np.nonzero(total > 0)[0]
        X = _right(co[idx], sx)
        S = shares(X, joints, name, side)
        # Nails: the shares of the skin under them.
        skin = [k for k, i in enumerate(idx) if not nail[i]]
        tree = KDTree(len(skin))
        for k in skin:
            tree.insert(X[k], k)
        tree.balance()
        for k, i in enumerate(idx):
            if nail[i]:
                found = tree.find_n(X[k], 3)
                ks = [f[1] for f in found]
                for b in S:
                    S[b][k] = np.mean([S[b][q] for q in ks])
        _write(body, idx, total[idx], S, groups)
        counts[side] = len(idx)
    return counts


def _write(obj, idx, total, S, groups):
    """Writes the shares of `total` onto obj's points idx: at most MOST_BONES bones a point (counting its others),
    tiny shares dropped, each point's sum kept."""
    names = list(S)
    M = np.stack([S[b] for b in names], axis=1)
    M = np.where(M < LEAST, 0.0, M)
    lower = set(groups)
    others = np.zeros(len(idx), dtype=np.int64)
    gname = {g.index: g.name for g in obj.vertex_groups}
    for k, i in enumerate(idx):
        others[k] = sum(1 for g in obj.data.vertices[i].groups if g.weight > 0 and gname.get(g.group) not in lower)
    for k in range(len(idx)):
        room = max(1, MOST_BONES - others[k])
        row = M[k]
        if (row > 0).sum() > room:
            keep = np.argsort(row)[-room:]
            mask = np.zeros_like(row, bool)
            mask[keep] = True
            row[~mask] = 0
        s = row.sum()
        M[k] = row / s if s > 0 else row
    for g in groups:
        vg = obj.vertex_groups.get(g)
        if vg is not None:
            vg.remove([int(i) for i in idx])
    for c, b in enumerate(names):
        vals = M[:, c] * total
        if not (vals > 0).any():
            continue
        vg = obj.vertex_groups.get(b) or obj.vertex_groups.new(name=b)
        for k in np.nonzero(vals > 0)[0]:
            vg.add([int(idx[k])], float(vals[k]), "REPLACE")
    for g in groups:
        vg = obj.vertex_groups.get(g)
        if vg is not None and g not in names:
            obj.vertex_groups.remove(vg)


def transfer(obj, body, name, joints, body_tree=None):
    """Her clothes and stains: each point's forearm-and-hand weight shared out as on the skin nearest it (within 3 cm),
    else by where it lies along her arm. Returns points changed."""
    co = _coords(obj)
    moved = 0
    bco = _coords(body)
    for side, sx in SIDES:
        groups = lower_arm(name, side)
        W = _group_weights(obj, groups)
        total = sum(W.values())
        idx = np.nonzero(total > 0)[0]
        if not len(idx):
            continue
        X = _right(co[idx], sx)
        S = shares(X, joints, name, side)
        BW = _group_weights(body, groups)
        btotal = sum(BW.values())
        bidx = np.nonzero(btotal > 0)[0]
        tree = KDTree(len(bidx))
        for k, i in enumerate(bidx):
            tree.insert(bco[i], k)
        tree.balance()
        names = list(S)
        for k, i in enumerate(idx):
            _p, q, d = tree.find(Vector(co[i]))
            if q is None or d > 0.03:
                continue
            bi = bidx[q]
            for b in names:
                S[b][k] = BW[b][bi] / btotal[bi] if b in BW else 0.0
        _write(obj, idx, total[idx], S, groups)
        moved += len(idx)
    return moved


# ---- reshaping her forearm and hand (once) ------------------------------------------------------------------------------

def reshape_offsets(body, joints, name="Female"):
    """How far each point of her right forearm and hand moves to give them a fuller, more natural shape (n,3), and the
    mask of points that move: the forearm tapering from the elbow to a defined wrist, a fuller palm, fingers a little
    thicker towards their roots with a touch of knuckle, and the thumb likewise. Nothing outside her forearm and hand
    moves, and the elbow is left as it was."""
    co = _coords(body)
    me = body.data
    W = _group_weights(body, lower_arm(name, "R"))
    total = sum(W.values())
    nail = _nail_mask(body)
    region = (total > 0) & (co[:, 0] > 0)
    region |= nail & (co[:, 0] > 0)
    idx = np.nonzero(region)[0]
    X = co[idx]
    j = {k: np.array(v) for k, v in joints.items()}
    elbow, wrist = j["_elbow"], j["Hand"]
    ax = _unit(wrist - elbow)
    tw = (wrist - elbow) @ ax
    t = (X - elbow) @ ax
    e1 = _unit(np.array([1.0, 0, 0]) - ax[0] * ax)  # through her forearm, back of the hand to palm (out to in)
    e2 = np.cross(ax, e1)  # across it, thumb side to little finger side
    # The forearm's middle line, slice by slice (the middle of each slice's extent), smoothed.
    knots = np.arange(0.03, tw + 0.05, 0.01)
    mids = []
    handish = np.zeros(len(X), bool)
    for d in DIGITS:
        dist, _ = _to_chain(X, _chain(j, d))
        handish |= dist < 0.025
    for k in knots:
        sel = (t >= k - 0.006) & (t < k + 0.006) & ~handish & ~nail[idx]
        if sel.sum() < 6 or k > tw:
            mids.append(mids[-1] if mids else np.zeros(2))
            continue
        q = X[sel] - elbow
        mids.append(np.array([((q @ e1).max() + (q @ e1).min()) / 2, ((q @ e2).max() + (q @ e2).min()) / 2]))
    mids = np.array(mids)
    for _ in range(2):
        mids[1:-1] = (mids[:-2] + mids[1:-1] * 2 + mids[2:]) / 4
    m1 = np.interp(t, knots, mids[:, 0])
    m2 = np.interp(t, knots, mids[:, 1])
    o1 = (X - elbow) @ e1 - m1
    o2 = (X - elbow) @ e2 - m2
    # Fuller round the upper forearm, a firmer taper, and a wrist that's slim but not a stick; back to as it was
    # across the base of her palm.
    tk = np.array([0.05, 0.09, 0.13, 0.17, tw - 0.03, tw - 0.012, tw + 0.004, tw + 0.02, tw + 0.04])
    sX = np.array([1.0, 1.03, 1.035, 1.05, 1.09, 1.075, 1.045, 1.015, 1.0])
    sY = np.array([1.0, 1.02, 1.04, 1.08, 1.14, 1.12, 1.07, 1.02, 1.0])
    k1 = np.interp(t, tk, sX)
    k2 = np.interp(t, tk, sY)
    D = np.outer(o1 * (k1 - 1), e1) + np.outer(o2 * (k2 - 1), e2)

    # The digits: thicker about their own middle lines.
    member, reach = {}, {}
    for d in DIGITS:
        chain = _chain(j, d)
        dist, _ = _to_chain(X, chain)
        near = NEAR_THUMB if d == "Thumb" else NEAR_FINGER
        member[d] = np.exp(-(dist / SPREAD) ** 2) + 1e-30
        start = chain[1] if d == "Thumb" else chain[0]
        dirn = _unit(chain[2] - chain[1]) if d == "Thumb" else _unit(chain[1] - chain[0])
        reach[d] = _ss(near[1], near[0], dist) * _ss(-0.004, 0.012, (X - start) @ dirn)
    mtotal = sum(member.values())
    digit_w = {d: member[d] / mtotal * reach[d] for d in DIGITS}
    taken = np.clip(sum(digit_w.values()), 0, 1)
    even = np.zeros(len(X))
    # The back of her hand faces this way (the palm the other): across her knuckles from her little finger to her
    # index, crossed with down her hand.
    across = _unit(j["Index1"] - j["Pinky1"])
    down = _unit(j["Middle1"] - wrist)
    back = _unit(np.cross(across, down))
    if back[0] < 0:
        back = -back
    for d in DIGITS:
        chain = _chain(j, d)
        segs = list(zip(chain[:-1], chain[1:]))
        if d == "Thumb":
            segs = segs[1:]
            chain = chain[1:]
        lens = [np.linalg.norm(q - p) for p, q in segs]
        L = sum(lens)
        best = np.full(len(X), 1e9)
        C = np.zeros_like(X)
        U = np.zeros(len(X))
        acc = 0.0
        for (p, q), ln in zip(segs, lens):
            dd = q - p
            lam = np.clip((X - p) @ dd / (dd @ dd), 0, 1)
            P = p + np.outer(lam, dd)
            dist = np.linalg.norm(X - P, axis=1)
            closer = dist < best
            best[closer] = dist[closer]
            C[closer] = P[closer]
            U[closer] = acc + lam[closer] * ln
            acc += ln
        u = U / L
        if d == "Thumb":
            k = np.interp(u, [0.0, 0.2, 0.55, 0.8, 0.95, 1.0], [1.06, 1.1, 1.08, 1.06, 1.03, 1.0])
            joints_u = [lens[0] / L]
        else:
            k = np.interp(u, [0.0, 0.2, 0.45, 0.7, 0.85, 0.95, 1.0], [1.08, 1.14, 1.11, 1.08, 1.06, 1.03, 1.0])
            joints_u = [lens[0] / L, (lens[0] + lens[1]) / L]
        off = X - C
        dirs = off / np.maximum(np.linalg.norm(off, axis=1), 1e-9)[:, None]
        dorsal = np.clip(dirs @ back, 0, 1) ** 1.5
        bump = np.zeros(len(X))
        for n_, ju in enumerate(joints_u):
            bump += (0.05 if n_ == 0 else 0.035) * np.exp(-(((u - ju) * L) / 0.0045) ** 2)
        k = k + bump * dorsal
        Dd = off * (k - 1)[:, None]
        w = digit_w[d][:, None]
        D = D * (1 - w) + Dd * w
        # Along the finger (not its root in the palm, nor its tip), the old ridges are evened out (reshape()).
        even += digit_w[d] * _ss(0.1, 0.22, u) * (1 - _ss(0.88, 0.97, u))

    # The palm: fuller, mostly on the palm's side (the pads), a little on the back, and a hint of the knuckles' heads.
    hand_part = _ss(0.0, 0.03, (X - wrist) @ ax)
    kn = np.array([j[f"{d}1"] for d in FINGERS])
    palm_pts = (hand_part > 0.5) & (taken < 0.2)
    P = X[palm_pts]
    # Her palm's middle surface: a plane through the knuckles and the wrist, moved to halfway through her hand.
    rel = P - wrist
    depth = rel @ back
    mid_off = (depth.max() + depth.min()) / 2
    dX = (X - wrist) @ back - mid_off
    # Its middle surface varies across the hand: fit depth middles in a 1 cm grid to a smooth quadric.
    a_ = (X - wrist) @ down
    b_ = (X - wrist) @ across
    pa, pb = a_[palm_pts], b_[palm_pts]
    cells = {}
    for va, vb, dz in zip(np.floor(pa / 0.012), np.floor(pb / 0.012), depth):
        cells.setdefault((va, vb), []).append(dz)
    rows, rhs = [], []
    for (va, vb), ds in cells.items():
        if len(ds) < 6:
            continue
        ca, cb = (va + 0.5) * 0.012, (vb + 0.5) * 0.012
        rows.append([1, ca, cb, ca * ca, cb * cb, ca * cb])
        rhs.append((max(ds) + min(ds)) / 2)
    coef = np.linalg.lstsq(np.array(rows), np.array(rhs), rcond=None)[0]
    mid = coef[0] + coef[1] * a_ + coef[2] * b_ + coef[3] * a_ ** 2 + coef[4] * b_ ** 2 + coef[5] * a_ * b_
    dX = (X - wrist) @ back - mid
    grow = np.where(dX < 0, 0.18, 0.05)  # palm side (dX < 0) and back
    # Fullest across the middle of the palm, easing off towards the wrist and the knuckles.
    span = np.linalg.norm(j["Middle1"] - wrist)
    along_palm = np.clip(a_ / span, 0, 1.2)
    shape = np.sin(np.clip(along_palm, 0, 1) * math.pi) ** 0.6
    Dp = np.outer(dX * grow * shape, back)
    for c in kn:
        near = np.exp(-(np.linalg.norm(X - c, axis=1) / 0.009) ** 2)
        Dp += np.outer(0.0012 * near * (dX > 0), back)
    pw = (hand_part * (1 - taken))[:, None]
    D = D + Dp * pw
    return idx, D, np.clip(even, 0, 1)


def taubin(body, idx, rounds=12, lam=0.5, mu=-0.53):
    """Her skin at idx smoothed without shrinking (Taubin's lambda/mu), the rest held still: (len(idx), 3) positions."""
    adj = _adjacency(body.data)
    co = _coords(body)
    P = co.copy()
    for r in range(rounds * 2):
        f = lam if r % 2 == 0 else mu
        nxt = P.copy()
        for i in idx:
            nb = adj[i]
            if nb:
                nxt[i] = P[i] + f * (P[nb].mean(0) - P[i])
        P = nxt
    return P[idx]


def smooth_offsets(body, idx, D, rounds=6):
    """Evens the moves out over her skin (each point towards the average of its neighbours), so no edge shows where
    one part's reshaping meets another's; points outside the region stay put."""
    adj = _adjacency(body.data)
    n = len(body.data.vertices)
    full = np.zeros((n, 3))
    full[idx] = D
    inside = np.zeros(n, bool)
    inside[idx] = True
    for _ in range(rounds):
        nxt = full.copy()
        for i in idx:
            nb = adj[i]
            if nb:
                nxt[i] = 0.5 * full[i] + 0.5 * full[nb].mean(0)
        full = nxt
        full[~inside] = 0
    return full[idx]


def _mirror_pairs(co, idx):
    """Each point of idx (her right side) and its mirror image on her left (her skin is mirrored to 0.0003 mm)."""
    tree = KDTree(len(co))
    for i, p in enumerate(co):
        tree.insert(p, i)
    tree.balance()
    pairs = []
    for i in idx:
        p = co[i]
        _q, k, d = tree.find((-p[0], p[1], p[2]))
        if k is None or d > 1e-5:
            raise RuntimeError(f"point {i} has no mirror image ({d})")
        pairs.append(k)
    return np.array(pairs)


def reshape(body, meshes, joints, name="Female"):
    """Gives both her forearms and hands their new shape (reshape_offsets, mirrored), carrying her sleeves and the
    stains on her arms along with the skin under them. Only points her forearm or hand bones hold move. Returns the
    largest move and how many points moved on each mesh."""
    co = _coords(body)
    idx, D, even = reshape_offsets(body, joints, name)
    # The ridges round her fingers evened out (they read as a string of sausages), before the knuckles go on.
    fing = idx[even > 0]
    D[even > 0] += (taubin(body, fing) - co[fing]) * even[even > 0][:, None]
    D = smooth_offsets(body, idx, D)
    nail = _nail_mask(body)[idx]
    skin = np.nonzero(~nail)[0]
    tree = KDTree(len(skin))
    for k in skin:
        tree.insert(co[idx[k]], int(k))
    tree.balance()
    for k in np.nonzero(nail)[0]:
        near = [f[1] for f in tree.find_n(co[idx[k]], 3)]
        D[k] = D[near].mean(0)
    left = _mirror_pairs(co, idx)
    moves = np.zeros_like(co)
    moves[idx] = D
    moves[left] = D * np.array([-1.0, 1.0, 1.0])
    moved_ids = np.nonzero(np.abs(moves).sum(1) > 0)[0]
    me = body.data
    old_normals = np.array([n.vector[:] for n in me.corner_normals]) if me.has_custom_normals else None
    inv = np.array(body.matrix_world.inverted())[:3, :3]
    local = np.zeros(len(co) * 3)
    me.vertices.foreach_get("co", local)
    local = local.reshape(-1, 3) + moves @ inv.T
    me.vertices.foreach_set("co", local.ravel())
    me.update()
    if old_normals is not None:
        lv = np.zeros(len(me.loops), dtype=np.int64)
        me.loops.foreach_get("vertex_index", lv)
        moved = np.zeros(len(co), bool)
        moved[moved_ids] = True
        vn = np.array([v.normal[:] for v in me.vertices])
        normals = np.where(moved[lv][:, None], vn[lv], old_normals)
        me.normals_split_custom_set([tuple(n) for n in normals])
    # Sleeves, cuffs and stains: moved as the skin nearest them, within 2.5 cm, where the forearm or hand holds them.
    region = KDTree(len(moved_ids))
    for k, i in enumerate(moved_ids):
        region.insert(co[i], k)
    region.balance()
    out = {body.name: len(moved_ids)}
    for obj in meshes:
        if obj.type != "MESH" or obj == body:
            continue
        groups = [g for side, _ in SIDES for g in lower_arm(name, side)]
        Wo = _group_weights(obj, groups)
        total = sum(Wo.values())
        ids = np.nonzero(total > 0)[0]
        if not len(ids):
            continue
        oco = _coords(obj)
        om = np.zeros_like(oco)
        for i in ids:
            _p, k, d = region.find(Vector(oco[i]))
            if k is not None and d < 0.025:
                om[i] = moves[moved_ids[k]]
        if not np.abs(om).any():
            continue
        oinv = np.array(obj.matrix_world.inverted())[:3, :3]
        ol = np.zeros(len(oco) * 3)
        obj.data.vertices.foreach_get("co", ol)
        obj.data.vertices.foreach_set("co", (ol.reshape(-1, 3) + om @ oinv.T).ravel())
        obj.data.update()
        out[obj.name] = int((np.abs(om).sum(1) > 0).sum())
    return {"largest_mm": round(float(np.linalg.norm(moves, axis=1).max()) * 1000, 2), "meshes": out}


def apply(rig, meshes, name="Female", reweight_body=False):
    """Gives her the hand bones (from the joints kept on her body) and shares the forearm-and-hand weight out to them on
    everything she has. Her body's own weights are kept if it has them already (a merge) unless reweight_body."""
    meshes = [o for o in meshes if o.type == "MESH"]
    body = next(o for o in meshes if o.name == f"{name}_Body")
    joints = stored_joints(body)
    if joints is None:
        raise RuntimeError(f"{body.name} has no {JOINTS_PROP}: run tarven_bridge/hand_rig.py --find first")
    has_new = body.vertex_groups.get(f"{name}_Hand_R") is not None
    old_left = any(body.vertex_groups.get(f"{name}_{o}_{s}") is not None for o in OLD for s, _ in SIDES)
    summary = {}
    if reweight_body or not has_new or old_left:
        summary["body"] = weight_body(body, name, joints)
    make_bones(rig, name, joints)
    counts = {}
    for obj in meshes:
        if obj is body:
            continue
        n = transfer(obj, body, name, joints)
        if n:
            counts[obj.name] = n
    summary["meshes"] = counts
    return summary

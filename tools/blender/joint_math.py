"""
Her corrective joints' numbers and their weight layout, without Blender (2026-12-05). joint_correctives.py uses it on the
master; the same drives are in the games' src/engine/knee.ts, wrist.ts, elbow.ts, hip.ts and shoulder.ts (Tarven
src/game/*), and every number here has its twin there.

The idea is the usual corrective-joint rig. Linear blend skinning puts a point that is part one bone's and part
another's on the straight line between where each bone would take it, so a joint's skin is drawn in towards the joint
as it bends (a hinge in a tube: at 150 degrees a 50/50 point comes in by 1 - cos 75 = 74%). Each joint gets:

  - a bend bone at the joint that turns by half the joint's bend (KneeBend, ElbowBend, HipBend, WristBend, Deltoid),
    so the skin across the joint is shared over three bones turned 0, 1/2 and all of the way: the worst chord is a
    quarter of the bend's (150 degrees: 1 - cos 37.5 = 21%);
  - push bones, children of the bend bone at the joint, that move (no turn of their own) by a smooth function of the
    bend: the kneecap and the point of the elbow pushed out, so they stay round and the last of the chord's loss is
    made up; the creases (behind the knee, inside the elbow, the front of the hip) drawn in, so the two sides fold
    against each other instead of through each other; her rear pushed back as she sits, so it stays round on the seat.

Every helper's rest is the identity (it points up with no roll, as all her bones do), so a push is just an offset added
to its place in its parent's frame: x her right, y up, z back (she faces -z), the same in Blender's bone space and the
game's. Bend angles are in radians.

All weights here keep each point's total; the helpers take a share of the weight the joint's bones had, and at rest a
helper is exactly where its parent is, so nothing moves until the joint bends.
"""
import numpy as np

# ---- how the helpers move (the games' knee.ts, elbow.ts, hip.ts, wrist.ts, shoulder.ts) --------------------------------

# Each bend bone turns by this share of its joint's bend (HipBend, ElbowBend: hip.ts HIP_BEND_SHARE, elbow.ts).
BEND_SHARE = 0.5

# A push grows as k(bend) = 1 - cos(bend / 2): nothing at first (no kink as the joint starts to move), 0.29 at 90 degrees,
# 0.5 at 120, 0.74 at 150; or, for the pushes that only matter once two sides of a joint meet, as a smoothstep over a
# ramp of the bend (degrees). Each push is (x, y, z) metres at full, in the frame of the bone it hangs from (x is her
# right on her right side and is mirrored on her left).
KNEE_CAP = (0.0, 0.0, 0.0)           # the kneecap: no push (2026-12-05, the user: pushed out 2.8 cm it made the knee read
                                     # as an extra segment; the bend chain alone keeps it round)
KNEE_BACK = (0.0, 0.0, -0.08)        # the back of her thigh above the knee, in towards the bone (by KNEE_DEEP)
KNEE_CALF = (0.0, 0.0, -0.08)        # her calf likewise, in towards her shin bone (by KNEE_DEEP)
KNEE_DEEP = (105.0, 150.0)           # the calf and thigh meet past about 105 degrees
ELBOW_POINT = (0.0, -0.004, 0.014)   # the point of the elbow (the olecranon) out behind (by k)
ELBOW_INNER = (0.0, 0.0, 0.03)       # inside the elbow, the biceps' end drawn back in towards the bone (by ELBOW_DEEP)
ELBOW_FORE = (0.0, 0.0, 0.03)        # and the forearm's flexors likewise (by ELBOW_DEEP)
ELBOW_DEEP = (80.0, 145.0)
HIP_FRONT = (0.0, 0.0, 0.0)          # the fold at the front of her hip: no push (drawn in, it cut her groin in deeper)
HIP_REAR = (0.0, 0.0, 0.0)           # her rear: no push (2026-12-05, the user: pushed back and down it drew her seat out
                                     # into a long sweep from her rear to her thigh)
HIP_INNER = (-0.025, 0.0, 0.0)       # the tops of her inner thighs drawn in towards her middle (her thigh's frame), so
                                     # sat with her knees together they close over her crotch
DELTOID = (0.004, 0.006, 0.0)        # the top of her shoulder, kept round as her arm goes past level

# The deltoid's push starts past this lift of her arm from hanging (radians) and is full by the second.
DELTOID_FROM = (np.pi * 0.45, np.pi * 0.85)


def k_of(bend):
    """How far a push has gone at a bend (radians): 1 - cos(bend / 2), none for a joint bent back."""
    return 1.0 - np.cos(np.maximum(bend, 0.0) / 2)


# ---- weight layout ---------------------------------------------------------------------------------------------------

def ss(a, b, x):
    t = np.clip((np.asarray(x, dtype=float) - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def smooth(edges, values, free, passes):
    """Passes of each free point halfway to its neighbours' mean."""
    x = np.asarray(values, dtype=float).copy()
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


def split(t):
    """The (parent, bend, child) shares of a point whose child share is t: parent 1-2t and bend 2t up to t = 1/2, then
    bend 2-2t and child 2t-1 (hip_bones.split)."""
    t = np.clip(t, 0.0, 1.0)
    a = np.clip(1 - 2 * t, 0.0, 1.0)
    c = np.clip(2 * t - 1, 0.0, 1.0)
    return a, 1 - a - c, c


# A joint's bend is laid over this many steps: the parent (none of it), quarter-, half- and three-quarter-bend helpers
# and the child (all of it). A point between two neighbours is on the chord of a quarter of the bend, so at 150
# degrees it comes in by 1 - cos(150/8) = 4.3% at most (one half bend alone: 1 - cos(150/4) = 21%).
STEPS = (0.0, 0.25, 0.5, 0.75, 1.0)


def chain(t, steps=STEPS):
    """The shares of a point whose child share is t over the chain of bones turned by `steps` of the bend: each point
    between its two nearest steps, by where t lies between them. Returns a list, one array per step."""
    t = np.clip(np.asarray(t, dtype=float), 0.0, 1.0)
    out = []
    for i, s in enumerate(steps):
        w = np.zeros_like(t)
        if i > 0:
            lo = steps[i - 1]
            w = np.where((t >= lo) & (t <= s), (t - lo) / (s - lo), w)
        if i < len(steps) - 1:
            hi = steps[i + 1]
            w = np.where((t >= s) & (t < hi), (hi - t) / (hi - s), w)
        out.append(w)
    return out


def around(co, J, axis, front, sx):
    """Where each point lies round a limb: its distance h along `axis` from the joint J, its distance r from the axis,
    and how much it faces the front, back, outside and inside (squared cosines, summing to 1). `front` is the limb's
    front (a unit vector square to the axis), sx +1 on her right, -1 on her left (her outside is +x on her right)."""
    d = co - J
    h = d @ axis
    rad = d - np.outer(h, axis)
    r = np.linalg.norm(rad, axis=1)
    side = np.cross(axis, front)
    side /= np.linalg.norm(side)
    # side as built points one way or the other: make it her outside.
    if side[0] * sx < 0:
        side = -side
    cf = (rad @ front) / np.maximum(r, 1e-9)
    cs = (rad @ side) / np.maximum(r, 1e-9)
    wts = {"front": np.maximum(cf, 0) ** 2, "back": np.maximum(-cf, 0) ** 2,
           "outside": np.maximum(cs, 0) ** 2, "inside": np.maximum(-cs, 0) ** 2}
    return h, r, wts, cf, cs


def child_share(h, wts, share):
    """The child bone's share t by h and where round the limb a point lies: share = {sector: (h at half, width)}."""
    mid = sum(wts[k] * share[k][0] for k in wts)
    width = sum(wts[k] * share[k][1] for k in wts)
    return ss(mid - width / 2, mid + width / 2, h)


def place(W, cols, part, todo, total, fresh):
    """Writes part * total over the columns cols for the points todo, each point's own mix among them kept (or `fresh`
    where it had none of them)."""
    old = W[np.ix_(todo, cols)]
    tot = old.sum(1, keepdims=True)
    mix = np.where(tot > 1e-6, old / np.maximum(tot, 1e-9), np.asarray(fresh, dtype=float)[None, :len(cols)])
    W[np.ix_(todo, cols)] = mix * (part[todo] * total[todo])[:, None]


def limit(W, most=4, least=0.004):
    """At most `most` bones a point (the heaviest), tiny weights dropped, each row's sum kept."""
    W = W.copy()
    s0 = W.sum(1)
    W[W < least] = 0.0
    if W.shape[1] > most:
        cut = -np.sort(-W, axis=1)[:, most - 1:most]
        W[W < cut] = 0.0
    s = W.sum(1)
    return W * np.where(s > 0, s0 / np.maximum(s, 1e-12), 0.0)[:, None]

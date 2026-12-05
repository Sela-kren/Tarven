"""Her mouth's and her eyes' shape keys (Mouth_<expression>, Eye_<expression>) in art/female_face_keys.blend, made
again by a small face rig of their own (2026-12-05; the user: "the mouth expression right now not very good at all",
"the laughing and more not very good at all, even smiling and stuff").

  D:/blender/blender.exe -b art/female_face_keys.blend --python tools/blender/tarven_bridge/face_mouth.py [-- out.blend]

It backs the keys file up to art/_backup first and saves over it (or writes `out.blend`); then send the keys as usual
(face_keys_out.py). Only the Mouth_ and Eye_ keys are made again: Basis, the Brow_ keys, Blink, Look_* and Pupil_* are
left as they are.

What was wrong with the first mouths (baked from the old face rig, facerig.ts): it moved her lips by where they were,
not by what they're fixed to. Her jaw slid straight down instead of turning, so an open mouth was a rectangle; the
inside of her mouth (its pocket, T_mouth) has its front wall in front of her teeth, and stayed there as her lips
parted, so every open mouth showed a dark red wall and no teeth; her lower teeth dropped further than her lip and
came out under it (panting, lost); her smile pulled only the very corners up, so they went to points and the lips
between were stretched into a V; nothing round the mouth followed it (cheeks, the folds by her nose), and her eye keys
were empty, so a smile never reached her eyes.

How it's done now, each key from a few numbers (MOUTH below):
- **Her jaw** turns about its hinge (JAW_PIVOT, just in front of her ears), taking her lower lip, chin, lower teeth,
  tongue and the floor of her mouth with it. Which skin goes with it is found on the mesh: how far (along the mesh) a
  point is from her upper lip's edge and from her lower lip's, so the split runs exactly along her lips and widens
  smoothly out past her corners into her cheeks.
- **Her lips**: corners pulled up and back (`smile`, `smirk` on her own left), down (`frown`), out and back (`wide`),
  in and forward (`pucker`); her upper lip raised off her teeth (`upper`, flat across so it doesn't dip to a point),
  her lower lip pulled down off hers (`lower`), pressed thin and rolled in (`press`), the lower lip pushed out full
  (`pout`), the upper lip raised by her canines (`sneer`), her tongue forward (`tongue`). Each moves the skin round it
  with a smooth falloff, and only the front of her face.
- **A smile reaches her cheeks**: they rise and push forward beside her nose, lateral of the line from her nostril to
  past her mouth's corner, so the fold there deepens; and her eye keys push her lower lids up (EYES).
- **The inside of her mouth** goes with her lips: the pocket's rim and the walls just behind it take her lip edges'
  moves, so as her upper lip lifts the wall goes up behind it and her teeth show; the rest goes with her jaw or stays.
  Her upper teeth stay with her skull.
- **Her eyes** (Eye_<expression>): her lids close over the eyeball by turning about its centre, as face_blink.py shuts
  them (`upper`, `lower`: the share of the way to where they meet; `wide` opens them), the lash lines riding with them.
  The shares are face.ts EYE_SHUT's (the old rig's lidUpper), so the game's heavy lids (face.ts shutAtLeast) add up.

Down the middle of the inside of her mouth, its upper and lower halves have points at one spot; the face keys file
(version 2, face_keys.py) records which is which, so each keeps its own move in the game.

After making them it checks what it can: her lips never cross (the upper edge stays above the lower), and her lips'
edges stay in front of her teeth.
"""
import heapq
import math
import os
import shutil
import sys
import time

import bmesh
import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))

#: Her jaw's hinge (metres, the keys file's space: she faces +Y, up is +Z): in the middle, just in front of her ears
#: (they're at y 0.017) and a little below them, so her chin swings down and a little back as it opens.
JAW_PIVOT = np.array([0.0, 0.03, 1.572])
#: Nothing higher than these (metres over her mouth's corners: all of it, none) goes with her jaw.
JAW_TOP = (0.004, 0.022)

#: Each expression's mouth, from these (all 0 if left out):
#:   jaw: her jaw opened, degrees (1 degree drops her lower lip about 1.7 mm).
#:   smile, smirk (her own left corner only), frown, wide, pucker: her corners' moves, 1 = all of MOVES' reach.
#:   cheek: her cheeks raised over what her smile raises them.
#:   upper, lower: her upper lip raised off her teeth and her lower lip pulled down off hers, millimetres.
#:   round: her lips kept together near her corners, so her mouth opens round.
#:   press: her lips pressed thin and rolled in, 0 to 1; pout: her lower lip pushed out full; sneer: her upper lip
#:   raised over her canines, millimetres; tongue: her tongue forward, 0 to 1.
MOUTH = {
    # Her bearing before the tavern's had its way with her: lips set, corners a touch down.
    "stern": dict(frown=0.3, press=0.35),
    # A knowing half smile, more on her own left.
    "confident": dict(smile=0.4, smirk=0.55, cheek=0.1, press=0.1),
    # Corners up and back, cheeks up, the lips just parting on her teeth.
    "smile": dict(smile=0.95, cheek=0.3, jaw=0.6, upper=0.6, lower=0.1),
    # A small nervous smile, lips together.
    "shy": dict(smile=0.4, press=0.35),
    # Lips just parted, the lower one full, a hint of a smirk.
    "sultry": dict(jaw=1.6, upper=0.7, lower=0.2, pout=0.9, smile=0.2, smirk=0.3),
    # Mouth tight, corners down and drawn back.
    "embarrassed": dict(frown=0.35, wide=0.3, press=0.4),
    # Worn down: corners drooping, lips a little open.
    "tired": dict(jaw=1.6, frown=0.3, lower=0.4, pout=0.2),
    # A loose, lopsided smile, lips apart.
    "drunk": dict(smile=0.5, smirk=0.45, jaw=2.0, upper=0.6, lower=0.3, cheek=0.1),
    # Squaring up: a snarl, her upper lip up off her canines, corners down.
    "angry": dict(frown=0.55, sneer=1.6, jaw=0.6, wide=0.15, press=0.15),
    # An "O": jaw open, the corners in and forward.
    "surprised": dict(jaw=6.5, pucker=0.8, round=0.9, upper=1.4, lower=0.6),
    # Too much at once: stretched wide on her teeth.
    "overwhelmed": dict(jaw=3.5, wide=0.8, frown=0.4, upper=1.6, lower=1.2),
    # Barely able to: lips pressed thin, a small smile.
    "bashful": dict(press=1.0, smile=0.45, cheek=0.1),
    # Worked up: lips parted, the lower one full.
    "aroused": dict(jaw=2.6, upper=0.9, lower=0.5, pout=0.5, smile=0.1, round=0.3),
    # Breathless: jaw open and relaxed, lips soft.
    "panting": dict(jaw=6.5, upper=1.1, lower=0.5, pucker=0.15, round=0.35),
    # Fighting it: teeth together, lips pulled back off both rows, corners down.
    "strained": dict(jaw=0.3, wide=1.0, frown=0.45, upper=2.3, lower=2.2),
    # Melting: a soft smile on parted lips.
    "blissful": dict(smile=0.7, cheek=0.25, jaw=2.6, upper=1.0, lower=0.3),
    # Loving it: an open smile on her upper teeth, cheeks high.
    "delighted": dict(smile=1.25, cheek=0.5, jaw=4.6, upper=1.4),
    # A moan: an open "O", her upper lip lifted.
    "pleasure": dict(jaw=5.0, pucker=0.45, round=0.7, upper=2.0, lower=0.5, smile=0.1),
    # On the edge: wider open, the upper lip up off her teeth.
    "edge": dict(jaw=7.5, pucker=0.4, round=0.55, upper=2.6, lower=0.9),
    # Past it: hanging open, her tongue forward over her lower lip.
    "lost": dict(jaw=9.0, upper=1.4, lower=0.8, tongue=0.55, smile=0.1, round=0.25),
    # Mouth turned down, the lower lip pushed up a little.
    "annoyed": dict(frown=0.8, press=0.3, pout=0.3),
    # Her mouth set (KP's mu).
    "set": dict(press=0.55, frown=0.2),
    # Teeth gritted, lips drawn back, corners down.
    "gritted": dict(wide=0.75, frown=0.5, upper=1.7, lower=1.5),
    # Slack: hanging a little open, corners down, the lower lip loose.
    "spent": dict(jaw=4.0, frown=0.2, upper=0.4, lower=0.7, pout=0.3, round=0.3),
}

#: Each expression's eyes: her upper and lower lids the share of the way to where they meet (face_blink.py MEET), as
#: the old rig's lidUpper and lidLower (face.ts EYE_SHUT is `upper`, and the game counts on them: a pleasure face whose
#: eye key was empty stared wide open, as its heavy lids weren't added either), and `wide` open (surprised). Her smiles'
#: lower lids come up with her cheeks, a little more than the old rig had them, and their upper lids drop less.
EYES = {
    "stern": dict(upper=0.1),
    "confident": dict(upper=0.2, lower=0.2),
    "smile": dict(upper=0.05, lower=0.45),
    "shy": dict(upper=0.15, lower=0.1),
    "sultry": dict(upper=0.5, lower=0.15),
    "embarrassed": dict(wide=0.2),
    "tired": dict(upper=0.55, lower=0.1),
    "drunk": dict(upper=0.5, lower=0.15),
    "angry": dict(upper=0.3, lower=0.3),
    "surprised": dict(wide=1.0),
    "overwhelmed": dict(upper=0.8, lower=0.5),
    "bashful": dict(upper=0.35, lower=0.2),
    "aroused": dict(upper=0.45, lower=0.15),
    "panting": dict(upper=0.6, lower=0.15),
    "strained": dict(upper=1.0, lower=0.6),
    "blissful": dict(upper=0.5, lower=0.35),
    "delighted": dict(upper=0.15, lower=0.85),
    "pleasure": dict(upper=0.85, lower=0.3),
    "edge": dict(upper=1.0, lower=0.45),
    "lost": dict(upper=0.3, lower=0.2),
    "annoyed": dict(upper=0.35, lower=0.2),
    "gritted": dict(upper=0.15, lower=0.15),
    "spent": dict(upper=0.7, lower=0.15),
}

#: How far each corner move goes at 1 (metres): out (to her side), back (into her face) and up. Out and back together
#: carry the corner round her teeth, as a real smile does.
MOVES = {
    "smile": (0.003, 0.003, 0.0052),
    "frown": (0.0006, 0.0, -0.0032),
    "wide": (0.0032, 0.0026, -0.0004),
    "pucker": (-0.0055, -0.003, 0.0),
}
#: How far round each corner its move reaches (metres): along her lips and out to her side, up and down, and in depth.
CORNER_REACH = (0.013, 0.011, 0.02)
#: Along her lips, a corner move fades to this share at the middle of her mouth (the rest of the lips curve between).
LIP_MIDDLE = {"smile": 0.1, "frown": 0.1, "wide": 0.3, "pucker": 0.25}
#: Rounded, her lips stay together from this share of the way out to her corners, all of it by this share.
ROUND = (0.35, 0.95)
#: ...over her lips only: out past her corners this far, and up and down off the mouth line about this far (metres).
ROUND_REACH = (0.008, 0.012)
#: Round her corners, the moves are eased towards each point's neighbours': how many times, how far round (metres),
#: and how much each time.
SETTLE = (8, 0.008, 0.5)
#: A smile thins her lower lip by this share at 1.
SMILE_THIN = 0.22
#: A smile's cheeks: where (out from the middle, above her mouth line), how wide, and how far up and forward at 1.
CHEEK = dict(out=0.034, up=0.016, reach=(0.016, 0.014, 0.03), lift=0.0028, forward=0.0022)
#: The fold beside her nose: from her nostril's wing (out, height above her mouth line) to past her corner.
FOLD = dict(wing=(0.0165, 0.0185), past=(0.006, -0.005), soft=(-0.002, 0.005), medial=0.3)
#: Her lips: how high her upper lip's red is over the mouth line, and how far up the skin over it still goes with a
#: raise (to her nose); the same below for her lower lip and chin. Her lips raise flat across out to `flat` of the way
#: to her corners, then less to `corner` at the corners. Nothing on the other side of the mouth line further than
#: `other` goes with a lip's own move (far from her lips, which lip a point is nearer is a toss-up).
LIP = dict(up=0.006, upFade=0.0175, down=0.007, downFade=0.017, flat=0.55, corner=0.25, other=0.004)
#: Her lips pressed: how much of the way to the mouth line their red closes (thinning), and how far they roll back in.
PRESS = dict(thin=0.45, back=0.0008, wider=0.0008)
#: Her lower lip pushed out full at `pout` 1: forward and a little down.
POUT = dict(forward=0.0013, down=0.0004)
#: A sneer raises her upper lip most this far out from the middle (over her canines), fading over `spread`.
SNEER = dict(at=0.0095, spread=0.0065)
#: Her tongue all the way forward: how far, lifted over her lower teeth.
TONGUE = dict(forward=0.011, up=0.0018)
#: Only the front of her face moves with her lips: points this far behind her mouth's corners fade out.
FRONT = (0.03, 0.012)
#: The inside of her mouth, while her lips are `apart` (metres, at most): what of it lies in front of her teeth goes
#: `behind` them, and `over` above her upper lip's edge (or below her lower lip's); the rest goes onto a backdrop
#: `backdrop` behind her teeth.
POCKET = dict(apart=0.0002, behind=0.0006, over=0.0003, backdrop=0.004)

#: face_blink.py's lid numbers (kept in step): where the lids meet, how far below the lower lid its skin still moves
#: (radians, seen from the eye's centre), how near the eyeball skin moves all the way, and the fade past the corners.
MEET = 0.25
LOWER_REACH = 0.4
SKIN_NEAR = 0.010
CORNER_FADE = 0.12
#: Held, not blinked, the skin over her upper lid goes with it only this far up (radians) and this far out from the
#: eyeball (face_blink.py's 0.75 and 0.024 for a blink slid the skin down over her brows, held at half).
HELD_UPPER_REACH = 0.22
HELD_SKIN_FAR = 0.014
#: Wide open: the lids drawn back this share of the way from the middle of the opening to their edges.
WIDE = 0.22

EXPRESSIONS = list(MOUTH)


def smooth(edge0, edge1, x):
    t = np.clip((np.asarray(x, dtype=np.float64) - edge0) / (edge1 - edge0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def points_of(obj):
    co = np.empty(len(obj.data.vertices) * 3, np.float64)
    obj.data.shape_keys.key_blocks[0].data.foreach_get("co", co) if obj.data.shape_keys else obj.data.vertices.foreach_get("co", co)
    return co.reshape(-1, 3)


def graph_of(obj, co):
    adj = [[] for _ in range(len(co))]
    for e in obj.data.edges:
        a, b = e.vertices
        d = float(np.linalg.norm(co[a] - co[b]))
        adj[a].append((b, d))
        adj[b].append((a, d))
    return adj


def dijkstra(adj, sources, limit=0.2):
    dist = np.full(len(adj), np.inf)
    heap = []
    for s in sources:
        dist[s] = 0.0
        heap.append((0.0, s))
    heapq.heapify(heap)
    while heap:
        d, v = heapq.heappop(heap)
        if d > dist[v] or d > limit:
            continue
        for w, l in adj[v]:
            nd = d + l
            if nd < dist[w]:
                dist[w] = nd
                heapq.heappush(heap, (nd, w))
    return dist


def material_points(obj):
    """Each point's material name (a point on several takes the first face's)."""
    names = [m.name if m else "" for m in obj.data.materials]
    out = [""] * len(obj.data.vertices)
    for p in obj.data.polygons:
        for v in p.vertices:
            if not out[v]:
                out[v] = names[p.material_index]
    return np.array(out)


def open_loop(obj):
    """The points on the mesh's open edges."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    out = sorted({v.index for e in bm.edges if e.is_boundary for v in e.verts})
    bm.free()
    return out


def split_loop(obj, co, loop):
    """A mouth's slit (or the rim of its inside) split into its upper and lower edges: the loop runs from corner to
    corner along one lip's edge and back along the other's (the two lie within a fraction of a millimetre of each
    other), so it's walked both ways round from its left end to its right, and the higher way is the upper lip's."""
    inside = set(loop)
    links = {i: [] for i in loop}
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for e in bm.edges:
        a, b = e.verts[0].index, e.verts[1].index
        if e.is_boundary and a in inside and b in inside:
            links[a].append(b)
            links[b].append(a)
    bm.free()
    xs = co[loop, 0]
    start, end = loop[int(np.argmin(xs))], loop[int(np.argmax(xs))]
    ways = []
    for first in links[start]:
        path, prev, at = [], start, first
        while at != end and len(path) < len(loop):
            path.append(at)
            nxt = [n for n in links[at] if n != prev]
            if not nxt:
                break
            prev, at = at, nxt[0]
        if at == end:
            ways.append(path)
    if len(ways) != 2:
        raise SystemExit(f"face_mouth: {obj.name}'s mouth opening isn't one loop ({len(ways)} ways round)")
    ways.sort(key=lambda w: -np.mean(co[w, 2]))
    return ways[0], ways[1]


class Mouth:
    """Her mouth as found on the meshes: its slit, corners and line, which side of it each point is on, her teeth."""

    def __init__(self, face, inner):
        self.face, self.inner = face, inner
        self.fco = points_of(face)
        self.ico = points_of(inner)
        slit = [i for i in open_loop(face) if abs(self.fco[i][0]) < 0.03 and abs(self.fco[i][2] - 1.5375) < 0.006
                and self.fco[i][1] > 0.09]
        sp = self.fco[slit]
        self.corners = [sp[np.argmin(sp[:, 0])], sp[np.argmax(sp[:, 0])]]
        self.cx = (abs(self.corners[0][0]) + abs(self.corners[1][0])) / 2
        self.cz = (self.corners[0][2] + self.corners[1][2]) / 2
        self.cy = (self.corners[0][1] + self.corners[1][1]) / 2
        upper, lower = split_loop(face, self.fco, slit)
        # Each lip's whole edge, corner to corner (both share the corners), for the inside of her mouth to follow.
        ends = [slit[int(np.argmin(sp[:, 0]))], slit[int(np.argmax(sp[:, 0]))]]
        self.upper_edge = [ends[0], *upper, ends[1]]
        self.lower_edge = [ends[0], *lower, ends[1]]
        keep = lambda w: [i for i in w if abs(self.fco[i][0]) <= self.cx - 0.0012]  # noqa: E731 - not the corners
        upper, lower = keep(upper), keep(lower)
        self.slit, self.upper_rim, self.lower_rim = slit, upper, lower
        # The mouth line: the slit's height across.
        xs = sp[:, 0]
        order = np.argsort(xs)
        bins = np.linspace(-self.cx, self.cx, 25)
        lx, lz = [], []
        for a, b in zip(bins[:-1], bins[1:]):
            m = (xs >= a) & (xs <= b)
            if m.any():
                lx.append((a + b) / 2)
                lz.append(sp[m, 2].mean())
        self.line_x = np.array([-self.cx, *lx, self.cx])
        self.line_z = np.array([self.corners[0][2], *lz, self.corners[1][2]])
        # How far each point is along the mesh from her upper lip's edge and from her lower lip's: 0 at the upper edge,
        # 1 at the lower, a half along a line out from her corners.
        adj = graph_of(face, self.fco)
        du = dijkstra(adj, upper)
        dl = dijkstra(adj, lower)
        du[~np.isfinite(du)] = 1.0
        dl[~np.isfinite(dl)] = 1.0
        self.adj = adj
        self.low = du / np.maximum(du + dl, 1e-9)
        self.near = np.minimum(du, dl)
        # The inside of her mouth, by material, and which side of its rim each of its points is.
        self.imat = material_points(inner)
        rim = [i for i in open_loop(inner) if self.imat[i] == "T_mouth"]
        iu, il = split_loop(inner, self.ico, rim)
        iadj = graph_of(inner, self.ico)
        idu = dijkstra(iadj, iu)
        idl = dijkstra(iadj, il)
        idu[~np.isfinite(idu)] = 1.0
        idl[~np.isfinite(idl)] = 1.0
        self.ilow = idu / np.maximum(idu + idl, 1e-9)
        self.irim = np.minimum(idu, idl)
        # The rim's two ends, at her corners, are on it too (split_loop leaves them out of both edges).
        self.irim[rim] = 0.0
        # Where the back of each row of her teeth is, across.
        self.teeth_back = {}
        for mat in ("T_teeth", "T_teeth_low"):
            t = self.ico[self.imat == mat]
            xs = np.linspace(t[:, 0].min(), t[:, 0].max(), 13)
            ys = [t[np.abs(t[:, 0] - x) <= (xs[1] - xs[0]), 1].min() for x in xs]
            self.teeth_back[mat] = (xs, np.array(ys))
        upper_teeth = self.ico[self.imat == "T_teeth"]
        lower_teeth = self.ico[self.imat == "T_teeth_low"]
        self.teeth_half = np.abs(upper_teeth[:, 0]).max()
        # The backdrop deep in her mouth: this far behind the back of her teeth at their furthest back.
        self.backdrop = min(upper_teeth[:, 1].min(), lower_teeth[:, 1].min()) - POCKET["backdrop"]
        self.teeth_top = upper_teeth[:, 2].max()
        self.teeth_bottom = lower_teeth[:, 2].min()

    def line(self, x):
        return np.interp(x, self.line_x, self.line_z)


def jaw_turn(points, degrees):
    """Each point turned about her jaw's hinge (her chin down and back), as moves."""
    a = -math.radians(degrees)
    c, s = math.cos(a), math.sin(a)
    rel = points - JAW_PIVOT
    out = rel.copy()
    out[:, 1] = rel[:, 1] * c - rel[:, 2] * s
    out[:, 2] = rel[:, 1] * s + rel[:, 2] * c
    return out - rel


def face_jaw_weight(m):
    """How much of her jaw's turn each point of her face takes."""
    p = m.fco
    # Sharp along her lips, widening out into her cheeks the further from them.
    half = np.clip(0.04 + 6.0 * m.near, 0.04, 0.42)
    w = smooth(0.5 - half, 0.5 + half, m.low)
    # Far from her lips the two distances come out alike: nothing well above her mouth goes with her jaw, nor her neck
    # below it, nor her head behind the hinge.
    w *= 1 - smooth(m.cz + JAW_TOP[0], m.cz + JAW_TOP[1], p[:, 2])
    w *= smooth(1.472, 1.495, p[:, 2])
    w *= smooth(0.0, 0.045, p[:, 1])
    # (Tiny shares left out: they'd only make the game's file bigger.)
    return np.where(w < 0.02, 0.0, w)


def corner_weights(m, kind):
    """For a corner move: each point's share of it from her own left corner and her right (each 0 to 1), and how much
    of its outward part (her lips' middle stays put across)."""
    p = m.fco
    ax = np.abs(p[:, 0])
    v = p[:, 2] - m.line(np.clip(p[:, 0], -m.cx, m.cx))
    rx, rz, ry = CORNER_REACH
    out = []
    for corner in m.corners:
        side = np.sign(corner[0])
        mine = np.sign(p[:, 0]) == side
        # Along her lips, the corner's share fading to the middle's inside it, and fading out past it; up and down,
        # off her lips into the skin round them (further out past the corner). One smooth field, so the skin round
        # her corners doesn't crease where the two would meet.
        t = np.clip(ax / m.cx, 0, 1)
        mid = LIP_MIDDLE[kind]
        along = np.where(ax <= m.cx, mid + (1 - mid) * t * t, np.exp(-((ax - m.cx) / rx) ** 2))
        wider = smooth(m.cx, m.cx + 0.01, ax)
        up = np.where(v >= 0, np.exp(-(np.maximum(v - LIP["up"] * 0.5, 0) / (0.007 + (rz - 0.007) * wider)) ** 2),
                      np.exp(-(np.maximum(-v - LIP["down"] * 0.5, 0) / (0.009 + (rz - 0.009) * wider)) ** 2))
        inside = along * up
        w = inside.copy()
        w *= smooth(corner[1] - FRONT[0], corner[1] - FRONT[1], p[:, 1])
        w = np.where(mine, w, 0.0)
        # The middle of her mouth: both corners' shares meet there, each half.
        w = np.where(ax < 1e-9, inside * 0.5, w)
        out.append(w)
    return out


def settle(m, move):
    """Each point's move eased towards its neighbours' (SETTLE times), round her corners only."""
    near = np.zeros(len(m.fco))
    for corner in m.corners:
        near = np.maximum(near, np.exp(-(np.linalg.norm(m.fco - corner, axis=1) / SETTLE[1]) ** 2))
    k = SETTLE[2] * near
    nbrs = [np.array([w for w, _ in a], dtype=np.int64) for a in m.adj]
    for _ in range(SETTLE[0]):
        mean = np.array([move[n].mean(axis=0) if len(n) else move[i] for i, n in enumerate(nbrs)])
        move = move + (mean - move) * k[:, None]
    return move


def lip_side(m):
    """Upper (1) or lower (0) lip side of her mouth for each point of her face, blended near the corners."""
    return 1 - smooth(0.42, 0.58, m.low)


def mouth_moves(m, r):
    """A mouth recipe's moves for her face's points and her mouth's inside."""
    p = m.fco
    n = len(p)
    move = np.zeros((n, 3))
    ax = np.abs(p[:, 0])
    sx = np.sign(p[:, 0])
    v = p[:, 2] - m.line(np.clip(p[:, 0], -m.cx, m.cx))
    upper_side = lip_side(m)
    front = smooth(m.cy - FRONT[0], m.cy - FRONT[1], p[:, 1])
    # Corner moves.
    side_amounts = {
        "smile": (r.get("smile", 0) + r.get("smirk", 0), r.get("smile", 0)),  # her own left (-x), her right (+x)
        "frown": (r.get("frown", 0), r.get("frown", 0)),
        "wide": (r.get("wide", 0), r.get("wide", 0)),
        "pucker": (r.get("pucker", 0), r.get("pucker", 0)),
    }
    for kind, (left, right) in side_amounts.items():
        if left == 0 and right == 0:
            continue
        o, b, u = MOVES[kind]
        wl, wr = corner_weights(m, kind)
        for w, amount, side in ((wl, left, -1), (wr, right, 1)):
            if amount == 0:
                continue
            # Inside her corners, the outward part fades to none at her mouth's middle.
            spread = np.where(ax <= m.cx, np.clip(ax / m.cx, 0, 1), 1.0)
            move[:, 0] += side * o * amount * w * spread
            move[:, 1] -= b * amount * w
            move[:, 2] += u * amount * w
    # A smile stretches her lower lip thinner across: its red comes up towards the mouth line.
    smile_amount = max(r.get("smile", 0), 0) + 0.5 * r.get("smirk", 0)
    if smile_amount:
        reach = np.minimum(np.maximum(-v, 0), LIP["down"])
        fade = 1 - smooth(LIP["down"], LIP["down"] + 0.006, -v)
        across = np.where(ax <= m.cx, 1.0, np.exp(-((ax - m.cx) / 0.006) ** 2))
        move[:, 2] += SMILE_THIN * smile_amount * reach * fade * across * (1 - lip_side(m)) * front
    # Her cheeks, with her smile and over it: up and forward, lateral of the fold by her nose.
    cheek = max(r.get("smile", 0), 0) + r.get("cheek", 0)
    if cheek or r.get("smirk", 0):
        for side, amount in ((-1, cheek + r.get("smirk", 0) * 0.6), (1, cheek)):
            if amount == 0:
                continue
            mine = sx == side
            rx, rz, ry = CHEEK["reach"]
            cz = m.cz + CHEEK["up"]
            d2 = ((ax - CHEEK["out"]) / rx) ** 2 + ((p[:, 2] - cz) / rz) ** 2 + ((p[:, 1] - (m.cy - 0.012)) / ry) ** 2
            g = np.exp(-d2)
            # Signed distance from the fold's line (in x, z): positive out on the cheek.
            wx, wz = FOLD["wing"]
            px_, pz_ = FOLD["past"]
            a = np.array([wx, m.cz + wz])
            b_ = np.array([m.cx + px_, m.cz + pz_])
            d = b_ - a
            nrm = np.array([d[1], -d[0]]) / np.linalg.norm(d)
            if nrm[0] < 0:
                nrm = -nrm
            sd = (ax - a[0]) * nrm[0] + (p[:, 2] - a[1]) * nrm[1]
            fold = FOLD["medial"] + (1 - FOLD["medial"]) * smooth(FOLD["soft"][0], FOLD["soft"][1], sd)
            w = g * fold * front * mine
            move[:, 2] += CHEEK["lift"] * amount * w
            move[:, 1] += CHEEK["forward"] * amount * w
    # Her lips raised and lowered off her teeth: flat across, less at her corners.
    flat = 1 - (1 - LIP["corner"]) * smooth(LIP["flat"] * m.cx, m.cx * 1.05, ax)
    flat = np.where(ax > m.cx * 1.05, LIP["corner"] * np.exp(-((ax - m.cx * 1.05) / 0.006) ** 2), flat)
    lip_front = smooth(m.cy - 0.012, m.cy - 0.004, p[:, 1])
    if r.get("upper", 0):
        rise = (1 - smooth(LIP["up"], LIP["upFade"], v)) * (1 - smooth(0, LIP["other"], -v))
        w = flat * rise * upper_side * lip_front
        move[:, 2] += r["upper"] * 0.001 * w
        move[:, 1] += r["upper"] * 0.001 * 0.25 * w * (1 - smooth(0, LIP["up"], v))
    if r.get("lower", 0):
        drop = (1 - smooth(LIP["down"], LIP["downFade"], -v)) * (1 - smooth(0, LIP["other"], v))
        w = flat * drop * (1 - upper_side) * lip_front
        move[:, 2] -= r["lower"] * 0.001 * w
        move[:, 1] += r["lower"] * 0.001 * 0.25 * w * (1 - smooth(0, LIP["down"], -v))
    if r.get("sneer", 0):
        across = np.exp(-((ax - SNEER["at"]) / SNEER["spread"]) ** 2)
        rise = (1 - smooth(LIP["up"], LIP["upFade"] + 0.004, v)) * (1 - smooth(0, LIP["other"], -v))
        w = across * rise * upper_side * lip_front
        move[:, 2] += r["sneer"] * 0.001 * w
        move[:, 1] += r["sneer"] * 0.001 * 0.2 * w
    if r.get("press", 0):
        # Each lip's red closes in on the mouth line and rolls back in; the slit itself stays.
        s = r["press"]
        reach_u = np.minimum(np.maximum(v, 0), LIP["up"])
        reach_l = np.minimum(np.maximum(-v, 0), LIP["down"])
        fade_u = 1 - smooth(LIP["up"], LIP["up"] + 0.006, v)
        fade_l = 1 - smooth(LIP["down"], LIP["down"] + 0.006, -v)
        across = np.where(ax <= m.cx, 1.0, np.exp(-((ax - m.cx) / 0.006) ** 2))
        wu = upper_side * fade_u * across * lip_front
        wl = (1 - upper_side) * fade_l * across * lip_front
        move[:, 2] += -PRESS["thin"] * s * reach_u * wu + PRESS["thin"] * s * reach_l * wl
        roll = (np.minimum(reach_u / LIP["up"], 1) * wu + np.minimum(reach_l / LIP["down"], 1) * wl)
        move[:, 1] -= PRESS["back"] * s * roll * (1 - (ax / m.cx).clip(0, 1) ** 2)
        move[:, 0] += sx * PRESS["wider"] * s * across * np.clip(ax / m.cx, 0, 1) * lip_front * (
            np.exp(-(v / 0.01) ** 2))
    if r.get("pout", 0):
        s = r["pout"]
        t = 1 - np.clip(ax / m.cx, 0, 1) ** 2
        drop = (1 - smooth(LIP["down"] * 0.6, LIP["downFade"], -v)) * (1 - smooth(0, LIP["other"], v))
        w = t * drop * (1 - upper_side) * lip_front
        move[:, 1] += POUT["forward"] * s * w
        move[:, 2] -= POUT["down"] * s * w
    # The skin round her corners, where every move meets, evened out over its neighbours so it never crumples.
    move = settle(m, move)
    # Her jaw. Rounded (`round`), her lips stay together further in from her corners, each taking half her jaw's
    # drop there, so her mouth opens round in the middle rather than to its corners.
    jaw = r.get("jaw", 0)
    wj = face_jaw_weight(m)
    if r.get("round", 0):
        # (Only on and round her lips: out past her corners and up and down off them, her jaw has its own way.)
        near_lips = np.exp(-(v / ROUND_REACH[1]) ** 2) * (1 - smooth(m.cx, m.cx + ROUND_REACH[0], ax))
        seal = r["round"] * smooth(ROUND[0] * m.cx, ROUND[1] * m.cx, ax) * smooth(m.cy - 0.015, m.cy - 0.006, p[:, 1]) * near_lips
        wj = wj + seal * (0.5 - wj)
    if jaw:
        move += jaw_turn(p, jaw) * wj[:, None]
    # The inside of her mouth.
    q = m.ico
    imove = np.zeros_like(q)
    jt = jaw_turn(q, jaw) if jaw else np.zeros_like(q)
    lower_teeth = m.imat == "T_teeth_low"
    tongue = m.imat == "T_tongue"
    pocket = m.imat == "T_mouth"
    imove[lower_teeth] = jt[lower_teeth]
    imove[tongue] = jt[tongue]
    if r.get("tongue", 0):
        tq = q[tongue]
        root, tip = tq[:, 1].min(), tq[:, 1].max()
        t = (tq[:, 1] - root) / max(tip - root, 1e-6)
        imove[np.nonzero(tongue)[0], 1] += TONGUE["forward"] * r["tongue"] * (0.4 + 0.6 * t)
        imove[np.nonzero(tongue)[0], 2] += TONGUE["up"] * r["tongue"] * t
    # The pocket. Its rim stays on her lips' edges; below her mouth line it goes with her jaw, above it stays with her
    # skull. And while her lips are apart, whatever of it lies in front of her teeth (its walls come forward over them
    # to her lips, and down the middle of its upper half hangs a strip in front of them) is taken back behind them,
    # at her upper lip's edge or above it (or her lower lip's or below), so her teeth show through her parted lips.
    line = m.line(np.clip(q[:, 0], -m.cx, m.cx))
    pj = smooth(line + 0.0015, line - 0.0015, q[:, 2])
    target = q + jt * pj[:, None]
    up_i = np.array(m.upper_edge)[np.argsort(p[m.upper_edge, 0])]
    lo_i = np.array(m.lower_edge)[np.argsort(p[m.lower_edge, 0])]
    ue = p[up_i] + move[up_i]
    le = p[lo_i] + move[lo_i]

    def along(edge, values, x):
        return np.interp(x, edge[:, 0], values)

    upper_sheet = m.ilow < 0.5
    on_rim = m.irim < 1e-7
    rim_u = np.stack([along(p[up_i], move[up_i, k], q[:, 0]) for k in range(3)], axis=1)
    rim_l = np.stack([along(p[lo_i], move[lo_i, k], q[:, 0]) for k in range(3)], axis=1)
    apart = (along(ue, ue[:, 2], le[:, 0]) - le[:, 2]).max()
    if apart > POCKET["apart"]:
        uz = along(ue, ue[:, 2], q[:, 0])
        lz = along(le, le[:, 2], q[:, 0])
        back_u = np.interp(q[:, 0], *m.teeth_back["T_teeth"]) - POCKET["behind"]
        back_l = np.interp(q[:, 0], *m.teeth_back["T_teeth_low"]) - POCKET["behind"]
        # (Which points are in front of her teeth is as they are at rest; her lower teeth go back with her jaw.)
        # Across her teeth, it goes up over her upper teeth (down under her lower ones), behind her lips, so the wall
        # from her lip's edge rises (or falls) away from the teeth it shows: seen from aside, a wall taken straight back
        # cut across them. Out past them, at her corners, it's taken straight back behind the line of her teeth.
        across = np.abs(q[:, 0]) <= m.teeth_half
        hide = upper_sheet & ~on_rim & (q[:, 1] > back_u)
        up = hide & across
        target[up, 2] = np.maximum(np.maximum(target[up, 2], uz[up] + POCKET["over"]), m.teeth_top + POCKET["over"])
        target[up, 1] = np.minimum(target[up, 1], back_u[up])
        side = hide & ~across
        target[side, 1] = back_u[side]
        target[side, 2] = np.maximum(target[side, 2], uz[side] + POCKET["over"])
        # The rest of it, deep in her mouth, is laid flat on a backdrop behind her teeth, no higher than her upper lip's
        # edge and no lower than her lower lip's: as it was, a pocket with walls going every way, it left gaps between
        # them that the room showed through (light stripes behind her teeth, or dark ones in Blender).
        deep = ~on_rim & (q[:, 1] <= np.where(upper_sheet, back_u, back_l))
        target[deep, 1] = np.minimum(target[deep, 1], m.backdrop)
        target[deep, 2] = np.clip(target[deep, 2], lz[deep] - POCKET["over"], uz[deep] + POCKET["over"])
        hide = ~upper_sheet & ~on_rim & (q[:, 1] > back_l)
        down = hide & across
        target[down, 2] = np.minimum(np.minimum(target[down, 2], lz[down] - POCKET["over"]),
                                     m.teeth_bottom + jt[down, 2] - POCKET["over"])
        target[down, 1] = np.minimum(target[down, 1], back_l[down] + jt[down, 1])
        side = hide & ~across
        target[side, 1] = back_l[side] + jt[side, 1]
        target[side, 2] = np.minimum(target[side, 2], lz[side] - POCKET["over"])
    target[on_rim] = q[on_rim] + np.where(upper_sheet[on_rim, None], rim_u[on_rim], rim_l[on_rim])
    imove[pocket] = (target - q)[pocket]
    return move, imove


def checks(m, name, move, imove):
    """Her lips mustn't cross, and their edges stay in front of her teeth."""
    p = m.fco + move
    q = m.ico + imove
    notes = []
    up = p[m.upper_rim]
    lo = p[m.lower_rim]
    lo = lo[np.argsort(lo[:, 0])]
    # Her lower lip's edge under each point of her upper lip's, across.
    worst = (np.interp(up[:, 0], lo[:, 0], lo[:, 2]) - up[:, 2]).max()
    if worst > 0.0002:
        notes.append(f"lips cross by {worst * 1000:.2f} mm")
    # Nothing up her face moves with her mouth (her lids, lash lines and brows are other keys' and pieces').
    high = m.fco[:, 2] > m.cz + 0.045
    if high.any() and np.linalg.norm(move[high], axis=1).max() > 1e-5:
        notes.append(f"moves her upper face by {np.linalg.norm(move[high], axis=1).max() * 1000:.2f} mm")
    for rim, mat in ((m.upper_rim, "T_teeth"), (m.lower_rim, "T_teeth_low")):
        t = q[m.imat == mat]
        e = p[rim]
        worst = -1.0
        for pt in e:
            near = t[np.abs(t[:, 0] - pt[0]) < 0.002]
            if len(near):
                worst = max(worst, near[:, 1].max() - pt[1])
        if worst > -0.0003:
            notes.append(f"{mat} {worst * 1000:+.2f} mm past the lip edge")
    return notes


# ---- Her eyes (face_blink.py's lids, a share of the way) ----

def sphere_centre(pts):
    a = np.c_[2 * pts, np.ones(len(pts))]
    sol = np.linalg.lstsq(a, (pts ** 2).sum(1), rcond=None)[0]
    c = sol[:3]
    return c, math.sqrt(sol[3] + (c ** 2).sum())


def angles(rel):
    return np.arctan2(rel[:, 0], rel[:, 1]), np.arctan2(rel[:, 2], rel[:, 1])


def turn(rel, by):
    c, s = np.cos(by), np.sin(by)
    out = rel.copy()
    out[:, 1] = rel[:, 1] * c - rel[:, 2] * s
    out[:, 2] = rel[:, 1] * s + rel[:, 2] * c
    return out


def lid_edges(face, points, centre, radius):
    bm = bmesh.new()
    bm.from_mesh(face.data)
    edge_verts = sorted({v.index for e in bm.edges if e.is_boundary for v in e.verts})
    bm.free()
    near = [i for i in edge_verts if np.linalg.norm(points[i] - centre) < radius * 1.5]
    bearing, height = angles(points[near] - centre)
    left, right = bearing.min(), bearing.max()
    bins = np.linspace(left, right, 15)
    up_b, up_h, lo_h = [], [], []
    for a, b in zip(bins[:-1], bins[1:]):
        inside = (bearing >= a) & (bearing <= b)
        if not inside.any():
            continue
        up_b.append((a + b) / 2)
        up_h.append(height[inside].max())
        lo_h.append(height[inside].min())
    cl, cr = height[bearing.argmin()], height[bearing.argmax()]
    bs = np.array([left, *up_b, right])
    return (left, right), (bs, np.array([cl, *up_h, cr])), (bs, np.array([cl, *lo_h, cr]))


def lid_moves(points, centre, radius, span, upper, lower, shut_up, shut_low, wide, lashes=False):
    rel = points - centre
    bearing, height = angles(rel)
    b = np.clip(bearing, span[0], span[1])
    top = np.interp(b, *upper)
    bottom = np.interp(b, *lower)
    meet = bottom + MEET * (top - bottom)
    middle = (top + bottom) / 2
    corner = 1 - smooth(0, CORNER_FADE, np.maximum(span[0] - bearing, bearing - span[1]))
    front = smooth(-0.002, 0.006, rel[:, 1])
    near = np.ones(len(points)) if lashes else 1 - smooth(SKIN_NEAR, HELD_SKIN_FAR, np.linalg.norm(rel, axis=1) - radius)
    upper_side = height >= middle
    up_travel = -(top - meet) * shut_up + (top - middle) * WIDE * wide
    low_travel = (meet - bottom) * shut_low - (middle - bottom) * WIDE * wide * 0.5
    by = np.where(upper_side, up_travel * (1 - smooth(0, HELD_UPPER_REACH, height - top)),
                  low_travel * (1 - smooth(0, LOWER_REACH, bottom - height)))
    by *= corner * front * near
    return turn(rel, by) - rel


class Eyes:
    """Her lids' moves for an expression: her face's skin round her eyes, her lash lines with their lids, and her brows
    with the skin under them (a lid closing draws the skin over it down a little, and a brow left behind sank into it).
    """

    def __init__(self, face, lashes, eyes, brows):
        self.face = face
        self.fco = points_of(face)
        self.brows = brows
        self.bco = points_of(brows)
        self.sides = []
        for eye, lash in zip(eyes, lashes):
            centre, radius = sphere_centre(points_of(eye))
            span, upper, lower = lid_edges(face, self.fco, centre, radius)
            self.sides.append((centre, radius, span, upper, lower, lash, points_of(lash)))

    def moves(self, r):
        face = np.zeros_like(self.fco)
        brows = np.zeros_like(self.bco)
        lash = {}
        for centre, radius, span, upper, lower, lash_obj, lash_co in self.sides:
            mine = np.sign(self.fco[:, 0]) == np.sign(centre[0])
            mv = lid_moves(self.fco, centre, radius, span, upper, lower, r.get("upper", 0), r.get("lower", 0), r.get("wide", 0))
            face[mine] = mv[mine]
            mine = np.sign(self.bco[:, 0]) == np.sign(centre[0])
            mv = lid_moves(self.bco, centre, radius, span, upper, lower, r.get("upper", 0), r.get("lower", 0), r.get("wide", 0))
            brows[mine] = mv[mine]
        lash[self.brows.name] = brows
        for centre, radius, span, upper, lower, lash_obj, lash_co in self.sides:
            lash[lash_obj.name] = lid_moves(lash_co, centre, radius, span, upper, lower, r.get("upper", 0),
                                            r.get("lower", 0), r.get("wide", 0), lashes=True)
        return face, lash


def set_key(obj, name, move):
    blocks = obj.data.shape_keys.key_blocks
    if name not in blocks:
        raise SystemExit(f"{obj.name} has no key {name}")
    basis = np.empty(len(obj.data.vertices) * 3, np.float32)
    blocks[0].data.foreach_get("co", basis)
    co = basis.reshape(-1, 3).astype(np.float64)
    if move is not None:
        co = co + move
    blocks[name].data.foreach_set("co", co.astype(np.float32).ravel())


def backup(path):
    folder = os.path.join(os.path.dirname(path), "_backup")
    os.makedirs(folder, exist_ok=True)
    stem = os.path.splitext(os.path.basename(path))[0]
    to = os.path.join(folder, f"{stem}_{time.strftime('%Y%m%d_%H%M%S')}.blend")
    shutil.copy2(path, to)
    return to


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = os.path.abspath(argv[0]) if argv else bpy.data.filepath
    if os.path.normcase(out) == os.path.normcase(bpy.data.filepath):
        print("face_mouth: backed up to", backup(bpy.data.filepath))
    face = bpy.data.objects["Face"]
    inner = bpy.data.objects["Mouth"]
    for obj in bpy.data.objects:
        if obj.type == "MESH" and not np.allclose(np.array(obj.matrix_world), np.eye(4)):
            raise SystemExit(f"{obj.name} isn't at the origin: this script works in object space")
    m = Mouth(face, inner)
    print(f"face_mouth: corners at x ±{m.cx * 1000:.1f} mm, line z {m.cz:.4f}, slit {len(m.slit)} points "
          f"({len(m.upper_rim)} upper, {len(m.lower_rim)} lower), mouth inside {len(m.ico)} points")
    eyes = Eyes(face, [bpy.data.objects["Lash_L"], bpy.data.objects["Lash_R"]],
                [bpy.data.objects["Eye_L"], bpy.data.objects["Eye_R"]], bpy.data.objects["Brows"])
    others = [o for o in bpy.data.objects if o.type == "MESH" and o.get("tarven_object") and o not in (face, inner)]
    for e in EXPRESSIONS:
        move, imove = mouth_moves(m, MOUTH[e])
        set_key(face, f"Mouth_{e}", move)
        set_key(inner, f"Mouth_{e}", imove)
        for o in others:
            set_key(o, f"Mouth_{e}", None)
        notes = checks(m, e, move, imove)
        print(f"  Mouth_{e}: most {np.linalg.norm(move, axis=1).max() * 1000:.1f} mm"
              + ("; " + "; ".join(notes) if notes else ""))
        fmove, lmoves = eyes.moves(EYES[e]) if e in EYES else (None, {})
        set_key(face, f"Eye_{e}", fmove)
        for o in [inner, *others]:
            set_key(o, f"Eye_{e}", lmoves.get(o.name))
        # (The Face's eye key holds only her lids; her mouth key only her mouth: they add without overlapping.)
    bpy.context.view_layer.update()
    import core
    core.save_blend(out)
    print("face_mouth: saved", out)


if __name__ == "__main__":
    main()

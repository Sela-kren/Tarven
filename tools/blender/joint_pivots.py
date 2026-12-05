"""
Where her joints turn (2026-12-05): three of her rig's pivots, as build_world places them, were off her anatomy enough
to make her bend wrongly, found by slicing her skin across each joint and checked by measuring the bend both ways
(scratch tools; the numbers are in BLENDER_BRIDGE.md "Her joints"):

  Head    0.5 cm behind the skin of her throat, where her neck bends about her cervical spine 3.5 cm further back:
          nodding folded her throat to 17% of its length under her chin, looking up stretched it 60%. Moved 3 cm back
          (her neck's back skin now stretches as she nods and her throat folds to 48%, as a neck does).
  (Thigh and Shin were moved too, 3 cm forwards and 1.2 cm back, to her femoral heads and condyles; they went back where
   the build puts them the same day: turned about the moved places her thighs read longer sat and her knees as an
   extra segment. The bend chains keep her volume without them.)

The rest were checked and left: her ankles (at her malleoli), toes (her foot's ball), clavicles (her breastbone's top),
shoulders, elbows (her elbow's crease line, 0.6 cm behind the middle; moving it measured worse), wrists (her wrist's
narrowest; 1 cm on measured the same), fingers and thumbs (fitted to her hand on 2026-12-05), Torso (2.5 cm in front of
her lumbar spine; moving it back stretched her belly more as she leans back, so it's left) and the soft bones.

Each moved bone keeps the place the sliders shape about: its "shape_shift" (old less new, the game's frame: x, y up,
z back) goes to the game with it, and the Dresser adds it to the joint it shapes about (appearance.ts), so every slider
shapes her as before. The places are kept on her body (PROP, absolute, her right side; the left is the mirror) so
running this again, or after a merge (merge_build runs apply() first of the joint steps), gives the same rig.
"""
import json

import bpy
from mathutils import Vector

PROP = "tarven_joint_pivots"
# Bone (its <name>_ prefix off; _R / _L for sided ones) -> its head in rig space (her right side). Bones moved with it
# (their heads were at the same place and turn with it): the hair's spring with her head.
PIVOTS = {
    "Head": (0.0, 0.0076, 1.46629),
    # (2026-12-05, later still) Her thighs turned about a point 23 cm above her crotch (0.989 m), inside her lower belly,
    # 9-10 cm higher than a hip joint sits on a 1.70 m body (at her pubic bone): sat down the top of her thigh could rise
    # only 2 cm over it and met her belly 10 cm under a wall of it, a dip at her groin from the side (the user's markups,
    # OLD had it too). Lowered 6 cm (same depth, 37% back from her front), her hip weights laid out again round it.
    "Thigh_R": (0.091, 0.036, 0.93),
}
# (2026-12-05, later) Her hips (3 cm forwards) and knees (1.2 cm back) were moved too, and went back where the build puts
# them: turned about the moved places her thighs read longer sat down and her knees as an extra segment (the user, side
# by side with her rig before). apply() moves back any bone that has a shape_shift but no place here.
MOVE_WITH = {"Head": ("HairSoft",)}


def _mirror(name, p):
    if name.endswith("_R"):
        return {name: p, name[:-2] + "_L": (-p[0], p[1], p[2])}
    return {name: p}


def targets(body):
    """Her joints' places: the ones kept on her body, else PIVOTS."""
    raw = json.loads(body[PROP]) if body.get(PROP) else {k: list(v) for k, v in PIVOTS.items()}
    out = {}
    for k, v in raw.items():
        out.update(_mirror(k, tuple(v)))
    return out


def apply(rig, meshes, name="Female"):
    """Moves each joint (and what moves with it) to its place, and gives each moved bone its shape_shift. Returns the
    moves (metres)."""
    body = next(o for o in meshes if o.type == "MESH" and o.name == f"{name}_Body")
    if not body.get(PROP):
        body[PROP] = json.dumps({k: list(v) for k, v in PIVOTS.items()})
    want = targets(body)
    # Bones moved before but no longer listed: back to where they were built, their shape_shift gone.
    back = {}
    for b in rig.data.bones:
        if "shape_shift" in b and b.name.startswith(f"{name}_") and b.name[len(name) + 1:] not in want:
            s = b["shape_shift"]
            back[b.name] = b.head_local + Vector((s[0], -s[2], s[1]))
    if back:
        import joint_bones as jb
        done = jb.edit(rig)
        for bname, place in back.items():
            eb = rig.data.edit_bones[bname]
            length = (eb.tail - eb.head).length
            eb.head = place
            eb.tail = place + Vector((0, 0, length))
            eb.roll = 0.0
        done()
        for bname in back:
            del rig.data.bones[bname]["shape_shift"]
    # Where each was built: its head now plus any shift it already has (so this can run again).
    built = {}
    for bname in want:
        b = rig.data.bones.get(f"{name}_{bname}")
        if b is None:
            continue
        s = b.get("shape_shift")
        head = b.head_local.copy()
        if s is not None:
            head = head + Vector((s[0], -s[2], s[1]))
        built[bname] = head
    import joint_bones as jb
    done = jb.edit(rig)
    bones = rig.data.edit_bones
    moved = {}
    for bname, place in want.items():
        if bname not in built:
            continue
        group = [bname] + [m for m in MOVE_WITH.get(bname, ()) if f"{name}_{m}" in bones]
        for g in group:
            # A bone moved with it (its head was at the same place) goes to the same place.
            eb = bones[f"{name}_{g}"]
            d = Vector(place) - eb.head
            length = (eb.tail - eb.head).length
            eb.head = Vector(place)
            eb.tail = eb.head + Vector((0, 0, length))
            eb.roll = 0.0
            moved[g] = round(d.length, 4)
    done()
    for bname in want:
        if bname not in built:
            continue
        for g in [bname] + list(MOVE_WITH.get(bname, ())):
            b = rig.data.bones.get(f"{name}_{g}")
            if b is None:
                continue
            d = built[bname] - b.head_local
            if d.length < 1e-6:
                if "shape_shift" in b:
                    del b["shape_shift"]
                continue
            b["shape_shift"] = [round(d.x, 6), round(d.z, 6), round(-d.y, 6)]
    return moved

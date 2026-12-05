"""
The taproom as a modern pub (the owner's decision, 2026-12-04): warm wood bar with stools, back-lit bottle shelves,
beer taps, a menu board, string lights and a glowing sign; cosy but clearly modern. Builds world.glb and props.glb
without touching the characters (build_world.py's main() rebuilds them too, so it is not run here).

Everything the game finds by name or position stays where it was, named as it was: the stations and their spots, the
seats, tables and chairs, the barrels (kegs now), the bin, the wash tub (a sink now), the bar, the back shelf, the
bottles, the fireplace and its fire, the lights, the doors and walls. Every piece the game collides with has the same
footprint as before (the collider is its bounding box). New dressing collides with nothing and stands where nobody
walks: on the walls, the bar, the shelves, and (in the close views only) the ceiling.

The room's old pictures (T_stone, T_floor, T_wood...) are still built, by build_world.make_materials, because the
story props and older code borrow them by name; any not used here any more are kept alive on a few hidden triangles
under the floor ("Keeper"), as are the pub's own pictures and colours that only the game's code uses: since
2026-12-04 (later) her bedroom, bathroom, the stair hall and the floor upstairs are modern too (furnishings.ts,
upstairs.ts, upstairspieces.ts), in TP_ materials made here and a few of the owner's home kit pieces exported whole
under the floor (Tpl_*, fitted into place by furnishings.ts). The front door is a glazed pub door and the window is
real glass (TP_glass_pane, see-through): the street shows through both (threshold.ts).

Run headless (about 30 s):
    TARVEN_ROOT=<repo> D:/blender/blender.exe -b --factory-startup --python tools/blender/build_taproom.py
TARVEN_OUT sends the GLBs elsewhere (a scratch folder, to look before copying in). The new pictures (pub_tex.py) are
saved to art/textures/pub; the old ones go to a temporary folder (they are build_world's, unchanged).
"""
import math
import os
import sys
import tempfile

import bmesh
import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_world as bw  # noqa: E402
import pub_tex  # noqa: E402

ROOT = bw.ROOT
OUT_DIR = bw.OUT_DIR
PLANET = os.environ.get("PLANET_ASSETS") or r"D:\planet\assets"

D, W = 5.0, 7.0  # the north wall's and the east/west walls' inner faces
CEILING = 2.96  # the pub's ceiling, just under the close views' beams (closeview.ts), which it hides
WALL_TILE = 1 / 3.2  # the pub wall's picture covers the wall from floor to ceiling (houseview.ts maps it the same)
LINING = 0.015  # how far the lining stands off the old walls


# ------------------------------------------------------------------ materials
def principled(name):
    old = bpy.data.materials.get(name)
    if old:
        bpy.data.materials.remove(old)
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = 0.9
    return mat, bsdf


def textured(name, tex, colour=None):
    mat, bsdf = principled(name)
    tree = mat.node_tree
    img = tree.nodes.new("ShaderNodeTexImage")
    img.image = tex.image
    img.interpolation = "Linear"
    if colour is None:
        tree.links.new(img.outputs["Color"], bsdf.inputs["Base Color"])
    else:
        mix = tree.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        mix.blend_type = "MULTIPLY"
        mix.inputs["Factor"].default_value = 1.0
        mix.inputs["B"].default_value = (*colour, 1.0)
        tree.links.new(img.outputs["Color"], mix.inputs["A"])
        tree.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    if tex.emissive:
        tree.links.new(img.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = 1.0
    if tex.normal is not None:
        nimg = tree.nodes.new("ShaderNodeTexImage")
        nimg.image = tex.normal
        nimg.interpolation = "Linear"
        nmap = tree.nodes.new("ShaderNodeNormalMap")
        tree.links.new(nimg.outputs["Color"], nmap.inputs["Color"])
        tree.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def srgb(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def solid(name, colour, glow=False):
    mat, bsdf = principled(name)
    c = srgb(colour)
    bsdf.inputs["Base Color"].default_value = (*c, 1.0)
    if glow:
        bsdf.inputs["Emission Color"].default_value = (*c, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 1.0
    mat.diffuse_color = (*c, 1.0)
    return mat


def pub_materials():
    tex = pub_tex.make_all(os.path.join(ROOT, "art", "textures", "pub"))
    p = {name: textured("TP_" + name, t) for name, t in tex.items()}
    glass = pub_tex.Tex(tex["steel"].image, None, False, 1.0)
    for key, colour in (("glass_green", "#3f7a45"), ("glass_amber", "#a8642a"), ("glass_clear", "#cfdde2"),
                        ("glass_blue", "#3d6a9a"), ("glass_wine", "#6a1f2c"), ("glass_smoke", "#5a5450")):
        p[key] = textured("TP_" + key, glass, srgb(colour))
    for key, colour in (("bulb", "#ffd9a0"), ("led", "#ffc982"), ("neon", "#ff6f8e"), ("shade_in", "#ffe2b4"),
                        ("screen", "#6f9cc4")):
        p[key] = solid("TP_" + key, colour, glow=True)
    for key, colour in (("label", "#efe5cc"), ("chalkline", "#ece8dc"), ("water", "#7f9aa0"), ("suds", "#ecebe3"),
                        ("handle_red", "#8e2a22"), ("handle_green", "#2f5a3c"), ("handle_cream", "#e6d9b8"),
                        ("grille", "#3a3a3d"), ("wax", "#efe4c8"), ("cord", "#1c1c1e")):
        p[key] = solid("TP_" + key, colour)
    # The rest of her building's plain colours (furnishings.ts, upstairspieces.ts borrow them by name).
    for key, colour in (("porcelain", "#f3f1ec"), ("linen", "#ece5d8"), ("cardboard", "#b88d5c"), ("tape", "#d8c79c"),
                        ("towel_sage", "#9bb09a"), ("towel_white", "#efece4"), ("mirror", "#b8c6cb"),
                        ("pillow_rust", "#b5603c"), ("shade", "#efe3cb"), ("velvet_red", "#8e1c2a")):
        p[key] = solid("TP_" + key, colour)
    # Window glass you see the street through: faintly blue, mostly clear (exported as a blended, see-through material;
    # the game draws it so, retro.ts keeping its transparency).
    p["glass_pane"] = glass_pane("TP_glass_pane", "#cfe3ea", 0.16)
    return p


def glass_pane(name, colour, alpha):
    mat = solid(name, colour)
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Alpha"].default_value = alpha
    bsdf.inputs["Roughness"].default_value = 0.1
    mat.surface_render_method = "BLENDED"
    mat.diffuse_color = (*mat.diffuse_color[:3], alpha)
    return mat


# ------------------------------------------------------------------ geometry helpers
def ubox(part, x0, x1, y0, y1, z0, z1, mat, uv):
    """A box from corner to corner whose texture coordinates come from uv(x, y, z, axis) (axis: the face's normal
    axis, 0 x, 1 y, 2 z)."""
    bm, slot = part.bm, part._slot(mat)
    v = [bm.verts.new((x, y, z)) for z in (z0, z1) for y in (y0, y1) for x in (x0, x1)]
    quads = [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]
    for q in quads:
        f = bm.faces.new([v[i] for i in q])
        f.material_index = slot
        f.normal_update()
        axis = max(range(3), key=lambda a: abs(f.normal[a]))
        for loop in f.loops:
            loop[part.uv].uv = uv(*loop.vert.co, axis)
    return part


def wall_uv(x, y, z, axis):
    """houseview.ts's mapping of the pub wall: along the wall and up it in wall-heights, the floor at the picture's top"""
    if axis == 0:
        return (-y * WALL_TILE, 1 - z * WALL_TILE)
    if axis == 1:
        return (x * WALL_TILE, 1 - z * WALL_TILE)
    return (x * WALL_TILE, y * WALL_TILE)


def metres(scale):
    """texture coordinates in metres, one picture to `scale` metres, no random offset"""
    t = 1 / scale

    def uv(x, y, z, axis):
        if axis == 0:
            return (y * t, z * t)
        if axis == 1:
            return (x * t, z * t)
        return (x * t, y * t)
    return uv


def fitted(x0, x1, y0, y1, z0, z1):
    """the picture stretched once across each face"""
    def uv(x, y, z, axis):
        fx = (x - x0) / (x1 - x0) if x1 != x0 else 0
        fy = (y - y0) / (y1 - y0) if y1 != y0 else 0
        fz = (z - z0) / (z1 - z0) if z1 != z0 else 0
        if axis == 0:
            return (fy, fz) if x > (x0 + x1) / 2 else (1 - fy, fz)
        if axis == 1:
            return (fx, fz) if y < (y0 + y1) / 2 else (1 - fx, fz)
        return (fx, fy)
    return uv


def rod(part, p0, p1, r, mat, sides=6):
    """a straight round bar from p0 to p1"""
    bm, slot = part.bm, part._slot(mat)
    a, b = Vector(p0), Vector(p1)
    axis = (b - a).normalized()
    side = axis.cross(Vector((0, 0, 1)) if abs(axis.z) < 0.9 else Vector((1, 0, 0))).normalized()
    up = axis.cross(side)
    rings = []
    for c in (a, b):
        rings.append([bm.verts.new(c + r * (math.cos(2 * math.pi * i / sides) * side + math.sin(2 * math.pi * i / sides) * up))
                      for i in range(sides)])
    length = (b - a).length
    for i in range(sides):
        k = (i + 1) % sides
        f = bm.faces.new((rings[0][i], rings[0][k], rings[1][k], rings[1][i]))
        f.material_index = slot
        for loop, uv in zip(f.loops, ((i / sides, 0), ((i + 1) / sides, 0), ((i + 1) / sides, length), (i / sides, length))):
            loop[part.uv].uv = uv
    for ring in (list(reversed(rings[0])), rings[1]):
        f = bm.faces.new(ring)
        f.material_index = slot
        for loop in f.loops:
            loop[part.uv].uv = (0.5, 0.5)
    return part


def turn(part, cx, cy, z0, profile, segs, mat):
    """a shape turned round the upright axis with no end caps (Part.lathe closes both ends), for open shades: its
    faces point outward where the profile climbs and inward where it descends"""
    bm, slot = part.bm, part._slot(mat)
    rings = [[bm.verts.new((cx + r * math.cos(2 * math.pi * i / segs), cy + r * math.sin(2 * math.pi * i / segs), z0 + dz))
              for i in range(segs)] for r, dz in profile]
    for j in range(len(rings) - 1):
        for i in range(segs):
            k = (i + 1) % segs
            f = bm.faces.new((rings[j][i], rings[j][k], rings[j + 1][k], rings[j + 1][i]))
            f.material_index = slot
            for loop, uv in zip(f.loops, ((i / segs, j / len(rings)), ((i + 1) / segs, j / len(rings)),
                                          ((i + 1) / segs, (j + 1) / len(rings)), (i / segs, (j + 1) / len(rings)))):
                loop[part.uv].uv = uv
    return part


def ball(part, x, y, z, r, mat, segs=6):
    profile = [(r * math.sin(math.pi * t / 4) + 1e-4, r - r * math.cos(math.pi * t / 4)) for t in range(5)]
    return part.lathe(x, y, z - r, profile, segs, mat)


def text_into(part, text, size, matrix, mat, extrude=0.004, align="CENTER", font=None):
    """letters as a mesh, laid into the part: written along +x on the x-y plane, then moved by `matrix`"""
    curve = bpy.data.curves.new("tmp_text", "FONT")
    curve.body = text
    curve.size = size
    curve.extrude = extrude
    curve.resolution_u = 2
    curve.align_x = align
    curve.align_y = "CENTER"
    if font:
        curve.font = font
    obj = bpy.data.objects.new("tmp_text", curve)
    bpy.context.scene.collection.objects.link(obj)
    deps = bpy.context.evaluated_depsgraph_get()
    mesh = obj.evaluated_get(deps).to_mesh()
    slot = part._slot(mat)
    bm = part.bm
    verts = [bm.verts.new(matrix @ v.co) for v in mesh.vertices]
    for poly in mesh.polygons:
        try:
            f = bm.faces.new([verts[i] for i in poly.vertices])
        except ValueError:
            continue
        f.material_index = slot
        for loop in f.loops:
            loop[part.uv].uv = (0.5, 0.5)
    obj.evaluated_get(deps).to_mesh_clear()
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.curves.remove(curve)
    return part


def facing(x, y, z, towards):
    """a matrix standing letters up on a wall at (x, y, z), facing `towards` ("-y", "+x", "-x" or "+y")"""
    turn = {"-y": 0.0, "+x": math.pi / 2, "+y": math.pi, "-x": -math.pi / 2}[towards]
    return Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Rotation(math.pi / 2, 4, "X")


# ------------------------------------------------------------------ the owner's kits (D:\planet)
def kit_piece(blend, asset, name, coll):
    """an asset of the owner's Polyvive kits as one mesh at the origin (facing -y), its colours made plain"""
    path = os.path.join(PLANET, blend + ".blend")
    with bpy.data.libraries.load(path, link=False, assets_only=True) as (src, dst):
        if asset not in src.collections:
            raise SystemExit(f"build_taproom: no asset {asset!r} in {path}")
        dst.collections = [asset]
    kit = dst.collections[0]
    scene = bpy.context.scene
    scene.collection.children.link(kit)
    bpy.context.view_layer.update()
    bpy.ops.object.select_all(action="DESELECT")
    objects = list(kit.all_objects)
    for o in objects:
        o.hide_set(False)
        o.hide_viewport = False
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.duplicates_make_real()
    bpy.ops.object.select_all(action="DESELECT")
    for o in kit.all_objects:
        if o.type in {"CURVE", "FONT", "SURFACE", "META"} or (o.type == "MESH" and o.modifiers):
            o.select_set(True)
    if bpy.context.selected_objects:
        bpy.context.view_layer.objects.active = bpy.context.selected_objects[0]
        bpy.ops.object.convert(target="MESH")
    meshes = [o for o in kit.all_objects if o.type == "MESH"]
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    bpy.ops.object.join()
    piece = bpy.context.view_layer.objects.active
    piece.name = piece.data.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in list(kit.all_objects):
        if o is not piece:
            bpy.data.objects.remove(o)
    # Plain colours (glTF would export the kit's noise-tinted materials as white), renamed so they can't clash.
    for i, m in enumerate(piece.data.materials):
        if m is None:
            continue
        colour = tuple(m.diffuse_color)
        bsdf = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None) if m.node_tree else None
        if bsdf is not None and not bsdf.inputs["Base Color"].is_linked and tuple(m.diffuse_color[:3]) == (0.8, 0.8, 0.8):
            colour = tuple(bsdf.inputs["Base Color"].default_value)
        flat = bpy.data.materials.get("KH_" + m.name.replace(".", "_"))
        if flat is None:
            flat, b = principled("KH_" + m.name.replace(".", "_"))
            b.inputs["Base Color"].default_value = (*colour[:3], 1.0)
            flat.diffuse_color = (*colour[:3], 1.0)
        piece.data.materials[i] = flat
    scene.collection.children.unlink(kit)
    bpy.data.collections.remove(kit)
    for c in piece.users_collection:
        c.objects.unlink(piece)
    coll.objects.link(piece)
    return piece


def place(obj, loc, rz=0.0, scale=1.0):
    obj["noshadow"] = 1
    obj.location = loc
    obj.rotation_euler = (0, 0, rz)
    obj.scale = (scale, scale, scale)
    return obj


# ------------------------------------------------------------------ the room
def build_front_door(c, p):
    """
    The front door as a modern pub's (2026-12-04, the owner: the plank door was still medieval): painted in the pub's
    deep green, a big glass panel over a lock rail with "Last Call" in gold leaf on the glass, a panelled bottom with a
    brass kick plate, a brass push plate on the street side and a pull bar on the room side. Seen from both sides,
    since it swings in the open doorway (threshold.ts). Same hinge, size and box as the plank door it replaces (its
    collider is its box): x -2.15 to -0.85, 2.25 m high, y 4.875 (the pull bar, in the room) to 5.02 (the street).
    """
    door = bw.Part(c, "Door", collide=1)
    paint, brass, glass = p["paint_green"], p["brass"], p["glass_pane"]
    pm, bm_ = metres(1.0), metres(0.3)
    x0, x1, h = -2.15, -0.85, 2.25
    y0, y1 = 4.93, 5.0  # the leaf's faces: the room's, the street's
    stile, top, lock, bottom = 0.14, 0.14, (0.95, 1.1), 0.3
    # The frame of the leaf: two stiles, the top rail, the lock rail and the deep bottom rail.
    for a, b, z0, z1 in ((x0, x0 + stile, 0, h), (x1 - stile, x1, 0, h), (x0 + stile, x1 - stile, h - top, h),
                         (x0 + stile, x1 - stile, lock[0], lock[1]), (x0 + stile, x1 - stile, 0, bottom)):
        ubox(door, a, b, y0, y1, z0, z1, paint, pm)
    gx0, gx1 = x0 + stile, x1 - stile
    # The panel under the lock rail, set back, with a raised field in the middle on both faces.
    ubox(door, gx0, gx1, y0 + 0.015, y1 - 0.015, bottom, lock[0], paint, pm)
    ubox(door, gx0 + 0.07, gx1 - 0.07, y0 + 0.005, y1 - 0.005, bottom + 0.07, lock[0] - 0.07, paint, pm)
    # The glass, and the beads that hold it, on both faces.
    gz0, gz1 = lock[1], h - top
    ubox(door, gx0, gx1, 4.962, 4.968, gz0, gz1, glass, fitted(gx0, gx1, 0, 1, gz0, gz1))
    for ya, yb in ((y0 - 0.006, 4.962), (4.968, y1 + 0.006)):
        for a, b, z0, z1 in ((gx0, gx0 + 0.022, gz0, gz1), (gx1 - 0.022, gx1, gz0, gz1), (gx0, gx1, gz0, gz0 + 0.022),
                             (gx0, gx1, gz1 - 0.022, gz1)):
            ubox(door, a, b, ya, yb, z0, z1, paint, pm)
    # "Last Call" in gold leaf on the street side of the glass, and a gilt line under it.
    text_into(door, "Last Call", 0.17, facing(-1.5, 4.9695, 1.78, "+y"), brass, 0.002)
    ubox(door, -1.86, -1.14, 4.968, 4.9705, 1.63, 1.638, brass, bm_)
    # Brass kick plates on both faces.
    for ya, yb in ((y0 - 0.003, y0), (y1, y1 + 0.003)):
        ubox(door, x0 + 0.03, x1 - 0.03, ya, yb, 0.03, 0.26, brass, bm_)
    # The street side: a brass push plate by the free (west) edge.
    ubox(door, x0 + 0.035, x0 + 0.115, y1, 5.02, 0.98, 1.42, brass, bm_)
    # The room side: a brass pull bar on two standoffs.
    for z in (0.92, 1.38):
        rod(door, (x0 + 0.07, y0, z), (x0 + 0.07, 4.892, z), 0.011, brass, 6)
    rod(door, (x0 + 0.07, 4.89, 0.86), (x0 + 0.07, 4.89, 1.44), 0.015, brass, 8)
    # The hinges' knuckles on the east (hinge) edge.
    for z in (0.25, 1.12, 1.98):
        ubox(door, x1 - 0.024, x1, 4.955, 4.975, z, z + 0.1, brass, bm_)
    door.done()


def build_shell(c, m, p):
    Part = bw.Part
    # The floor: herringbone oak, laid out exactly as houseview.ts lays the bought floor, so the two meet seamlessly.
    floor = Part(c, "Floor")
    ubox(floor, -W, W, -D, D, -0.2, 0, p["floor"], lambda x, y, z, a: (x * 0.5, 1 + y * 0.5))
    floor.done()
    # The old walls, as they were: the north one is the street front (threshold.ts cuts the doorway through it), and
    # the west and east ones are replaced in the game (the building plan, the bedroom). The south one is left out:
    # the plan draws it in the pub wall, with its upper part for the close views.
    h = 3.2
    Part(c, "Wall_N", collide=1).box(0, D + 0.2, 0, 2 * W + 0.8, 0.4, h, m["stone"], tile=0.5).done()
    Part(c, "Wall_W", collide=1).box(-W - 0.2, 0, 0, 0.4, 2 * D, h, m["stone"], tile=0.5).done()
    Part(c, "Wall_E", collide=1).box(W + 0.2, 0, 0, 0.4, 2 * D, h, m["stone"], tile=0.5).done()

    build_front_door(c, p)

    # The pub wall over the inside of the north and east walls (the plan's own walls take it directly): panelling,
    # a chair rail and plaster, with gaps for the front door, the window and the bedroom door.
    lining = Part(c, "Pub_Lining", noshadow=1)
    ny0, ny1 = D - LINING, D - LINING + 0.012
    for x0, x1, z0, z1 in ((-W, -5.25, 0, CEILING), (-5.25, -3.95, 0, 0.95), (-5.25, -3.95, 2.55, CEILING),
                           (-3.95, -2.15, 0, CEILING), (-2.15, -0.85, 2.25, CEILING), (-0.85, W - LINING, 0, CEILING)):
        ubox(lining, x0, x1, ny0, ny1, z0, z1, p["wall"], wall_uv)
    ex0, ex1 = W - LINING, W - LINING + 0.012
    for y0, y1, z0, z1 in ((0.72, D - LINING, 0, CEILING), (-3.0, -0.72, 0, CEILING), (-0.72, 0.72, 2.5, CEILING)):
        ubox(lining, ex0, ex1, y0, y1, z0, z1, p["wall"], wall_uv)
    lining.done()

    # Casings round the front door and the bedroom door, in walnut.
    wal = metres(1.0)
    casing = Part(c, "Door_Casing", noshadow=1)
    cy0, cy1 = D - LINING - 0.03, D - LINING
    for x0, x1, z0, z1 in ((-2.27, -2.15, 0, 2.37), (-0.85, -0.73, 0, 2.37), (-2.27, -0.73, 2.25, 2.37)):
        ubox(casing, x0, x1, cy0, cy1, z0, z1, p["walnut"], wal)
    for y0, y1, z0, z1 in ((-0.8, -0.595, 0, 2.5), (0.595, 0.8, 0, 2.5), (-0.8, 0.8, 2.295, 2.5)):
        ubox(casing, W - LINING - 0.045, W - LINING, y0, y1, z0, z1, p["walnut"], wal)
    casing.done()

    # The window, steel-framed in black (Crittall style), glazed with real glass: threshold.ts cuts its hole through
    # the wall (FRONT_WINDOW) and the street outside shows through it (game.ts streetSeenThroughGlass). Its reveal is
    # plastered, out to the street's tavern front (street.ts TAVERN_FRONT_Z, 0.54 m out from the room).
    win = Part(c, "Window")
    ubox(win, -5.2, -4.0, D + 0.008, D + 0.014, 1.0, 2.5, p["glass_pane"], fitted(-5.2, -4.0, 0, 1, 1.0, 2.5))
    reveal, out = metres(1.0), D + 0.54
    for x0, x1, z0, z1 in ((-5.2, -5.19, 1.0, 2.5), (-4.01, -4.0, 1.0, 2.5), (-5.2, -4.0, 2.49, 2.5)):
        ubox(win, x0, x1, D - 0.004, out, z0, z1, p["ceiling"], reveal)
    ubox(win, -5.2, -4.0, D - 0.004, out, 0.99, 1.0, p["slate"], reveal)
    fy0, fy1 = D - LINING - 0.02, D - 0.004
    blk = metres(0.6)
    for x0, x1, z0, z1 in ((-5.25, -5.17, 0.95, 2.55), (-4.03, -3.95, 0.95, 2.55), (-5.25, -3.95, 0.95, 1.03),
                           (-5.25, -3.95, 2.47, 2.55), (-4.615, -4.585, 1.0, 2.5), (-5.2, -4.0, 1.485, 1.515),
                           (-5.2, -4.0, 1.985, 2.015)):
        ubox(win, x0, x1, fy0, fy1, z0, z1, p["black"], blk)
    ubox(win, -5.35, -3.85, D - 0.14, D - LINING, 0.92, 0.95, p["oak"], metres(1.2))
    win.done()

    rug = Part(c, "Rug")
    ubox(rug, -1.8 - 1.9, -1.8 + 1.9, -2.6 - 1.4, -2.6 + 1.4, 0, 0.02, p["rug"], fitted(-3.7, 0.1, -4.0, -1.2, 0, 0.02))
    rug.done()


def build_ceiling(c, p):
    """The close views' ceiling (kept whole by houseview.ts and shown only in third and first person): flat painted
    plaster with dark oak beams, festoons of warm bulbs across the room, and pendants over the bar."""
    ceil = bw.Part(c, "Pub_Ceiling", noshadow=1)
    # Facing down only: seen from below. Built as a thin slab's underside.
    bm, slot = ceil.bm, ceil._slot(p["ceiling"])
    vs = [bm.verts.new(co) for co in ((-W, -D, CEILING), (-W, D, CEILING), (W, D, CEILING), (W, -D, CEILING))]
    f = bm.faces.new(vs)
    f.material_index = slot
    for loop in f.loops:
        loop[ceil.uv].uv = (loop.vert.co.x * 0.5, loop.vert.co.y * 0.5)
    beam = metres(2.0)
    for x in (-4.67, -2.33, 0.0, 2.33, 4.67):
        ubox(ceil, x - 0.09, x + 0.09, -D, D, CEILING - 0.2, CEILING, p["beam"], beam)
    # Festoons, wall to wall east-west, looped up to every beam.
    hooks = [-W + 0.02, -4.67, -2.33, 0.0, 2.33, 4.67, W - 0.02]
    for y in (3.45, 1.0, -1.4, -3.7):
        points = []
        for a, b in zip(hooks, hooks[1:]):
            steps = max(3, int(round((b - a) / 0.45)))
            for i in range(steps):
                t = i / steps
                points.append((a + (b - a) * t, y, CEILING - 0.2 - 0.22 * math.sin(math.pi * t)))
        points.append((hooks[-1], y, CEILING - 0.2))
        for q0, q1 in zip(points, points[1:]):
            rod(ceil, q0, q1, 0.004, p["cord"], 4)
        for i, (x, yy, z) in enumerate(points[1:-1]):
            if i % 1 == 0:
                rod(ceil, (x, yy, z), (x, yy, z - 0.03), 0.009, p["cord"], 5)
                ball(ceil, x, yy, z - 0.058, 0.026, p["bulb"], 6)
    # Pendants over the bar: black domes lit warm inside, a bulb showing under each.
    for x, y, low in ((1.5, 2.45, 2.12), (2.7, 2.9, 2.18), (3.9, 2.9, 2.18), (5.1, 2.9, 2.18)):
        rod(ceil, (x, y, CEILING), (x, y, low + 0.17), 0.006, p["cord"], 4)
        turn(ceil, x, y, low, [(0.17, 0), (0.165, 0.04), (0.12, 0.12), (0.04, 0.17), (0.02, 0.18)], 12, p["black"])
        turn(ceil, x, y, low + 0.005, [(0.012, 0.165), (0.035, 0.158), (0.11, 0.11), (0.155, 0.035), (0.16, 0)], 12,
                   p["shade_in"])
        ball(ceil, x, y, low + 0.03, 0.045, p["bulb"], 8)
    ceil.done()


def stool(c, p, name, x, y):
    part = bw.Part(c, name, collide=1)
    part.lathe(0, 0, 0.54, [(0.15, 0), (0.17, 0.03), (0.165, 0.06), (0.001, 0.07)], 8, p["leather"])
    part.lathe(0, 0, 0.52, [(0.13, 0), (0.13, 0.02)], 8, p["black"])
    for i in range(4):
        a = math.pi / 4 + i * math.pi / 2
        rod(part, (0.1 * math.cos(a), 0.1 * math.sin(a), 0.53), (0.15 * math.cos(a), 0.15 * math.sin(a), 0), 0.013,
            p["black"])
    ring = [(0.135 * math.cos(math.pi / 4 + i * math.pi / 4), 0.135 * math.sin(math.pi / 4 + i * math.pi / 4), 0.24)
            for i in range(9)]
    for q0, q1 in zip(ring, ring[1:]):
        rod(part, q0, q1, 0.009, p["brass"], 5)
    part.done((x, y, 0))


def chair(c, p, name, x, y, rz):
    part = bw.Part(c, name, collide=1)
    wal = metres(0.8)
    ubox(part, -0.22, 0.22, -0.21, 0.21, 0.41, 0.44, p["walnut"], wal)
    ubox(part, -0.21, 0.21, -0.2, 0.2, 0.44, 0.5, p["leather"], metres(0.5))
    for sx, sy in ((-0.18, -0.165), (0.18, -0.165), (-0.18, 0.165), (0.18, 0.165)):
        ubox(part, sx - 0.022, sx + 0.022, sy - 0.022, sy + 0.022, 0, 0.41, p["walnut"], wal)
    for sx in (-0.18, 0.18):
        ubox(part, sx - 0.022, sx + 0.022, -0.215, -0.17, 0.44, 0.88, p["walnut"], wal)
    ubox(part, -0.21, 0.21, -0.215, -0.175, 0.74, 0.88, p["walnut"], wal)
    ubox(part, -0.2, 0.2, -0.205, -0.185, 0.56, 0.6, p["walnut"], wal)
    part.done((x, y, 0), rz)


def candle(c, p, m, name, x, y, z):
    """a candle in an amber glass jar"""
    part = bw.Part(c, name)
    part.lathe(x, y, z, [(0.042, 0), (0.048, 0.02), (0.05, 0.085), (0.046, 0.09)], 8, p["glass_amber"])
    part.lathe(x, y, z + 0.06, [(0.035, 0), (0.035, 0.012)], 8, p["wax"])
    part.lathe(x, y, z + 0.072, [(0.016, 0), (0.021, 0.025), (0.003, 0.075)], 5, m["flame"])
    part.done()
    bw.empty(c, "Light_" + name, (x, y, z + 0.55), light="candle")


def rect_table(c, p, m, key, x, y):
    table = bw.Part(c, "Table_" + key, collide=1)
    ubox(table, -0.85, 0.85, -0.475, 0.475, 0.72, 0.79, p["oak"], metres(1.2))
    for sx in (-0.62, 0.62):
        for sy in (-0.33, 0.33):
            rod(table, (sx, sy, 0.72), (sx, sy * 1.12, 0.0), 0.022, p["black"], 6)
        ubox(table, sx - 0.02, sx + 0.02, -0.4, 0.4, 0.66, 0.72, p["black"], metres(0.6))
        ubox(table, sx - 0.02, sx + 0.02, -0.4, 0.4, 0.0, 0.03, p["black"], metres(0.6))
    ubox(table, -0.62, 0.62, -0.018, 0.018, 0.2, 0.236, p["black"], metres(0.6))
    table.done((x, y, 0))
    chair(c, p, f"Chair_{key}_N", x - 0.35, y + 0.82, math.pi)
    chair(c, p, f"Chair_{key}_S", x + 0.35, y - 0.82, 0)
    candle(c, p, m, f"Candle_{key}", x, y, 0.79)


def build_seating(c, p, m):
    rect_table(c, p, m, "A", -2.8, 2.2)
    rect_table(c, p, m, "B", -1.8, -2.6)
    round_table = bw.Part(c, "Table_C", collide=1)
    round_table.lathe(0, 0, 0.72, [(0.72, 0), (0.72, 0.07)], 24, p["walnut"], p["oak"], tile=0.8)
    round_table.lathe(0, 0, 0, [(0.34, 0), (0.33, 0.03), (0.1, 0.07), (0.055, 0.12), (0.05, 0.66), (0.16, 0.7),
                                (0.16, 0.72)], 10, p["black"])
    round_table.done((3.0, -1.4, 0))
    candle(c, p, m, "Candle_C", 3.0, -1.4, 0.79)
    stool(c, p, "Stool_C1", 3.0, -2.45)
    stool(c, p, "Stool_C2", 4.0, -0.85)
    stool(c, p, "Stool_C3", 2.0, -0.85)
    for i, x in enumerate((2.3, 3.2, 4.1, 5.0)):
        stool(c, p, f"Stool_Bar{i}", x, 2.1)


def build_bar(c, p, m):
    """The bar (its top where the old one's was, 1.1 m up, the same footprint) and the back bar."""
    Part = bw.Part
    oak, wal, blk = metres(1.2), metres(1.0), metres(0.6)
    bar = Part(c, "BarCounter", collide=1)
    ubox(bar, 0.825, 5.575, 2.47, 3.33, 1.02, 1.1, p["oak"], oak)
    ubox(bar, 0.9, 5.5, 2.62, 3.28, 0.08, 1.02, p["walnut"], wal)
    ubox(bar, 0.9, 5.5, 2.6, 2.63, 0.1, 1.0, p["fluted"], metres(0.5))
    for x0, x1 in ((0.87, 0.9), (5.5, 5.53)):
        ubox(bar, x0, x1, 2.6, 3.3, 0.1, 1.0, p["fluted"], metres(0.5))
    ubox(bar, 0.92, 5.48, 2.64, 3.26, 0, 0.1, p["black"], blk)
    ubox(bar, 0.95, 5.45, 2.53, 2.56, 1.005, 1.02, p["led"], blk)
    # The brass foot rail on standoffs.
    rod(bar, (1.0, 2.51, 0.2), (5.4, 2.51, 0.2), 0.021, p["brass"], 8)
    for x in (1.1, 2.2, 3.3, 4.4, 5.3):
        ubox(bar, x - 0.015, x + 0.015, 2.51, 2.6, 0.19, 0.21, p["brass"], blk)
    bar.done()

    # The till and card reader at the east end, on the staff side.
    till = Part(c, "Bar_Till", noshadow=1)
    ubox(till, 5.28, 5.5, 3.06, 3.28, 1.1, 1.15, p["black"], blk)
    ubox(till, 5.37, 5.41, 3.2, 3.24, 1.15, 1.26, p["black"], blk)
    ubox(till, 5.26, 5.52, 3.17, 3.2, 1.24, 1.42, p["black"], blk)
    ubox(till, 5.275, 5.505, 3.2, 3.204, 1.255, 1.405, p["screen"], blk)
    ubox(till, 5.04, 5.13, 3.1, 3.24, 1.1, 1.125, p["black"], blk)
    ubox(till, 5.055, 5.115, 3.13, 3.2, 1.125, 1.128, p["screen"], blk)
    till.done()

    # A brass bar lamp with a glowing shade (the top-down view's light over the bar; the pendants are close-view only).
    lamp = Part(c, "BarLantern")
    lamp.lathe(1.62, 3.1, 1.1, [(0.07, 0), (0.07, 0.015), (0.02, 0.03)], 8, p["brass"])
    rod(lamp, (1.62, 3.1, 1.12), (1.62, 3.1, 1.38), 0.01, p["brass"], 6)
    lamp.lathe(1.62, 3.1, 1.32, [(0.12, 0), (0.1, 0.06), (0.06, 0.14), (0.001, 0.15)], 10, p["shade_in"])
    lamp.done()
    bw.empty(c, "Light_Bar", (1.5, 2.45, 1.9), light="pendant")

    # The back bar: cupboards and two lit bottle fridges, a counter, glass shelves glowing from behind, a cornice.
    back = Part(c, "BackShelf", collide=1)
    ubox(back, 0.6, 6.2, 4.39, 5.01, 0.9, 0.96, p["oak"], oak)
    ubox(back, 0.7, 6.1, 4.43, 4.97, 0.08, 0.9, p["walnut"], wal)
    ubox(back, 0.72, 6.08, 4.46, 4.95, 0, 0.08, p["black"], blk)
    for x0, x1 in ((1.0, 2.3), (4.5, 5.8)):
        ubox(back, x0, x1, 4.424, 4.43, 0.14, 0.84, p["fridge"], fitted(x0, x1, 4.424, 4.43, 0.14, 0.84))
        for fx0, fx1, fz0, fz1 in ((x0 - 0.04, x0, 0.1, 0.88), (x1, x1 + 0.04, 0.1, 0.88), (x0, x1, 0.1, 0.14),
                                   (x0, x1, 0.84, 0.88), ((x0 + x1) / 2 - 0.02, (x0 + x1) / 2 + 0.02, 0.14, 0.84)):
            ubox(back, fx0, fx1, 4.415, 4.43, fz0, fz1, p["black"], blk)
        for hx in ((x0 + x1) / 2 - 0.08, (x0 + x1) / 2 + 0.06):
            ubox(back, hx, hx + 0.02, 4.395, 4.415, 0.45, 0.7, p["steel"], blk)
    for x in (2.6, 3.4, 4.2):
        ubox(back, x - 0.004, x + 0.004, 4.426, 4.43, 0.12, 0.86, p["black"], blk)
    for x in (2.75, 3.25, 3.55, 4.05):
        ubox(back, x - 0.01, x + 0.01, 4.415, 4.43, 0.7, 0.76, p["brass"], blk)
    for z0, z1 in ((0.96, 1.55), (1.61, 2.2), (2.26, 2.7)):
        ubox(back, 0.78, 6.02, 4.935, 4.95, z0, z1, p["backlight"], fitted(0.78, 6.02, 4.935, 4.95, z0, z1))
    for z in (1.55, 2.2):
        ubox(back, 0.75, 6.05, 4.6, 4.95, z, z + 0.06, p["oak"], oak)
        ubox(back, 0.78, 6.02, 4.6, 4.62, z - 0.015, z, p["led"], blk)
    for x in (0.75, 3.4, 6.05):
        ubox(back, x - 0.03, x + 0.03, 4.6, 4.95, 0.96, 2.76, p["black"], blk)
    ubox(back, 0.66, 6.14, 4.55, 4.96, 2.7, 2.8, p["walnut"], wal)
    back.done()

    # Lettering along the cornice, in brass.
    sign = Part(c, "BackBar_Sign", noshadow=1)
    text_into(sign, "ALES  ·  CIDER  ·  WINE  ·  SPIRITS", 0.075, facing(3.4, 4.545, 2.725, "-y"), p["brass"], 0.004)
    sign.done()

    # Bottles: on the counter either side of the glasses, and along both shelves; wine, spirits, gin, liqueurs.
    bottles = Part(c, "Bottles", noshadow=1)
    shapes = {
        "wine": ([(0.036, 0), (0.037, 0.2), (0.03, 0.235), (0.012, 0.26), (0.012, 0.33), (0.013, 0.335)], 8),
        "spirit": ([(0.045, 0), (0.046, 0.18), (0.03, 0.2), (0.014, 0.215), (0.014, 0.27), (0.016, 0.275)], 4),
        "gin": ([(0.042, 0), (0.044, 0.17), (0.036, 0.19), (0.015, 0.2), (0.015, 0.24), (0.018, 0.245)], 6),
        "squat": ([(0.05, 0), (0.055, 0.09), (0.045, 0.13), (0.013, 0.15), (0.013, 0.19), (0.015, 0.195)], 8),
    }
    kinds = list(shapes)
    colours = ["glass_green", "glass_amber", "glass_clear", "glass_blue", "glass_wine", "glass_smoke"]
    rng = bw.rng
    rows = [(0.96, [(1.0, 2.35), (4.0, 5.9)]), (1.61, [(0.95, 5.95)]), (2.26, [(0.95, 5.95)])]
    for z, spans in rows:
        for a, b in spans:
            x = a
            while x < b:
                if 3.33 < x < 3.47:
                    x += 0.15
                    continue
                kind = kinds[int(rng.integers(len(kinds)))]
                profile, segs = shapes[kind]
                y = 4.8 + float(rng.uniform(-0.05, 0.05))
                colour = colours[int(rng.integers(len(colours)))]
                bottles.lathe(x, y, z, profile, segs, p[colour])
                if rng.random() < 0.7:
                    r = profile[1][0] + 0.002
                    bottles.lathe(x, y, z + profile[1][1] * 0.35, [(r, 0), (r, profile[1][1] * 0.35)], segs, p["label"])
                x += 0.11 + float(rng.uniform(0.0, 0.06))
    bottles.done()

    # Pint glasses upturned on a mat on the back counter, and a wine glass or two.
    glasses = Part(c, "Bar_Glasses", noshadow=1)
    ubox(glasses, 2.55, 3.65, 4.55, 4.9, 0.96, 0.965, p["black"], blk)
    for gx in (2.64, 2.78, 2.92, 3.06, 3.2, 3.52):
        for gy in (4.63, 4.78):
            glasses.lathe(gx, gy, 0.965, [(0.042, 0), (0.044, 0.015), (0.034, 0.15), (0.001, 0.152)], 8, p["glass_clear"])
    glasses.done()


def build_fireplace(c, p, m):
    """A brick chimney breast with a black steel fire surround, a slate hearth and a chunky oak mantel. The same
    footprint as the old stone hearth; the fire in it is the old one."""
    y0 = 0.5
    fp = bw.Part(c, "Fireplace", collide=1)
    br, blk = metres(1.2), metres(0.6)
    ubox(fp, -7.0, -5.95, -0.8, -0.2, 0, 1.3, p["brick"], br)
    ubox(fp, -7.0, -5.95, 1.2, 1.8, 0, 1.3, p["brick"], br)
    ubox(fp, -7.0, -5.95, -0.8, 1.8, 1.3, 3.2, p["brick"], br)
    ubox(fp, -6.96, -6.9, -0.2, 1.2, 0, 1.3, p["black"], blk)
    ubox(fp, -6.9, -5.95, -0.2, -0.17, 0, 1.3, p["black"], blk)
    ubox(fp, -6.9, -5.95, 1.17, 1.2, 0, 1.3, p["black"], blk)
    ubox(fp, -6.9, -5.95, -0.2, 1.2, 1.26, 1.3, p["black"], blk)
    for y_0, y_1, z_0, z_1 in ((-0.3, -0.2, 0, 1.4), (1.2, 1.3, 0, 1.4), (-0.3, 1.3, 1.3, 1.4)):
        ubox(fp, -5.95, -5.92, y_0, y_1, z_0, z_1, p["black"], blk)
    ubox(fp, -6.9, -5.66, -0.45, 1.45, 0, 0.03, p["slate"], metres(1.0))
    ubox(fp, -6.0, -5.65, -0.95, 1.95, 1.5, 1.64, p["beam"], metres(2.0))
    fp.done()

    fire = bw.Part(c, "Fire")
    for offset, angle in ((-0.2, 0.25), (0.2, -0.3), (0.0, 1.35)):
        fire.box(-6.4, y0 + offset, 0.04, 0.8, 0.16, 0.15, m["bark"], rz=math.pi / 2 + angle)
    for dx, dy, r, tall in ((0, 0, 0.22, 0.75), (0.08, 0.28, 0.14, 0.5), (0.05, -0.27, 0.15, 0.55)):
        fire.lathe(-6.4 + dx, y0 + dy, 0.14, [(r, 0), (r * 1.1, tall * 0.3), (r * 0.5, tall * 0.7), (0.01, tall)], 5,
                   m["flame"])
    fire.done()
    bw.empty(c, "Light_Fire", (-5.45, y0, 0.9), light="fire")


def build_service(c, p, m):
    """The kegs (the barrel station), the bin and the sink (the wash tub), each with its old footprint."""
    Part = bw.Part
    blk, st = metres(0.6), metres(0.6)
    keg = [(0.16, 0), (0.18, 0.03), (0.18, 0.08), (0.172, 0.1), (0.18, 0.12), (0.18, 0.46), (0.172, 0.48),
           (0.18, 0.5), (0.18, 0.55), (0.16, 0.58)]
    for i, (x, y) in enumerate(((6.3, -4.3), (5.45, -4.35), (6.35, -3.45))):
        part = Part(c, f"Barrel_{i}", collide=1)
        ubox(part, -0.4, 0.4, -0.40 * math.sin(math.radians(72)), 0.40 * math.sin(math.radians(72)), 0, 0.06,
             p["black"], blk)
        for kx in (-0.19, 0.19):
            part.lathe(kx, 0, 0.06, keg, 12, p["kegsteel"], p["steel"])
            part.lathe(kx, 0, 0.64, [(0.045, 0), (0.045, 0.03), (0.03, 0.05)], 8, p["black"])
            part.lathe(kx, 0, 0.36, [(0.181, 0), (0.181, 0.07)], 12, p["handle_green" if i != 1 else "handle_red"])
        part.done((x, y, 0))

    # A stainless pedal bin with a black lid; its footprint is the old tub's (x 0.2 +/- 0.2615, y 4.45 +/- 0.275).
    bx, by, hx, hy = 0.2, 4.45, 0.26154, 0.275
    b = Part(c, "Bin", collide=1)
    ubox(b, bx - hx + 0.01, bx + hx - 0.01, by - hy + 0.025, by + hy - 0.01, 0.0, 0.04, p["black"], blk)
    ubox(b, bx - hx + 0.012, bx + hx - 0.012, by - hy + 0.03, by + hy - 0.012, 0.04, 0.6, p["steel"], st)
    ubox(b, bx - hx, bx + hx, by - hy + 0.02, by + hy, 0.6, 0.64, p["black"], blk)
    ubox(b, bx - 0.09, bx + 0.09, by - hy, by - hy + 0.03, 0.02, 0.05, p["black"], blk)
    b.done()

    # The sink unit where the cups and dishes are washed: a walnut cupboard, a steel top with a basin of soapy water,
    # and a mixer tap at the back. Its footprint is the old tub's (6.4, 2.2 +/- 0.345).
    sx, sy, s = 6.4, 2.2, 0.345
    sink = Part(c, "Wash_Tub", collide=1)
    bx0, bx1, by0, by1 = sx - 0.24, sx + 0.16, sy - 0.25, sy + 0.25
    ubox(sink, sx - s + 0.01, sx + s - 0.01, sy - s + 0.01, sy + s - 0.01, 0.08, 0.68, p["walnut"], metres(1.0))
    for x0, x1, y0, y1 in ((sx - s + 0.01, bx0, sy - s + 0.01, sy + s - 0.01), (bx1, sx + s - 0.01, sy - s + 0.01, sy + s - 0.01),
                           (bx0, bx1, sy - s + 0.01, by0), (bx0, bx1, by1, sy + s - 0.01)):
        ubox(sink, x0, x1, y0, y1, 0.68, 0.86, p["walnut"], metres(1.0))
    ubox(sink, sx - s + 0.04, sx + s - 0.04, sy - s + 0.04, sy + s - 0.04, 0, 0.08, p["black"], blk)
    ubox(sink, sx - s + 0.005, sx - s + 0.01, sy - 0.003, sy + 0.003, 0.1, 0.84, p["black"], blk)
    for dy in (-0.06, 0.04):
        ubox(sink, sx - s - 0.0, sx - s + 0.01, sy + dy, sy + dy + 0.02, 0.62, 0.64, p["brass"], blk)
    for x0, x1, y0, y1 in ((sx - s, bx0, sy - s, sy + s), (bx1, sx + s, sy - s, sy + s), (bx0, bx1, sy - s, by0),
                           (bx0, bx1, by1, sy + s)):
        ubox(sink, x0, x1, y0, y1, 0.86, 0.9, p["steel"], st)
    for x0, x1, y0, y1 in ((bx0, bx0 + 0.01, by0, by1), (bx1 - 0.01, bx1, by0, by1), (bx0, bx1, by0, by0 + 0.01),
                           (bx0, bx1, by1 - 0.01, by1)):
        ubox(sink, x0, x1, y0, y1, 0.7, 0.86, p["steel"], st)
    ubox(sink, bx0, bx1, by0, by1, 0.69, 0.7, p["steel"], st)
    ubox(sink, bx0 + 0.01, bx1 - 0.01, by0 + 0.01, by1 - 0.01, 0.8, 0.805, p["water"], st)
    for dx, dy, r in ((-0.1, 0.08, 0.07), (0.06, -0.1, 0.06), (0.02, 0.14, 0.05), (-0.04, -0.03, 0.04)):
        sink.lathe(sx - 0.04 + dx, sy + dy, 0.805, [(r, 0), (r * 0.8, 0.012)], 7, p["suds"])
    rod(sink, (sx + 0.27, sy, 0.9), (sx + 0.27, sy, 1.2), 0.016, p["steel"], 8)
    rod(sink, (sx + 0.27, sy, 1.2), (sx + 0.04, sy, 1.2), 0.014, p["steel"], 8)
    rod(sink, (sx + 0.04, sy, 1.2), (sx + 0.04, sy, 1.14), 0.014, p["steel"], 8)
    rod(sink, (sx + 0.27, sy, 1.02), (sx + 0.27, sy + 0.09, 1.04), 0.008, p["steel"], 6)
    sink.done()


def build_dressing(c, p, m):
    """What carries no gameplay: the neon sign, the menu board, posters, a clock, speakers, coat hooks, plants."""
    Part = bw.Part
    blk, wal = metres(0.6), metres(1.0)
    # The glowing sign over the front door: "Last Call" in pink neon on a dark acrylic board.
    neon = Part(c, "Neon_Sign", noshadow=1)
    ubox(neon, -2.25, -0.75, D - LINING - 0.02, D - LINING, 2.44, 2.86, p["black"], blk)
    text_into(neon, "Last Call", 0.3, facing(-1.5, D - LINING - 0.022, 2.6, "-y"), p["neon"], 0.012)
    neon.done()

    # The menu board on the east wall, over the sink: chalk on a dark board in an oak frame.
    menu = Part(c, "Menu_Board", noshadow=1)
    x0, x1 = W - LINING - 0.03, W - LINING
    ubox(menu, x0, x1, 1.0, 2.4, 1.45, 2.45, p["chalk"], fitted(x0, x1, 1.0, 2.4, 1.45, 2.45))
    for y0, y1, z0, z1 in ((0.95, 1.0, 1.4, 2.5), (2.4, 2.45, 1.4, 2.5), (1.0, 2.4, 1.4, 1.45), (1.0, 2.4, 2.45, 2.5)):
        ubox(menu, x0 - 0.015, x1, y0, y1, z0, z1, p["oak"], metres(1.2))
    lines = [("MENU", 0.13, 2.3), ("Soup of the day", 0.075, 2.12), ("Fresh bread", 0.075, 1.98),
             ("Ales on tap", 0.075, 1.84), ("House cider", 0.075, 1.7), ("Mulled wine", 0.075, 1.56)]
    for text, size, z in lines:
        text_into(menu, text, size, facing(x0 - 0.001, 1.7, z, "-x"), p["chalkline"], 0.0015)
    menu.done()

    # Framed posters: one on the west wall by the stair hall's door, two on the east wall south of the bedroom door.
    posters = Part(c, "Posters", noshadow=1)
    for name, axis, at, centre in (("castle", "+x", -W, 2.47), ("pint", "-x", W - LINING, -1.45),
                                   ("hops", "-x", W - LINING, -2.35)):
        sign = 1 if axis == "+x" else -1
        fx0, fx1 = sorted((at, at + sign * 0.03))
        y0, y1, z0, z1 = centre - 0.3, centre + 0.3, 1.3, 2.1
        ubox(posters, fx0, fx1, y0 - 0.03, y1 + 0.03, z0 - 0.03, z1 + 0.03, p["black"], blk)
        px0, px1 = sorted((at + sign * 0.03, at + sign * 0.032))
        ubox(posters, px0, px1, y0, y1, z0, z1, p["poster_" + name], fitted(px0, px1, y0, y1, z0, z1))
    posters.done()

    # Speakers high in the north corners, angled to the room.
    speakers = Part(c, "Speakers", noshadow=1)
    for x, rz in ((-W + 0.25, -math.pi / 4), (W - 0.25, math.pi / 4)):
        speakers.box(x, D - 0.25, 2.42, 0.17, 0.16, 0.26, p["black"], rz=rz, fit=True)
        rod(speakers, (x, D - 0.25, 2.55), (x + (0.2 if x > 0 else -0.2), D - LINING, 2.62), 0.012, p["black"], 5)
    speakers.done()

    # Coat hooks by the front door: a walnut rail with brass hooks.
    hooks = Part(c, "Coat_Hooks", noshadow=1)
    ubox(hooks, -3.85, -3.2, D - LINING - 0.025, D - LINING, 1.72, 1.82, p["walnut"], wal)
    for x in (-3.75, -3.6, -3.45, -3.3):
        rod(hooks, (x, D - LINING - 0.025, 1.77), (x, D - LINING - 0.09, 1.79), 0.008, p["brass"], 5)
    hooks.done()

    # From the owner's home kit: the wall clock, a round mirror over the mantel, and potted plants.
    place(kit_piece("kit_home", "Wall clock", "Kit_Clock", c), (-6.2, D - LINING - 0.01, 2.3), 0.0, 0.9)
    place(kit_piece("kit_home", "Round mirror (wall)", "Kit_Mirror", c), (-5.95, 0.5, 2.0), math.pi / 2, 1.0)
    place(kit_piece("kit_home", "Potted plant (big leaves)", "Kit_Plant_Bar", c), (0.78, 4.72, 0.96), 0.4, 0.5)
    place(kit_piece("kit_home", "Potted plant (big leaves)", "Kit_Plant_Sill", c), (-4.85, D - 0.08, 0.95), 1.1, 0.3)
    place(kit_piece("kit_home", "Potted plant (big leaves)", "Kit_Plant_Sill2", c), (-4.3, D - 0.08, 0.95), 2.3, 0.26)


# The pub's pictures and colours only the game's code uses (the bakery's dome; the bedroom, bathroom, stair hall and
# upstairs, furnishings.ts and upstairspieces.ts), kept in world.glb by the keeper.
KEPT_PUB = ("mosaic", "wall_bed", "tile_wall", "tile_floor", "duvet", "knit", "velvet", "sheer", "frosted", "runner",
            "rug_soft", "paint_green", "paint_white", "porcelain", "linen", "cardboard", "tape", "towel_sage",
            "towel_white", "mirror", "pillow_rust", "shade", "velvet_red", "glass_pane", "oak", "walnut", "beam",
            "black", "brass", "steel", "ceiling", "slate", "leather", "rug", "glass_amber", "wax", "bulb",
            "poster_castle", "poster_hops", "poster_pint")

# Pieces of the owner's home kit (D:/planet) for the rooms built in code: exported whole, far under the floor, and
# fitted into place by furnishings.ts (kitPiece), which takes them out of the room first.
TEMPLATES = (("Wardrobe", "Tpl_Wardrobe"), ("Nightstand + lamp", "Tpl_Nightstand"), ("Bathtub (+ rubber duck)", "Tpl_Bathtub"),
             ("Toilet", "Tpl_Toilet"), ("Round mirror (wall)", "Tpl_Mirror"), ("Floor lamp", "Tpl_FloorLamp"),
             ("Potted plant (big leaves)", "Tpl_Plant"))


def build_templates(c):
    for asset, name in TEMPLATES:
        obj = place(kit_piece("kit_home", asset, name, c), (0.0, 0.0, -60.0))
        # The kit's lamp glow, as glowing (kit_piece makes every colour plain).
        for mat in obj.data.materials:
            if mat and "lampglow" in mat.name:
                bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
                bsdf.inputs["Emission Color"].default_value = bsdf.inputs["Base Color"].default_value
                bsdf.inputs["Emission Strength"].default_value = 1.0


def keeper(c, m, extra=()):
    """A hidden triangle under the floor for every old material, so the rest of the tavern can still borrow it, and
    for the pub's own that only the game's code uses (the bakery's mosaic dome, the rest of her building)."""
    part = bw.Part(c, "Keeper")
    for i, mat in enumerate([*m.values(), *extra]):
        part.box(-6.5 + i * 0.05, 0.0, -0.15, 0.01, 0.01, 0.01, mat, fit=True)
    part.done()


# ------------------------------------------------------------------ props
def build_props(c, mats, p):
    bw.build_props(c, mats)
    for name in ("Station_Tap", "Station_Pot", "Item_Cask", "Station_Bread"):
        obj = bpy.data.objects.get(name)
        if obj:
            bpy.data.objects.remove(obj, do_unlink=True)
    Part = bw.Part
    blk = metres(0.6)

    # The beer taps: a brass T-bar tower with three taps, their handles in the house colours, over a drip tray.
    tap = Part(c, "Station_Tap")
    ubox(tap, 0.86, 1.34, 2.62, 2.78, 1.1, 1.125, p["steel"], blk)
    tap.lathe(1.1, 2.9, 1.1, [(0.075, 0), (0.07, 0.02), (0.045, 0.04), (0.042, 0.38)], 10, p["brass"])
    rod(tap, (0.88, 2.9, 1.48), (1.32, 2.9, 1.48), 0.036, p["brass"], 10)
    for x, handle in ((0.94, "handle_green"), (1.1, "handle_cream"), (1.26, "handle_red")):
        rod(tap, (x, 2.88, 1.47), (x, 2.79, 1.47), 0.014, p["brass"], 6)
        rod(tap, (x, 2.79, 1.475), (x, 2.79, 1.41), 0.01, p["brass"], 6)
        tap.lathe(x, 2.81, 1.485, [(0.012, 0), (0.018, 0.04), (0.022, 0.15), (0.016, 0.18)], 6, p[handle])
    tap.done()

    # The stock pot of soup on a steel trivet in the fireplace: straight-sided stainless steel, open, so the soup
    # shows inside under the rim (Station_PotStew, as it was, fills it).
    pot = Part(c, "Station_Pot")
    pot.lathe(-6.0, 0.5, 0.22, [(0.27, 0), (0.285, 0.02), (0.285, 0.38), (0.3, 0.4), (0.3, 0.42), (0.268, 0.42),
                                (0.264, 0.07), (0.0, 0.06)], 12, p["kegsteel"], p["black"])
    for dx in (-0.3, 0.3):
        ubox(pot, -6.0 + dx - 0.035, -6.0 + dx + 0.035, 0.45, 0.55, 0.52, 0.55, p["black"], blk)
    ring = [(-6.0 + 0.24 * math.cos(a), 0.5 + 0.24 * math.sin(a), 0.21) for a in
            [i * 2 * math.pi / 8 for i in range(9)]]
    for q0, q1 in zip(ring, ring[1:]):
        rod(pot, q0, q1, 0.012, p["black"], 5)
    for i in range(3):
        a = i * 2 * math.pi / 3 + 0.5
        rod(pot, (-6.0 + 0.24 * math.cos(a), 0.5 + 0.24 * math.sin(a), 0.21),
            (-6.0 + 0.27 * math.cos(a), 0.5 + 0.27 * math.sin(a), 0.0), 0.014, p["black"], 5)
    pot.done()

    # The bread basket on the baker's table: a black wire basket of loaves.
    basket = Part(c, "Station_Bread")
    basket.lathe(-5.15, -4.3, 0.8, [(0.19, 0), (0.2, 0.01), (0.27, 0.12), (0.28, 0.13)], 10, p["black"], p["black"])
    for dx, dy in ((-0.1, 0.05), (0.1, 0.07), (0.0, -0.1)):
        basket.lathe(-5.15 + dx, -4.3 + dy, 0.85, [(0.07, 0), (0.1, 0.04), (0.06, 0.08), (0.012, 0.095)], 7,
                     mats["bread"])
    basket.done()

    # A cask now is a small stainless keg.
    cask = Part(c, "Item_Cask")
    cask.lathe(0, 0, 0, [(0.12, 0), (0.135, 0.02), (0.135, 0.06), (0.128, 0.07), (0.135, 0.08), (0.135, 0.22),
                         (0.128, 0.23), (0.135, 0.24), (0.135, 0.27), (0.11, 0.29)], 10, p["kegsteel"], p["steel"])
    cask.lathe(0, 0, 0.29, [(0.035, 0), (0.035, 0.025), (0.022, 0.04)], 8, p["black"])
    cask.done()


# ------------------------------------------------------------------ main
def main():
    # The old pictures are build_world's, made the same as ever (its random numbers seeded the same); they are only
    # wanted inside the GLB, so they are written to a scratch folder rather than over art/textures.
    bw.TEX_DIR = os.path.join(tempfile.gettempdir(), "tarven_old_textures")
    os.makedirs(bw.TEX_DIR, exist_ok=True)
    os.makedirs(OUT_DIR, exist_ok=True)
    scene = bw.reset_scene()
    world = bpy.data.collections.new("World")
    scene.collection.children.link(world)

    mats = bw.make_materials()
    p = pub_materials()
    build_shell(world, mats, p)
    build_ceiling(world, p)
    build_fireplace(world, p, mats)
    build_bar(world, p, mats)
    build_seating(world, p, mats)
    build_service(world, p, mats)
    build_dressing(world, p, mats)
    build_templates(world)
    keeper(world, mats, [p[k] for k in KEPT_PUB])
    bw.empty(world, "PlayerSpawn", (0.6, 0.2, 0))
    bw.export_collection(world, os.path.join(OUT_DIR, "world.glb"))

    for key, colour in (("foam", (0.88, 0.8, 0.6)), ("stew", (0.46, 0.24, 0.1)), ("bread", (0.74, 0.48, 0.2))):
        mats[key] = bw.material("T_" + key, bw.tex_flat("T_" + key, colour))
    props = bpy.data.collections.new("Props")
    scene.collection.children.link(props)
    build_props(props, mats, p)
    bw.export_collection(props, os.path.join(OUT_DIR, "props.glb"))


if __name__ == "__main__":
    main()

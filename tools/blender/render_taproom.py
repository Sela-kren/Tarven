"""
Renders the taproom from her eye level, to check a restyle by looking (2026-12-04, modern pub).

Loads world.glb and props.glb as the game does, then stands in for the parts of the room the game builds in code
(the front doorway cut through Wall_N, the plan's west and south walls, the bedroom wall, the ceiling of the close
views, and the bakery corner), so the picture is the room as she sees it in third/first person. Lit like the game
in the evening: a dim ambient plus the room's own lights (each empty with a "light" extra, by its style).

    D:/blender/blender.exe -b --factory-startup --python tools/blender/render_taproom.py -- \
        --world public/models/world.glb --props public/models/props.glb --out <folder> --tag after [--mode after]

--mode before: the stand-ins use the old stone, planks and wooden tubs. --mode after: the plan's walls use the pub
wall (TP_wall, mapped as houseview.ts maps it) and the bin and wash tub come from world.glb.
Writes <tag>_door.png, <tag>_bar.png, <tag>_table.png, <tag>_corner.png and <tag>_topdown.png into --out.
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
opts = {argv[i].lstrip("-"): argv[i + 1] for i in range(0, len(argv) - 1, 2)}
WORLD = opts.get("world", "public/models/world.glb")
PROPS = opts.get("props", "public/models/props.glb")
OUT = opts.get("out", ".")
TAG = opts.get("tag", "shot")
MODE = opts.get("mode", "after")
ONLY = opts.get("only")
WALL_TILE = 1 / 3.2  # houseview.ts: the pub wall's picture covers the wall's whole height

# Light styles (world.ts LIGHT_STYLES), as Blender point lights: colour, watts.
LIGHTS = {
    "fire": ((1.0, 0.48, 0.16), 260), "lantern": ((1.0, 0.69, 0.38), 110), "candle": ((1.0, 0.71, 0.42), 14),
    "oven": ((1.0, 0.54, 0.23), 30), "pendant": ((1.0, 0.76, 0.5), 140),
}

# Eye-level views, Blender coordinates (x east, y north = -game z, z up): camera, target, horizontal field of view.
VIEWS = {
    "door": ((-1.5, 4.5, 1.55), (1.2, -2.0, 1.0), 78),
    "bar": ((3.6, 3.85, 1.55), (-2.5, -2.0, 0.9), 78),
    "table": ((-2.7, -3.9, 1.45), (3.2, 3.6, 1.25), 72),
    "corner": ((-5.2, -4.55, 1.7), (3.5, 3.6, 1.0), 86),
    "topdown": ((0.6, -10.2, 10.8), (0.6, -0.2, 0.8), 52),
    # Close looks at single pieces (only with --only).
    "tableA": ((-1.4, 0.9, 1.35), (-2.8, 2.2, 0.55), 60),
    "sink": ((4.7, 1.0, 1.55), (6.4, 2.2, 0.9), 60),
    "kegs": ((4.3, -2.3, 1.6), (6.0, -4.0, 0.35), 60),
    "fire": ((-3.7, 0.1, 1.45), (-6.2, 0.5, 1.05), 62),
    "backbar": ((3.4, 1.2, 1.55), (3.4, 4.8, 1.45), 70),
    "doorway": ((1.2, 1.5, 1.6), (-1.5, 5.0, 1.6), 70),
}
DETAIL = {"tableA", "sink", "kegs", "fire", "backbar", "doorway"}


def clear():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)


def load(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(path))
    return [o for o in bpy.data.objects if o not in before]


def solid(name):
    m = bpy.data.materials.get(name)
    if m is None:
        raise SystemExit(f"render_taproom: no material {name}")
    return m


def box(name, x0, x1, y0, y1, z0, z1, mat, uv="tile", tile=0.5):
    """A box from corner to corner. uv "tile": the game's old stone mapping; "wall": houseview's pub wall mapping."""
    bm = bmesh.new()
    layer = bm.loops.layers.uv.new("UVMap")
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((x0 + (v.co.x + 0.5) * (x1 - x0), y0 + (v.co.y + 0.5) * (y1 - y0), z0 + (v.co.z + 0.5) * (z1 - z0)))
    for f in bm.faces:
        f.normal_update()
        nx, ny, nz = (abs(a) for a in f.normal)
        for loop in f.loops:
            x, y, z = loop.vert.co
            if nz >= nx and nz >= ny:
                u, v = x * tile, y * tile
            elif nx >= ny:
                u, v = -y * tile, z * tile
            else:
                u, v = x * tile, z * tile
            if uv == "wall":
                v = 1 - v
            loop[layer].uv = (u, v)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def cylinder(name, x, y, r, z0, z1, mat, segs=12):
    bpy.ops.mesh.primitive_cylinder_add(vertices=segs, radius=r, depth=z1 - z0, location=(x, y, (z0 + z1) / 2))
    o = bpy.context.active_object
    o.name = name
    o.data.materials.append(mat)
    return o


def stand_ins():
    after = MODE == "after"
    stone = solid("T_stone")
    wall = solid("TP_wall") if after else stone
    wall_uv = ("wall", WALL_TILE) if after else ("tile", 0.5)
    for name in ("Wall_S", "Wall_W", "Wall_E"):
        o = bpy.data.objects.get(name)
        if o:
            bpy.data.objects.remove(o, do_unlink=True)
    for o in list(bpy.data.objects):
        if o.name.startswith(("Crate_", "Plate_", "Mug_")):
            bpy.data.objects.remove(o, do_unlink=True)
    # The front doorway (threshold.ts openFrontDoorway): Wall_N in two pieces and a lintel.
    north = bpy.data.objects.get("Wall_N")
    if north:
        mat = north.data.materials[0]
        bpy.data.objects.remove(north, do_unlink=True)
        # West of the door, round the window's hole (threshold.ts FRONT_WINDOW): the glass shows what's behind.
        box("Wall_N_West", -7.4, -5.2, 5.0, 5.4, 0, 3.2, mat)
        box("Wall_N_Sill", -5.2, -4.0, 5.0, 5.4, 0, 1.0, mat)
        box("Wall_N_Head", -5.2, -4.0, 5.0, 5.4, 2.5, 3.2, mat)
        box("Wall_N_Pier", -4.0, -2.15, 5.0, 5.4, 0, 3.2, mat)
        box("Wall_N_East", -0.85, 7.4, 5.0, 5.4, 0, 3.2, mat)
        box("Front_Lintel", -2.15, -0.85, 5.0, 5.4, 2.25, 3.2, mat)
    # The plan's walls (house.ts outerWalls, full height as the close views show them): west with the stair hall's
    # doorway, south, and the east wall south of the bedroom.
    u, t = wall_uv
    box("Plan_W_N", -7.4, -7.0, 4.0, 5.0, 0, 3.2, wall, u, t)
    box("Plan_W_S", -7.4, -7.0, -5.0, 3.0, 0, 3.2, wall, u, t)
    box("Plan_S", -7.4, 7.4, -5.4, -5.0, 0, 3.2, wall, u, t)
    box("Plan_E", 7.0, 7.4, -5.0, -3.0, 0, 3.2, wall, u, t)
    # The bedroom wall (furnishings.ts addBedroom), stone, with its doorway and wooden posts.
    wood = solid("T_wood")
    box("Wall_E_North", 7.0, 7.4, 0.6, 5.0, 0, 3.2, stone)
    box("Wall_E_South", 7.0, 7.4, -3.0, -0.6, 0, 3.2, stone)
    box("Doorway", 7.0, 7.4, -0.6, 0.6, 2.3, 3.2, stone)
    box("Doorway_P1", 6.95, 7.45, 0.6, 0.72, 0, 2.3, wood)
    box("Doorway_P2", 6.95, 7.45, -0.72, -0.6, 0, 2.3, wood)
    box("Doorway_L", 6.95, 7.45, -0.72, 0.72, 2.3, 2.44, wood)
    # The close views' ceiling (closeview.ts): planks, and beams across every 2.4 m.
    box("Ceiling", -11.4, 11.4, -9.4, 9.4, 3.2, 3.32, solid("T_floor"))
    for y in (3.4, 1.0, -1.4, -3.8):
        box("Ceiling_Beam", -11.4, 11.4, y - 0.1, y + 0.1, 2.98, 3.2, wood)
    # The bakery corner (furnishings.ts addBakery), roughly: plinth, dome, flue, the baker's table and two sacks.
    brick = solid("TP_brick") if after else solid("T_hearth")
    dome = solid("TP_mosaic") if after else solid("T_hearth")
    table = solid("TP_steel") if after else solid("T_tabletop")
    flue = solid("TP_steel") if after else solid("T_hearth")
    box("Oven_Plinth", -7.0, -5.85, -4.95, -3.1, 0, 0.8, brick)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=0.56, location=(-6.42, -4.03, 0.8))
    d = bpy.context.active_object
    d.scale.z = 1.1
    d.data.materials.append(dome)
    if after:
        cylinder("Oven_Flue", -6.75, -4.03, 0.14, 1.2, 3.2, flue)
    else:
        box("Oven_Flue", -6.98, -6.6, -4.23, -3.83, 1.2, 3.2, flue)
    box("Baker_Top", -5.7, -4.4, -4.75, -3.95, 0.74, 0.8, table)
    for x, y in ((-5.66, -3.99), (-4.52, -3.99), (-5.66, -4.63), (-4.52, -4.63)):
        box("Baker_Leg", x, x + 0.08, y - 0.08, y, 0, 0.74, table)
    burlap = bpy.data.materials.new("burlap")
    burlap.diffuse_color = (0.66, 0.54, 0.36, 1)
    for x, y, h in ((-6.66, -2.42, 0.7), (-6.2, -2.32, 0.57)):
        cylinder("Sack", x, y, 0.24, 0, h, burlap, 8)
    if not after:
        iron = solid("T_iron")
        cylinder("Bin", 0.2, 4.45, 0.26, 0, 0.6, wood, 10)
        cylinder("Bin_Band", 0.2, 4.45, 0.275, 0.53, 0.59, iron, 10)
        cylinder("Wash_Tub", 6.4, 2.2, 0.33, 0, 0.55, wood, 12)
        cylinder("Wash_Band", 6.4, 2.2, 0.345, 0.47, 0.53, iron, 12)


def game_materials():
    """Lambert-like: no gloss. The old T_ pictures blocky, the painted TP_/TK_ ones smooth, as retro.ts draws them."""
    for m in bpy.data.materials:
        # Single-sided, as the game draws them (retro.ts: front faces only).
        m.use_backface_culling = True
        if not m.use_nodes:
            continue
        for n in m.node_tree.nodes:
            if n.type == "BSDF_PRINCIPLED":
                n.inputs["Roughness"].default_value = 1.0
                if "Specular IOR Level" in n.inputs:
                    n.inputs["Specular IOR Level"].default_value = 0.0
            if n.type == "TEX_IMAGE" and n.image:
                n.interpolation = "Linear" if n.image.name.startswith(("TP_", "TK_")) else "Closest"


def lights():
    for o in list(bpy.data.objects):
        style = o.get("light")
        if style is None:
            continue
        colour, watts = LIGHTS[str(style)]
        data = bpy.data.lights.new(f"L_{o.name}", "POINT")
        data.color = colour
        data.energy = watts
        data.shadow_soft_size = 0.08
        lamp = bpy.data.objects.new(f"L_{o.name}", data)
        bpy.context.scene.collection.objects.link(lamp)
        lamp.location = o.matrix_world.translation


def setup_render():
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x, scene.render.resolution_y = 1280, 720
    scene.view_settings.view_transform = "Standard"
    world = bpy.data.worlds.new("Evening")
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.2, 0.19, 0.22, 1)
    bg.inputs["Strength"].default_value = 1.0
    scene.world = world


def shoot(name, at, target, fov, hide):
    scene = bpy.context.scene
    cam_data = bpy.data.cameras.new(name)
    cam_data.angle = math.radians(fov)
    cam_data.clip_start = 0.1
    cam = bpy.data.objects.new(name, cam_data)
    scene.collection.objects.link(cam)
    cam.location = at
    cam.rotation_euler = (Vector(target) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam
    hidden = []
    for o in scene.objects:
        if any(o.name.startswith(h) for h in hide) or (o.parent and any(o.parent.name.startswith(h) for h in hide)):
            o.hide_render = True
            hidden.append(o)
    scene.render.filepath = os.path.join(os.path.abspath(OUT), f"{TAG}_{name}.png")
    bpy.ops.render.render(write_still=True)
    for o in hidden:
        o.hide_render = False
    print("render_taproom: wrote", scene.render.filepath)


def main():
    clear()
    load(WORLD)
    load(PROPS)
    for o in list(bpy.data.objects):
        if o.name.startswith("Item_") or o.name == "Cube":
            bpy.data.objects.remove(o, do_unlink=True)
    stand_ins()
    game_materials()
    lights()
    setup_render()
    os.makedirs(OUT, exist_ok=True)
    # The top-down view hides what only the close views show: the ceilings and the south wall's upper part.
    close_only = ("Ceiling", "Pub_Ceiling", "Plan_S")
    for name, (at, target, fov) in VIEWS.items():
        if (ONLY and name not in ONLY.split(",")) or (not ONLY and name in DETAIL):
            continue
        hide = close_only if name == "topdown" else ()
        if name == "topdown":
            south = bpy.data.objects.get("Plan_S")
            box("Plan_S_Sill", -7.4, 7.4, -5.4, -5.0, 0, 0.35, south.data.materials[0],
                "wall" if MODE == "after" else "tile", WALL_TILE if MODE == "after" else 0.5)
        shoot(name, at, target, fov, hide)


main()

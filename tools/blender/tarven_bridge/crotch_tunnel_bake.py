"""Bakes the starting shape of her vulva's and anus's Open keys from her tunnels (2026-12-05).

  D:/blender/blender.exe -b art/female_master.blend --python tools/blender/tarven_bridge/crotch_tunnel_bake.py -- <bake.json>

Since 2026-11-23 her vulva and anus have tunnels (the PENETRATION_PREVIEW text in the master): a tube into each, shaped
round a shaft by the master's Geometry Nodes modifiers "Penetrate vulva (tunnel)" and "Penetrate anus (tunnel)"
(PenetrateTunnel, its weights in the pen_* point attributes), with a shaft for each (Penetrator_Vulva, Penetrator_Anus)
in the PenetrationPreview collection. The game's own opening (vulva.ts, anus.ts) was written for the old pocket and cone
and doesn't fit them: the anus's disc no longer reads at all (its canal's rings are gone from its UVs), and the old bake
(tools/bridge/crotchbake.preview.ts) has no anus to take from. So the Open keys start from the tunnels themselves:

  each part's move = (the modifier with its shaft all the way in) - (the modifier with its shaft out), at her rest,
  halved, so the game's Open 1 is half the shaft's stretch and Open 2 (stretched) the whole of it.

Only the modifier being baked is on, and her Armature isn't, so the moves are in the mesh's own space as built: the
points sit where the GLB has them (the crotch keys find them by that). The master isn't changed or saved. The result is
in the face keys format crotch_keys_build.py reads (the GLB's Y-up), keyed Vulva_Open and Anus_Open.
"""
import base64
import json
import os
import sys

import bpy
import numpy as np

#: The modifier, its shaft's frame all the way in, and its frame out (the preview's animation, frames 1-170).
PARTS = {
    "Vulva_Open": ("Penetrate vulva (tunnel)", 70, 1),
    "Anus_Open": ("Penetrate anus (tunnel)", 70, 1),
}
#: Open 1 is this share of the shaft's stretch (Open 2 twice it).
SHARE = 0.5
#: Moves smaller than this (metres) are left out.
TINY = 1e-6


def _b64(array):
    return base64.b64encode(np.ascontiguousarray(array).tobytes()).decode("ascii")


def _yup(a):
    """Blender's Z-up to the GLB's Y-up: (x, z, -y)."""
    return np.stack([a[:, 0], a[:, 2], -a[:, 1]], axis=1).astype(np.float32)


def _evaluated(body, n):
    graph = bpy.context.evaluated_depsgraph_get()
    ev = body.evaluated_get(graph)
    mesh = ev.to_mesh()
    try:
        if len(mesh.vertices) != n:
            raise SystemExit(f"crotch_tunnel_bake: the modifier changed her point count ({len(mesh.vertices)} of {n})")
        co = np.empty(n * 3)
        mesh.vertices.foreach_get("co", co)
    finally:
        ev.to_mesh_clear()
    return co.reshape(-1, 3)


def bake(out_path):
    scene = bpy.context.scene
    body = bpy.data.objects["Female_Body"]
    n = len(body.data.vertices)
    rest = np.empty(n * 3)
    body.data.vertices.foreach_get("co", rest)
    rest = rest.reshape(-1, 3)
    shown = {m.name: m.show_viewport for m in body.modifiers}
    moves = {}
    try:
        for key, (name, deep, out) in PARTS.items():
            if name not in body.modifiers:
                print(f"crotch_tunnel_bake: no modifier {name!r}, {key} left out")
                continue
            for m in body.modifiers:
                m.show_viewport = m.name == name
            scene.frame_set(out)
            at_rest = _evaluated(body, n)
            scene.frame_set(deep)
            stretched = _evaluated(body, n)
            moves[key] = (stretched - at_rest) * SHARE
    finally:
        for m in body.modifiers:
            m.show_viewport = shown[m.name]
    moved = np.zeros(n, bool)
    for d in moves.values():
        moved |= np.abs(d).max(axis=1) > TINY
    points = np.nonzero(moved)[0]
    keys = {}
    for key, d in moves.items():
        mine = np.nonzero(np.abs(d[points]).max(axis=1) > TINY)[0]
        keys[key] = {"points": _b64(mine.astype(np.uint32)), "deltas": _b64(_yup(d[points[mine]]))}
        size = np.linalg.norm(d, axis=1)
        print(f"crotch_tunnel_bake: {key}: {len(mine)} points, largest {size.max() * 1000:.1f} mm at Open 1")
    data = {"version": 1, "source": "tunnels", "names": list(keys), "objects": {"Female_Body": {"rest": _b64(_yup(rest[points])), "keys": keys}}}
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(data, f)
    print("crotch_tunnel_bake:", out_path)


argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
if not argv:
    raise SystemExit("usage: crotch_tunnel_bake.py -- <bake.json>")
bake(os.path.abspath(argv[0]))

"""Makes her legwear (the T_hose bands of every outfit) again as clean quads on her own skin (tools/blender/
leggings_rebuild.py). Run it after her body's weights change shape round her hips (hip_rig.py) or her skin is sculpted.

  D:/blender/blender.exe -b art/female_master.blend --python tools/blender/tarven_bridge/leggings_rebuild.py -- [--only Female_ClothTee,...] [out.blend]

With no out.blend it backs the master up to ref/_sculpt_backups and saves over it.
"""
import json
import os
import shutil
import sys
import time

import bpy

HERE = os.path.dirname(os.path.realpath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import leggings_rebuild  # noqa: E402
import core  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
only = None
if "--only" in argv:
    only = set(argv[argv.index("--only") + 1].split(","))
rest = [a for i, a in enumerate(argv) if not a.startswith("--") and (i == 0 or argv[i - 1] != "--only")]
out = rest[0] if rest else None

coll = bpy.data.collections[core.MASTER_COLLECTION]
body = coll.all_objects["Female_Body"]
objects = list(coll.all_objects)
garments = [o for o in objects if o.type == "MESH" and o.name.startswith("Female_Cloth") and "_CumOn" not in o.name
            and any(m and m.name.startswith("T_hose") for m in o.data.materials) and (only is None or o.name in only)]
for g in garments:
    t = time.time()
    rep = leggings_rebuild.build(body, g, objects)
    print("leggings_rebuild:", g.name, json.dumps(rep), f"{time.time() - t:.0f}s", flush=True)

if out is None:
    master = bpy.data.filepath
    backups = os.path.join(core.repo_root(), "ref", "_sculpt_backups")
    os.makedirs(backups, exist_ok=True)
    backup = os.path.join(backups, f"female_master_{time.strftime('%Y%m%d_%H%M%S')}_before_leggings.blend")
    shutil.copy2(master, backup)
    print("backed up to", backup)
    out = master
core.save_blend(out)
print("saved", out)

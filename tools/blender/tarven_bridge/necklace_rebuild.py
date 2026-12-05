"""Makes her necklace (Female_JewelNecklace) again on her as she is (tools/blender/necklace.py, 2026-12-05): a fine chain
round the base of her neck dropping to a gem on her breastbone, off her skin, with her skin's weights. Run after
shoulder_rig.py (it lays the chain on the neck base the neck's weights use). Safe to run again.

  D:/blender/blender.exe -b art/female_master.blend --python tools/blender/tarven_bridge/necklace_rebuild.py -- [out.blend]

With no out.blend it backs the master up to ref/_sculpt_backups and saves over it.
"""
import os
import shutil
import sys
import time

import bpy

HERE = os.path.dirname(os.path.realpath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import core  # noqa: E402
import necklace  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
out = argv[0] if argv else None
coll = bpy.data.collections[core.MASTER_COLLECTION]
body = coll.all_objects["Female_Body"]
obj = coll.all_objects["Female_JewelNecklace"]
print("necklace points:", necklace.rebuild(obj, body))
if out is None:
    master = bpy.data.filepath
    backups = os.path.join(core.repo_root(), "ref", "_sculpt_backups")
    os.makedirs(backups, exist_ok=True)
    backup = os.path.join(backups, f"female_master_{time.strftime('%Y%m%d_%H%M%S')}_before_necklace.blend")
    shutil.copy2(master, backup)
    print("backed up to", backup)
    out = master
core.save_blend(out)
print("saved", out)

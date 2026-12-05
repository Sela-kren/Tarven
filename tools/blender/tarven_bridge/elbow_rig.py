"""Gives the master her elbow bend bones and the skin weights round them (tools/blender/elbow_bones.py), and shares them out to
everything she wears. Safe to run again: the bones are made again, her body's weights are kept unless --reweight
(merge_build runs elbow_bones.apply too, so they survive a merge).

  D:/blender/blender.exe -b art/female_master.blend --python tools/blender/tarven_bridge/elbow_rig.py -- [--reweight] [out.blend]

With no out.blend it backs the master up to ref/_sculpt_backups and saves over it (close it in Blender first, or
revert there afterwards without saving).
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
import elbow_bones  # noqa: E402
import core  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
flags = {a for a in argv if a.startswith("--")}
rest = [a for a in argv if not a.startswith("--")]
out = rest[0] if rest else None

coll = bpy.data.collections[core.MASTER_COLLECTION]
rig = next(o for o in coll.all_objects if o.type == "ARMATURE")
print("elbow_bones:", json.dumps(elbow_bones.apply(rig, list(coll.all_objects), reweight_body="--reweight" in flags)))

if out is None:
    master = bpy.data.filepath
    backups = os.path.join(core.repo_root(), "ref", "_sculpt_backups")
    os.makedirs(backups, exist_ok=True)
    backup = os.path.join(backups, f"female_master_{time.strftime('%Y%m%d_%H%M%S')}_before_elbow_rig.blend")
    shutil.copy2(master, backup)
    print("backed up to", backup)
    out = master
core.save_blend(out)
print("saved", out)

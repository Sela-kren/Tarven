"""Makes her underwear's patch (T_lingerie) and pubic patch (T_pubic) again from her skin as it is
(tools/blender/overlay_rebuild.py, 2026-12-05): her own skin's faces copied out by the patch's lift, with her skin's
weights and per-cup keys, the holes over her vulva and anus closed with a fine membrane, and build_world's UVs.

  D:/blender/blender.exe -b art/female_master.blend --python tools/blender/tarven_bridge/overlay_rebuild.py --
      [--only T_lingerie,T_pubic] [out.blend]

With no out.blend it backs the master up to art/_backup/female_master_preshards_<time>.blend and saves over it (close
it in Blender first, or revert there afterwards without saving). Safe to run again: it makes the same patches.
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
import core  # noqa: E402
import overlay_rebuild  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
only = ("T_lingerie", "T_pubic")
rest = []
i = 0
while i < len(argv):
    if argv[i] == "--only":
        only = tuple(argv[i + 1].split(","))
        i += 2
    else:
        rest.append(argv[i])
        i += 1
out = rest[0] if rest else None

coll = bpy.data.collections[core.MASTER_COLLECTION]
body = coll.all_objects["Female_Body"]
bw = core.build_world()
for which in only:
    print(f"overlay_rebuild {which}:", json.dumps(overlay_rebuild.rebuild(body, which, bw)))

if out is None:
    master = bpy.data.filepath
    backups = os.path.join(os.path.dirname(master), "_backup")
    os.makedirs(backups, exist_ok=True)
    backup = os.path.join(backups, f"female_master_preshards_{time.strftime('%Y%m%d_%H%M%S')}.blend")
    shutil.copy2(master, backup)
    print("backed up to", backup)
    out = master
core.save_blend(out)
print("saved", out)

"""Fits her clothes to her skin as it is now (tools/blender/cloth_fit.py, 2026-12-05): coarse pieces lying on her split
once, the crumples the old body left eased out, every corner, edge and face kept off her skin, and each point's bone
weights taken from the skin under it; the stains on each garment carried along. Her hair, shoes and jewellery are left
alone. Her underwear's and pubic hair's patches that faced into her are turned out first (cloth_fit.overlay_normals).
Merges do the same to the build's clothes (core.fit_clothes).

  D:/blender/blender.exe -b art/female_master.blend --python tools/blender/tarven_bridge/cloth_refit.py -- [--only A,B]
      [--steps split,relax,clear,weights] [out.blend]

  --only    just these outfits (the part of the name after "Female_Cloth"; "" is her tavern dress, Female_Cloth).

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
import cloth_fit  # noqa: E402
import core  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
opts, rest = {}, []
i = 0
while i < len(argv):
    if argv[i] in ("--only", "--steps"):
        opts[argv[i]] = argv[i + 1]
        i += 2
    else:
        rest.append(argv[i])
        i += 1
out = rest[0] if rest else None

coll = bpy.data.collections[core.MASTER_COLLECTION]
body = coll.all_objects["Female_Body"]
cloth = sorted((o for o in coll.all_objects if o.type == "MESH" and o.name.startswith("Female_Cloth")), key=lambda o: o.name)
if "--only" in opts:
    wanted = set(opts["--only"].split(","))
    cloth = [o for o in cloth if o.name[len("Female_Cloth"):] in wanted]
steps = tuple(opts.get("--steps", "split,relax,clear,weights").split(","))
# The patches drawn on her skin turned to face out of her first (cloth_fit.overlay_normals), so her clothes clear them;
# not once they're rebuilt from her skin (overlay_rebuild.py), which faces them out by construction.
if body.get("tarven_overlays_rebuilt"):
    print("overlay faces: rebuilt from her skin, left as they are")
else:
    print("overlay faces turned out:", cloth_fit.overlay_normals(body))
report = cloth_fit.fit(body, cloth, list(coll.all_objects), steps=steps)
print("cloth_refit:", json.dumps(report))

if out is None:
    master = bpy.data.filepath
    backups = os.path.join(core.repo_root(), "ref", "_sculpt_backups")
    os.makedirs(backups, exist_ok=True)
    backup = os.path.join(backups, f"female_master_{time.strftime('%Y%m%d_%H%M%S')}_before_cloth_refit.blend")
    shutil.copy2(master, backup)
    print("backed up to", backup)
    out = master
core.save_blend(out)
print("saved", out)

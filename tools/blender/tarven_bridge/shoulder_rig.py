"""Gives the master her collarbone bones and smooth neck, shoulder and armpit weights (tools/blender/shoulder_bones.py:
a Clavicle bone each side between Torso and UpperArm; Female_Head a smooth field over her neck; the arm's and the
bust's shares eased over her shoulders and armpits) and shares them out to everything she wears. Safe to run again
(merge_build runs shoulder_bones.apply too, so the bones survive a merge).

  D:/blender/blender.exe -b art/female_master.blend --python tools/blender/tarven_bridge/shoulder_rig.py -- [--find]
      [--reweight] [--arms] [out.blend]

  --find      reads her joints off her skin and keeps them on her body ("tarven_shoulder_joints").
  --reweight  works her skin's weights out again even if it has the clavicles' already.
  --arms      lays out only the arm's share of UpperArm + Torso round each shoulder again (shoulder_bones.reshare_arms,
              2026-12-05), keeping the rest of her weights. Done once (her body's tarven_arms_reshared): it refuses
              again without --force.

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
import shoulder_bones  # noqa: E402
import core  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
flags = {a for a in argv if a.startswith("--")}
rest = [a for a in argv if not a.startswith("--")]
out = rest[0] if rest else None

coll = bpy.data.collections[core.MASTER_COLLECTION]
rig = next(o for o in coll.all_objects if o.type == "ARMATURE")
body = coll.all_objects["Female_Body"]
if "--find" in flags or shoulder_bones.stored_joints(body) is None:
    joints = shoulder_bones.landmarks(rig, body)
    body[shoulder_bones.JOINTS_PROP] = json.dumps(joints)
    print("shoulder joints:", json.dumps(joints))
if "--arms" in flags:
    if body.get(shoulder_bones.RESHARED_PROP) and "--force" not in flags:
        raise SystemExit("her arms are reshared already (tarven_arms_reshared); --force to do it again on top")
    print("reshare_arms:", json.dumps(shoulder_bones.reshare_arms(body, "Female", shoulder_bones.stored_joints(body))))
print("shoulder_bones:", json.dumps(shoulder_bones.apply(rig, list(coll.all_objects), reweight_body="--reweight" in flags)))

if out is None:
    master = bpy.data.filepath
    backups = os.path.join(core.repo_root(), "ref", "_sculpt_backups")
    os.makedirs(backups, exist_ok=True)
    backup = os.path.join(backups, f"female_master_{time.strftime('%Y%m%d_%H%M%S')}_before_shoulder_rig.blend")
    shutil.copy2(master, backup)
    print("backed up to", backup)
    out = master
core.save_blend(out)
print("saved", out)

"""Gives the master her hand bones (tools/blender/hand_bones.py: a wrist, three joints in every finger and the thumb,
and two forearm twist bones on each arm) and shares her forearm-and-hand weight out to them on her skin and
everything she wears. Safe to run again (merge_build runs hand_bones.apply too, so the bones survive a merge).

  D:/blender/blender.exe -b art/female_master.blend --python tools/blender/tarven_bridge/hand_rig.py -- [--find]
      [--reshape] [--reweight] [out.blend]

  --find      reads her joints off her skin and the OLD hand bones' weights and keeps them on her body
              ("tarven_hand_joints"); only possible while she still has the old HandFingers/HandTips/HandThumb.
  --reshape   gives her forearms and hands their fuller shape (hand_bones.reshape; done once, 2026-12-05, which her
              body's "tarven_hand_reshaped" records: it refuses to do it again without --force).
  --reweight  shares her skin's weight out again even if it has the new bones' weights already.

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
import hand_bones  # noqa: E402
import core  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
flags = {a for a in argv if a.startswith("--")}
rest = [a for a in argv if not a.startswith("--")]
out = rest[0] if rest else None

coll = bpy.data.collections[core.MASTER_COLLECTION]
rig = next(o for o in coll.all_objects if o.type == "ARMATURE")
body = coll.all_objects["Female_Body"]
if "--find" in flags:
    joints = hand_bones.landmarks(rig, body)
    body[hand_bones.JOINTS_PROP] = json.dumps(joints)
    print("hand joints:", json.dumps(joints))
if "--reshape" in flags:
    # Once only: run again, it would reshape her again on top (--force to do it anyway).
    if body.get("tarven_hand_reshaped") and "--force" not in flags:
        raise SystemExit("her hands were reshaped already (tarven_hand_reshaped): add --force to do it again")
    print("reshape:", json.dumps(hand_bones.reshape(body, list(coll.all_objects), hand_bones.stored_joints(body))))
    body["tarven_hand_reshaped"] = time.strftime("%Y-%m-%d")
print("hand_bones:", json.dumps(hand_bones.apply(rig, list(coll.all_objects), reweight_body="--reweight" in flags)))

if out is None:
    master = bpy.data.filepath
    backups = os.path.join(core.repo_root(), "ref", "_sculpt_backups")
    os.makedirs(backups, exist_ok=True)
    backup = os.path.join(backups, f"female_master_{time.strftime('%Y%m%d_%H%M%S')}_before_hand_rig.blend")
    shutil.copy2(master, backup)
    print("backed up to", backup)
    out = master
core.save_blend(out)
print("saved", out)

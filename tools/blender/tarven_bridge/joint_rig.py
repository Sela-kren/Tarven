"""Gives the master her corrective joints (2026-12-05; BLENDER_BRIDGE.md "Her joints"): her joints moved to where she
bends (joint_pivots.py), then the bend chains and push helpers at her hips, elbows, knees, wrists and shoulders
(hip_bones.py, elbow_bones.py, knee_bones.py, wrist_bones.py, shoulder_bones.deltoid_apply), her skin's weights laid out
round them, the patches on her skin following it, and every garment taking her skin's weights (cloth_fit's weights step).

  D:/blender/blender.exe -b art/female_master.blend --python tools/blender/tarven_bridge/joint_rig.py -- [--keep] [out.blend]

Her body's weights round each joint are laid out again unless --keep (merge_build runs the same steps and keeps them).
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
import core  # noqa: E402
import joint_pivots  # noqa: E402
import hip_bones  # noqa: E402
import elbow_bones  # noqa: E402
import knee_bones  # noqa: E402
import wrist_bones  # noqa: E402
import shoulder_bones  # noqa: E402
import joint_bones  # noqa: E402
import cloth_fit  # noqa: E402

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
flags = {a for a in argv if a.startswith("--")}
rest = [a for a in argv if not a.startswith("--")]
out = rest[0] if rest else None
again = "--keep" not in flags


def run(coll, again=True, name="Female"):
    rig = next(o for o in coll.all_objects if o.type == "ARMATURE")
    objs = list(coll.all_objects)
    body = coll.all_objects[f"{name}_Body"]
    rep = {"pivots": joint_pivots.apply(rig, objs, name)}
    rep["hip"] = hip_bones.apply(rig, objs, name, reweight_body=again)
    rep["elbow"] = elbow_bones.apply(rig, objs, name, reweight_body=again, refit=False)
    rep["knee"] = knee_bones.apply(rig, objs, name, reweight_body=again)
    rep["wrist"] = wrist_bones.apply(rig, objs, name, reweight_body=again)
    rep["deltoid"] = shoulder_bones.deltoid_apply(rig, objs, name, reweight_body=again)
    groups = [g.name for g in body.vertex_groups if any(k in g.name for k in (
        "Bend", "Knee", "Elbow", "Wrist", "Deltoid", "Hip", "Thigh", "Shin", "UpperArm", "ForeArm", "ForeTwist",
        "Clavicle", "Hand_", "Hips", "Glute", "Belly"))]
    for side in ("R", "L"):
        pass
    rep["overlays"] = joint_bones.overlays_follow(body, groups)
    garments = [o for o in objs if o.type == "MESH" and o.name.startswith(f"{name}_Cloth")]
    fit = cloth_fit.fit(body, garments, steps=("weights",))
    rep["garment_weights"] = {k: v.get("weights", 0) for k, v in fit.items()}
    return rep


if __name__ == "__main__":
    coll = bpy.data.collections[core.MASTER_COLLECTION]
    rep = run(coll, again)
    print("joint_rig:", json.dumps(rep, default=str)[:4000])
    if out is None:
        master = bpy.data.filepath
        backups = os.path.join(core.repo_root(), "ref", "_sculpt_backups")
        os.makedirs(backups, exist_ok=True)
        backup = os.path.join(backups, f"female_master_{time.strftime('%Y%m%d_%H%M%S')}_before_joint_rig.blend")
        shutil.copy2(master, backup)
        print("backed up to", backup)
        out = master
    core.save_blend(out)
    print("saved", out)

"""Controls for her crotch keys file (art/female_crotch_keys.blend): one object to drive her vulva, anus and legs from
(2026-12-05).

  D:/blender/blender.exe -b art/female_crotch_keys.blend --python tools/blender/tarven_bridge/crotch_controls.py

crotch_keys_build.py adds them as it builds the file; this puts them on a file built before, and is safe to run again
(it backs the file up to art/_backup first when it saves over it). What it adds:

  * "CrotchControls", an empty at her crotch, with a number for each key, as the game names them and in its ranges:
      Vulva_Open 0-2 (1 fully open, 2 stretched: Dresser.setOpening), Vulva_Close, Vulva_SpreadL, Vulva_SpreadR 0-1
      (Dresser.setHold), and the same four for her anus;
    and Legs_Spread, how far (degrees) each thigh is turned out (25 as the file was built; 0 is her rest pose).
  * A driver on each of the Crotch mesh's eight shape keys, reading its number (a plain "var" expression, which Blender
    works out without Python, so it runs with scripts off too), and on each thigh's turn (radians(var)).
  * The text block "crotch_controls_ui.py", registered when the file opens (Text > Register, on): a "Controls" tab in
    the 3D view's sidebar with the numbers, Reset (every key to 0, legs back to 25) and a few mixes the game shows.
    Blender asks before running a file's scripts: allow it (or Preferences > Save & Load > Auto Run Python Scripts).
    The Tarven add-on's own Crotch keys panel shows the same numbers.

Nothing here moves Basis or the rest pose: the bones' rest is untouched, only their pose turns. Sculpting a key works as
before (Tarven tab > Crotch keys > the sculpt button pins it, whatever its number).
"""
import math
import os
import shutil
import sys
import time

import bpy

CONTROLS = "CrotchControls"
#: The keys' numbers: (name, top, what it does).
KEYS = (
    ("Vulva_Open", 2.0, "Open round something in her: 1 fully open, 2 stretched (Dresser.setOpening)"),
    ("Vulva_Close", 1.0, "Clenched shut, tighter than at rest (Dresser.setHold close)"),
    ("Vulva_SpreadL", 1.0, "Her own left lip pulled open by a hand (Dresser.setHold left)"),
    ("Vulva_SpreadR", 1.0, "Her own right lip pulled open by a hand (Dresser.setHold right)"),
    ("Anus_Open", 2.0, "Open round something in her: 1 fully open, 2 stretched (Dresser.setOpening)"),
    ("Anus_Close", 1.0, "Clenched shut, tighter than at rest (Dresser.setHold close)"),
    ("Anus_SpreadL", 1.0, "Her own left side pulled open by a hand (Dresser.setHold left)"),
    ("Anus_SpreadR", 1.0, "Her own right side pulled open by a hand (Dresser.setHold right)"),
)
LEGS = "Legs_Spread"
#: The thighs' turn out as the file was built (crotch_keys_build.LEGS_OPEN), and how far the control goes.
LEGS_DEFAULT = 25.0
LEGS_MAX = 70.0
#: Each thigh's bone, and which way its own Z turns it out (her left is -X: crotch_keys_build turns it about world Y).
THIGHS = (("Female_Thigh_L", -1.0), ("Female_Thigh_R", 1.0))

UI_TEXT = "crotch_controls_ui.py"
UI_SOURCE = '''"""Her crotch keys' controls in the 3D view's sidebar: Controls tab (crotch_controls.py)."""
import bpy

KEYS = ("Vulva_Open", "Vulva_Close", "Vulva_SpreadL", "Vulva_SpreadR",
        "Anus_Open", "Anus_Close", "Anus_SpreadL", "Anus_SpreadR")
MIXES = {
    "Rest": {},
    "Open": {"Vulva_Open": 1.0},
    "Stretched": {"Vulva_Open": 2.0},
    "Two hands": {"Vulva_SpreadL": 1.0, "Vulva_SpreadR": 1.0},
    "Clench": {"Vulva_Close": 1.0, "Anus_Close": 1.0},
    "Anus open": {"Anus_Open": 1.0},
}


def controls():
    return bpy.data.objects.get("CrotchControls")


class CROTCHCTL_OT_mix(bpy.types.Operator):
    """Set every key to a mix the game shows (Rest: all 0); the legs stay as they are"""
    bl_idname = "crotchctl.mix"
    bl_label = "Mix"
    bl_options = {"REGISTER", "UNDO"}
    mix: bpy.props.StringProperty(default="Rest")

    def execute(self, context):
        obj = controls()
        if obj is None:
            return {"CANCELLED"}
        values = MIXES.get(self.mix, {})
        for key in KEYS:
            obj[key] = float(values.get(key, 0.0))
        obj.update_tag()
        context.view_layer.update()
        return {"FINISHED"}


class CROTCHCTL_OT_reset(bpy.types.Operator):
    """Every key back to 0 and her legs back to 25 degrees"""
    bl_idname = "crotchctl.reset"
    bl_label = "Reset"
    bl_options = {"REGISTER", "UNDO"}

    def execute(self, context):
        obj = controls()
        if obj is None:
            return {"CANCELLED"}
        for key in KEYS:
            obj[key] = 0.0
        obj["Legs_Spread"] = 25.0
        obj.update_tag()
        context.view_layer.update()
        return {"FINISHED"}


class CROTCHCTL_PT_panel(bpy.types.Panel):
    bl_label = "Crotch controls"
    bl_idname = "CROTCHCTL_PT_panel"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "Controls"

    @classmethod
    def poll(cls, context):
        return controls() is not None

    def draw(self, context):
        obj = controls()
        layout = self.layout
        for title, part in (("Vulva", "Vulva"), ("Anus", "Anus")):
            box = layout.box()
            box.label(text=title)
            col = box.column(align=True)
            for kind in ("Open", "Close", "SpreadL", "SpreadR"):
                col.prop(obj, f'["{part}_{kind}"]', text=kind, slider=True)
        box = layout.box()
        box.label(text="Body")
        box.prop(obj, '["Legs_Spread"]', text="Legs spread (deg)", slider=True)
        grid = layout.grid_flow(columns=3, align=True)
        for name in MIXES:
            grid.operator("crotchctl.mix", text=name).mix = name
        layout.operator("crotchctl.reset", icon="LOOP_BACK")


_classes = (CROTCHCTL_OT_mix, CROTCHCTL_OT_reset, CROTCHCTL_PT_panel)


def register():
    for cls in _classes:
        try:
            bpy.utils.unregister_class(getattr(bpy.types, cls.__name__))
        except (AttributeError, RuntimeError):
            pass
        bpy.utils.register_class(cls)


register()
'''


def _prop(obj, name, default, top, description, step=None):
    obj[name] = float(default)
    ui = obj.id_properties_ui(name)
    ui.update(min=0.0, max=top, soft_min=0.0, soft_max=top, default=float(default), description=description,
              **({"step": step} if step else {}))


def _drive(owner, path, index, controls, prop, expression):
    """Replaces any driver on owner.path[index] with one reading controls[prop] through `expression` of `var`."""
    try:
        owner.driver_remove(path, index)
    except TypeError:
        owner.driver_remove(path)
    curve = owner.driver_add(path, index) if index >= 0 else owner.driver_add(path)
    driver = curve.driver
    driver.type = "SCRIPTED"
    for var in list(driver.variables):
        driver.variables.remove(var)
    var = driver.variables.new()
    var.name = "var"
    var.type = "SINGLE_PROP"
    var.targets[0].id_type = "OBJECT"
    var.targets[0].id = controls
    var.targets[0].data_path = f'["{prop}"]'
    driver.expression = expression
    # A curve's own keyframes or modifiers would bend the driver's value: none.
    for mod in list(curve.modifiers):
        curve.modifiers.remove(mod)
    return curve


def add_controls(piece, rig, legs=LEGS_DEFAULT):
    """Adds (or remakes) the controls on the keys file: the empty, its numbers, the drivers and the sidebar script.
    Returns a list of what it did, for the log."""
    done = []
    controls = bpy.data.objects.get(CONTROLS)
    if controls is None:
        controls = bpy.data.objects.new(CONTROLS, None)
        (piece.users_collection[0] if piece.users_collection else bpy.context.scene.collection).objects.link(controls)
    controls.empty_display_type = "PLAIN_AXES"
    controls.empty_display_size = 0.03
    # Just in front of her vulva (she faces +Y in the master, whose space the Crotch mesh keeps).
    controls.location = (0.0, 0.14, 0.90)
    controls.show_name = True
    controls.hide_render = True
    blocks = piece.data.shape_keys.key_blocks if piece.data.shape_keys else {}
    for name, top, description in KEYS:
        value = float(blocks[name].value) if name in blocks and blocks[name].value <= top else 0.0
        _prop(controls, name, 0.0, top, description)
        controls[name] = 0.0 if value == 1.0 else value  # a build leaves every key at 1: start from rest
    _prop(controls, LEGS, legs, LEGS_MAX, "How far each thigh is turned out, in degrees (0: her rest pose)", step=100)
    controls[LEGS] = float(legs)

    keys = piece.data.shape_keys
    for name, top, _description in KEYS:
        if name not in blocks:
            done.append(f"{name}: no shape key, no driver")
            continue
        blocks[name].slider_min = 0.0
        blocks[name].slider_max = top
        _drive(blocks[name], "value", -1, controls, name, "var")
    done.append(f"drivers on {sum(1 for n, _t, _d in KEYS if n in blocks)} shape keys of {keys.user.name}")

    if rig is not None:
        for bone, sign in THIGHS:
            pb = rig.pose.bones.get(bone)
            if pb is None:
                done.append(f"{bone}: not in the rig")
                continue
            pb.rotation_mode = "XYZ"
            pb.rotation_euler = (0.0, 0.0, sign * math.radians(legs))
            _drive(pb, "rotation_euler", 2, controls, LEGS, f"{'-' if sign < 0 else ''}radians(var)")
        done.append("legs: thighs' turn driven by Legs_Spread")

    text = bpy.data.texts.get(UI_TEXT) or bpy.data.texts.new(UI_TEXT)
    text.from_string(UI_SOURCE)
    text.use_module = True
    done.append(f"sidebar: text {UI_TEXT} (registered on open)")
    return done


def _main():
    sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
    import core  # noqa: E402
    import crotch_keys  # noqa: E402
    piece = crotch_keys.crotch_object()
    if piece is None:
        raise SystemExit("crotch_controls.py: no crotch keys object here (open art/female_crotch_keys.blend)")
    rig = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    # The thighs' turn as the file has it now (the build's pb.matrix turn is about each thigh's own Z).
    legs = LEGS_DEFAULT
    if rig is not None and "Female_Thigh_L" in rig.pose.bones:
        pb = rig.pose.bones["Female_Thigh_L"]
        q = pb.rotation_quaternion if pb.rotation_mode == "QUATERNION" else pb.rotation_euler.to_quaternion()
        legs = round(math.degrees(2 * math.asin(min(1.0, abs(q.z)))), 2) or LEGS_DEFAULT
    for line in add_controls(piece, rig, legs):
        print("crotch_controls:", line)
    path = bpy.data.filepath
    if path and os.path.exists(path):
        backups = os.path.join(core.repo_root(), "art", "_backup")
        os.makedirs(backups, exist_ok=True)
        stem = os.path.splitext(os.path.basename(path))[0]
        shutil.copy2(path, os.path.join(backups, f"{stem}_precontrols_{time.strftime('%Y%m%d_%H%M%S')}.blend"))
    core.save_blend(path)
    print("crotch_controls: saved", path)


if __name__ == "__main__":
    _main()

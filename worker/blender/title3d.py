"""Blender 3D hook title: extruded burgundy text with a gold rim light, transparent background.

Run headless (no screen needed):
  blender -b -P blender/title3d.py -- --text "CREDIT" --out out/title_ --frames 45
Writes PNG frames with alpha; aob_worker turns them into a .mov overlay with FFmpeg.
"""
import argparse
import math
import sys

import bpy

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--text", required=True)
ap.add_argument("--out", required=True)
ap.add_argument("--frames", type=int, default=45)
ap.add_argument("--fps", type=int, default=30)
ap.add_argument("--font", default=None)
a = ap.parse_args(argv)

bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene
scn.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in {e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items} else "BLENDER_EEVEE"
scn.render.resolution_x, scn.render.resolution_y = 1080, 1920
scn.render.film_transparent = True
scn.render.image_settings.file_format = "PNG"
scn.render.image_settings.color_mode = "RGBA"
scn.render.fps = a.fps
scn.frame_start, scn.frame_end = 1, a.frames
scn.render.filepath = a.out
if hasattr(scn, "eevee"):
    scn.eevee.taa_render_samples = 16  # ~4x faster on a CPU server, still clean


def mat(name, rgb, metal=0.0, rough=0.4):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Metallic"].default_value = metal
    b.inputs["Roughness"].default_value = rough
    return m


burgundy = mat("burgundy", (0.30, 0.04, 0.09), metal=0.35, rough=0.3)

bpy.ops.object.text_add()
t = bpy.context.object
t.data.body = a.text.upper()
if a.font:
    t.data.font = bpy.data.fonts.load(a.font)
t.data.align_x, t.data.align_y = "CENTER", "CENTER"
t.data.extrude, t.data.bevel_depth, t.data.bevel_resolution = 0.12, 0.02, 3
t.data.materials.append(burgundy)
t.data.size = 1.0
bpy.context.view_layer.update()
dims = max(t.dimensions.x, 0.01)
t.scale = (3.0 / dims,) * 3  # ~80% of the frame width at the camera distance

# Fly in: from far and tilted to settled, with a little overshoot.
t.location, t.rotation_euler = (0, 0, -6), (math.radians(70), 0, math.radians(-15))
t.keyframe_insert("location", frame=1); t.keyframe_insert("rotation_euler", frame=1)
t.location, t.rotation_euler = (0, 0, 0.3), (math.radians(80), 0, math.radians(2))
t.keyframe_insert("location", frame=int(a.frames * 0.45)); t.keyframe_insert("rotation_euler", frame=int(a.frames * 0.45))
t.location, t.rotation_euler = (0, 0, 0), (math.radians(80), 0, 0)
t.keyframe_insert("location", frame=int(a.frames * 0.6)); t.keyframe_insert("rotation_euler", frame=int(a.frames * 0.6))

bpy.ops.object.camera_add(location=(0, -9, 1.2), rotation=(math.radians(85), 0, 0))
scn.camera = bpy.context.object
bpy.ops.object.light_add(type="AREA", location=(2, -5, 4))
bpy.context.object.data.energy = 900
bpy.ops.object.light_add(type="AREA", location=(-3, -3, -1))
bpy.context.object.data.energy = 300
# Gold rim light from behind so the bevel edges catch AOB gold.
bpy.ops.object.light_add(type="AREA", location=(0, 4, 2.5))
rim = bpy.context.object.data
rim.energy, rim.color, rim.size = 1500, (1.0, 0.78, 0.38), 6

bpy.ops.render.render(animation=True)

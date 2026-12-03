"""
Draws the picture that sums up a cast car: a row of five views for each model given, the same cameras in every
row, under a strip with the row's caption and its triangle count. Usually three rows: the high-resolution source,
the game's model before the cast and the cast model.

    blender -b --factory-startup --disable-autoexec -P blender/cast_compare.py -- <out.png> <title> <file.blend> <source|game> <caption> ...

    ... -- comparison.png "Kvarn 240: three models" source.blend source "The source · {} triangles" \
           old.blend game "The earlier model · {} triangles" blender/kvarn240/kvarn240.blend game "Cast · {} triangles"

A 'source' is the prepared source in the game's frame (blender/align_source.py), drawn in one grey; a 'game' file
is a car's .blend as blender/export.py takes it, drawn in its materials' colours with every car's paint the same
red. `{}` in a caption becomes the triangle count: all of a source, the collection 'Export' of a game file. The
earlier model is the file as it was before the cast: git show <commit>:blender/<carId>/<carId>.blend > old.blend.

The picture is 3840 x 2160 with three rows. Captions are in whatever language the picture is for; keep the real
car's name out of them.
"""

import math
import os
import sys
import tempfile

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cast import saved  # noqa: E402

out, title, *rows = sys.argv[sys.argv.index('--') + 1:]
rows = list(zip(rows[0::3], rows[1::3], rows[2::3]))
WIDE, HIGH, BAND, HEAD = 768, 640, 64, 48  # a view; a caption's strip; the title's
PAINT, GREY, PAPER, INK = (0.42, 0.045, 0.07, 1), (0.62, 0.62, 0.62), (0.60, 0.63, 0.66), (0.022, 0.022, 0.03)
FONT = '/System/Library/Fonts/Supplemental/GillSans.ttc'
# The way round the car in degrees (0 = from the front, 90 = the left side), the way up, the distance and the
# height looked at.
VIEWS = [(35, 14, 9.6, 0.1), (90, 1, 10.5, 0.1), (150, 12, 9.6, 0.1), (0, 6, 6.2, 0.12), (35, 48, 11.2, 0.0)]
folder = tempfile.mkdtemp()


def rendered(name, width, height):
    """The scene as rows of rgb pixels, the first row at the bottom."""
    scene = bpy.context.scene
    scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = width, height, 100
    scene.render.filepath = os.path.join(folder, name + '.png')
    bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(scene.render.filepath)
    pixels = np.empty(width * height * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)
    return pixels.reshape(height, width, 4)[:, :, :3]


def workbench(light, colour, background):
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_WORKBENCH'
    scene.render.film_transparent = False
    scene.view_settings.view_transform = 'Standard'
    shading = scene.display.shading
    shading.light, shading.color_type, shading.single_color = light, colour, GREY if light == 'STUDIO' else (1, 1, 1)
    shading.show_cavity, shading.cavity_type = light == 'STUDIO', 'BOTH'
    shading.show_shadows = shading.show_object_outline = False
    shading.background_type, shading.background_color = 'VIEWPORT', background
    camera = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
    scene.collection.objects.link(camera)
    scene.camera = camera
    return camera


strips, counts = [], []
for path, kind, caption in rows:
    bpy.ops.wm.open_mainfile(filepath=os.path.abspath(path))
    camera = workbench('STUDIO', 'SINGLE' if kind == 'source' else 'MATERIAL', PAPER)
    camera.data.lens = 70
    deps, count = bpy.context.evaluated_depsgraph_get(), 0
    for obj in bpy.data.objects:
        if obj.type == 'MESH' and obj.name.startswith('ground'):
            obj.hide_render = True
        elif obj.type == 'MESH' and (kind == 'source' or 'Export' in [c.name for c in obj.users_collection]):
            mesh = obj.evaluated_get(deps).data
            mesh.calc_loop_triangles()
            count += len(mesh.loop_triangles)
    if 'paint' in bpy.data.materials:
        bpy.data.materials['paint'].diffuse_color = PAINT
    views = []
    for yaw, pitch, away, height in VIEWS:
        yaw, pitch, target = math.radians(yaw), math.radians(pitch), Vector((0, 0, height))
        camera.location = target + away * Vector((math.sin(yaw) * math.cos(pitch), -math.cos(yaw) * math.cos(pitch), math.sin(pitch)))
        camera.rotation_euler = (target - camera.location).to_track_quat('-Z', 'Y').to_euler()
        views.append(rendered('view', WIDE, HIGH))
    strips.append(np.hstack(views))
    counts.append(f'{count:,}'.replace(',', ' '))

# The strips of text: white letters, one unit a pixel, seen straight on.
bpy.ops.wm.read_factory_settings(use_empty=True)
camera = workbench('FLAT', 'SINGLE', INK)
camera.data.type, camera.data.ortho_scale, camera.location = 'ORTHO', WIDE * len(VIEWS), (WIDE * len(VIEWS) / 2, 0, 10)
bpy.context.scene.display.render_aa = '32'
text = bpy.data.objects.new('text', bpy.data.curves.new('text', 'FONT'))
if os.path.exists(FONT):
    text.data.font = bpy.data.fonts.load(FONT)
bpy.context.scene.collection.objects.link(text)


def band(words, height, size):
    text.data.body, text.data.size, text.location = words, size, (26, -size * 0.36, 0)
    return rendered('band', WIDE * len(VIEWS), height)


picture = [band(title, HEAD, 26)]
for strip, count, (_, _, caption) in zip(strips, counts, rows):
    picture += [band(caption.replace('{}', count), BAND, 34), strip]
saved(np.vstack(picture[::-1]), os.path.abspath(out))
print(f'{out}: {len(rows)} rows, {", ".join(counts)} triangles')

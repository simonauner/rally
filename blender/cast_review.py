"""
Renders a file of cast panels (blender/cast.py) against the source they were measured off, as matched pictures:
for each view the source alone, the panels with the source laid over them half transparent, the panels alone, and
the panels with their triangles drawn. All four use one camera, so they can be laid over each other or flipped
between; the cameras are orthographic, so a view's scale is the same wherever the car stands in it.

    blender -b <out.blend> -P blender/cast_review.py -- <folder> [name:yaw:pitch:width:x:y:z ...] [holes]

A view is its name, the angle round the car in degrees (0 = straight from the front, 90 = the left side), the
elevation, the picture's width in metres and the point to look at in car coordinates (x left, y up, z forward).
Views given after the folder are rendered instead of the standard ones. Nothing is saved to the file.

With the word `holes` each view gets a fifth picture, `_holes`: the panels alone with only the faces that look at
the camera drawn, against a bright sky. A hole in the body, or a face turned the wrong way, shows as sky. Use it
from below and through the wheel arches (low:35:-25:4.6:0:-0.1:0), where the other pictures show the inside of
the roof through a hole, dark on dark.
"""

import math
import os
import sys

import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
holes = 'holes' in args
args = [a for a in args if a != 'holes']
VIEWS = [
    ('side', 90, 0, 4.6, (0, 0.15, -0.2)),
    ('front', 0, 0, 4.6, (0, 0.15, 0)),
    ('top', 90, 89.9, 4.6, (0, 0.15, -0.2)),
    ('front34', 40, 22, 3.4, (0.3, 0.1, 0.9)),
]
if args[1:]:
    VIEWS = [(n, *map(float, v[:3]), tuple(map(float, v[3:]))) for n, *v in (a.split(':') for a in args[1:])]

scene = bpy.context.scene
scene.render.engine = 'BLENDER_WORKBENCH'
shading = scene.display.shading
shading.light = 'STUDIO'
shading.show_cavity = True
shading.cavity_type = 'BOTH'
shading.show_specular_highlight = True
scene.render.resolution_x, scene.render.resolution_y = 1600, 900
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
cam.data.type = 'ORTHO'
scene.collection.objects.link(cam)
scene.camera = cam

shading.color_type = 'MATERIAL'  # the panels' own colours: paint, glass, trim
panels = list(bpy.data.collections['Export'].objects)
source = list(bpy.data.collections['Reference'].objects)
wire = bpy.data.materials.new('wire')
wire.diffuse_color = (0, 0, 0, 1)
grey = bpy.data.materials.new('source')
for o in panels:
    o.data.materials.append(wire)  # the last slot: the wires' offset stops at it, whatever colour a face has
    lines = o.modifiers.new('wire', 'WIREFRAME')
    lines.thickness, lines.use_replace, lines.material_offset = 0.0025, False, 100
for o in source:
    o.data.materials.append(grey)


def shown(panels_on, source_on, source_alpha, wires):
    for o in panels:
        o.hide_render = not panels_on
        o.modifiers['wire'].show_render = wires
    for o in source:
        o.hide_render = not source_on
    grey.diffuse_color = (0.6, 0.62, 0.66, source_alpha)


for name, yaw, pitch, width, (tx, ty, tz) in VIEWS:
    target = Vector((tx, -tz, ty))
    a, p = math.radians(yaw), math.radians(pitch)
    cam.location = target + 20 * Vector((math.sin(a) * math.cos(p), -math.cos(a) * math.cos(p), math.sin(p)))
    cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
    cam.data.ortho_scale = width
    for kind, setup in (('source', (False, True, 1, False)), ('both', (True, True, 0.45, False)),
                        ('cast', (True, False, 1, False)), ('wire', (True, False, 1, True))):
        shown(*setup)
        scene.render.filepath = os.path.join(args[0], f'{name}_{kind}.png')
        bpy.ops.render.render(write_still=True)
    if holes:
        shown(True, False, 1, False)
        shading.show_backface_culling, shading.background_type, shading.background_color = True, 'VIEWPORT', (0.5, 0.75, 1)
        scene.render.filepath = os.path.join(args[0], f'{name}_holes.png')
        bpy.ops.render.render(write_still=True)
        shading.show_backface_culling, shading.background_type = False, 'THEME'

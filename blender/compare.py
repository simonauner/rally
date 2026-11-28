"""
Renders the silhouette of a car model, or of a reference mesh (the high-resolution Meshy model, say) fitted to
it, from the side with an orthographic camera, so two renders can be laid over each other to compare shapes.

    blender -b <car>.blend -P blender/compare.py -- <out.png> [options]

Options:
    --ref <file.blend> --front=<+X|-X|+Y|-Y>   render the reference instead: the largest mesh in the file, whose
                                               nose points along --front. It is scaled to the car's length and
                                               placed with its front axle (the front tyres' contact patches) on
                                               the car's and its lowest point on the ground.
    --xscale <k>                               extra scale across the reference (to match the car's width)
    --centre <z> <y>                           the middle of the picture in car coordinates (default 0 0)
    --size <m>                                 the picture's width in metres (default 5; the height is half)
    --slice <x0> <x1>                          show only the slice x0 < x < x1 (car coordinates), a section

The car is drawn red, the reference blue, on transparency; overlay them with, for example,

    ffmpeg -f lavfi -i color=white:s=1600x800 -i ref.png -i car.png \\
        -filter_complex "[2]colorchannelmixer=aa=0.55[o];[0][1]overlay[a];[a][o]overlay" -frames:v 1 overlay.png

The car's measurements come from its .blend: the length of the 'body…' parts and the front-left 'wheel'.
"""

import argparse
import math
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

GROUND = -0.58

args = argparse.ArgumentParser()
args.add_argument('out')
args.add_argument('--ref')
args.add_argument('--front', choices=['+X', '-X', '+Y', '-Y'])
args.add_argument('--xscale', type=float, default=1.0)
args.add_argument('--centre', type=float, nargs=2, default=(0.0, 0.0))
args.add_argument('--size', type=float, default=5.0)
args.add_argument('--slice', type=float, nargs=2)
a = args.parse_args(sys.argv[sys.argv.index('--') + 1:])

car = [o for o in bpy.data.collections['Export'].objects if o.type == 'MESH']
zs = [-(o.matrix_world @ v.co).y for o in car if o.name.startswith('body') for v in o.data.vertices]
length, nose = max(zs) - min(zs), max(zs)
front_axle = -bpy.data.objects['wheel'].matrix_world.translation.y

scene = bpy.context.scene
scene.render.engine = 'BLENDER_WORKBENCH'
scene.display.shading.light = 'FLAT'
scene.display.shading.color_type = 'SINGLE'
scene.render.film_transparent = True
scene.render.resolution_x, scene.render.resolution_y = 1600, 800
for o in bpy.data.objects:
    o.hide_render = True

if a.ref:
    if not a.front:
        sys.exit('--ref needs --front')
    with bpy.data.libraries.load(a.ref) as (src, dst):
        dst.objects = list(src.objects)
    ref = max((o for o in dst.objects if o and o.type == 'MESH'), key=lambda o: len(o.data.vertices))
    scene.collection.objects.link(ref)
    c = np.empty(len(ref.data.vertices) * 3)
    ref.data.vertices.foreach_get('co', c)
    c = (np.array(ref.matrix_world)[:3, :3] @ c.reshape(-1, 3).T).T + np.array(ref.matrix_world.translation)
    axis, sign = 'XY'.index(a.front[1]), 1 if a.front[0] == '+' else -1
    along = c[:, axis] * sign  # forward
    k = length / (along.max() - along.min())
    low = c[c[:, 2] < c[:, 2].min() + 0.004]  # the tyres' contact patches
    patches = low[:, axis] * sign
    ax = patches[patches > np.median(along)].mean()
    # Car z = front_axle + (along - ax) k, x = across * k * xscale, y = GROUND + (Z - Zmin) k.
    fwd = np.zeros(3)
    fwd[axis] = sign
    side = np.zeros(3)
    side[1 - axis] = 1
    rows = [list(side * k * a.xscale), list(-fwd * k), [0, 0, k]]  # Blender X = x, Y = -z, Z = y
    shift = [0, -(front_axle - ax * k), GROUND - c[:, 2].min() * k]
    m = Matrix([rows[i] + [shift[i]] for i in range(3)] + [[0, 0, 0, 1]])
    ref.matrix_world = m @ ref.matrix_world
    ref.hide_render = False
    scene.display.shading.single_color = (0, 0.4, 1)
else:
    for o in car:
        o.hide_render = False
    scene.display.shading.single_color = (1, 0, 0)

cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
scene.collection.objects.link(cam)
scene.camera = cam
cam.data.type = 'ORTHO'
cam.data.ortho_scale = a.size
d = 5.0  # the camera looks from the car's left (+X) towards -X; the nose is on the left of the picture
cam.location = Vector((d, -a.centre[0], a.centre[1]))
cam.rotation_euler = (math.pi / 2, 0, math.pi / 2)
if a.slice:
    cam.data.clip_start, cam.data.clip_end = d - a.slice[1], d - a.slice[0]
scene.render.filepath = a.out
bpy.ops.render.render(write_still=True)
print(f'car length {length:.3f} nose {nose:.3f} front axle {front_axle:.3f}')

"""
Transfers the garage, the service tent and the tray of spanners (src/render/workshop.ts) from their sources, plain-coloured
.glb files, to the game: the colours go into the points, and how shut in each place is (ambient occlusion) is baked into
one grey picture per room. Writes src/render/models/workshop/<name>.ts and src/assets/workshop/<name>.webp (needs cwebp).

    blender -b --factory-startup -P blender/rooms.py -- <folder> garage|tent|tray
"""

import os
import sys
import tempfile

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pictured import webp, write

DARKEST = 0.4
# What the game lights itself.
LIT = ('lamp_tube', 'window_glass')
# The files baked together, per written name the file it is from and the material it is made of (None: all but LIT), and the picture's size.
ROOMS = {
    'garage': (['garage-room', 'garage-ceiling'], {'garageWalls': ('garage-room', None), 'garageGlass': ('garage-room', 'window_glass'), 'garageCeiling': ('garage-ceiling', None), 'garageTubes': ('garage-ceiling', 'lamp_tube')}, 2048),
    'tent': (['service-tent'], {'tent': ('service-tent', None), 'tentTubes': ('service-tent', 'lamp_tube')}, 2048),
    'tray': (['spanner-tray'], {'spannerTray': ('spanner-tray', None)}, 256),
}
folder, room = sys.argv[sys.argv.index('--') + 1:]
files, parts, size = ROOMS[room]
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
materials = {}
for file in files:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=f'{folder}/{file}.glb')
    new = [o for o in bpy.data.objects if o not in before and o.type == 'MESH']
    materials[file] = {m.name for o in new for m in o.data.materials}
    for o in new:
        o.data = o.data.copy()
        o.data.transform(o.matrix_world)
        o.parent = None
        o.matrix_world.identity()
# One mesh with one picture for all of it, unfolded by size: baked apart, each would paint its margin over the others.
bpy.ops.object.select_all(action='DESELECT')
for o in bpy.data.objects:
    if o.type == 'MESH':
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
bpy.ops.object.join()
mesh = bpy.context.view_layer.objects.active.data
while mesh.uv_layers:
    mesh.uv_layers.remove(mesh.uv_layers[0])
mesh.uv_layers.new(name='bake')
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=1.5 / size, area_weight=0)
bpy.ops.object.mode_set(mode='OBJECT')

image = bpy.data.images.new('occlusion', size, size, float_buffer=False)
image.colorspace_settings.name = 'Non-Color'
for material in mesh.materials:
    node = material.node_tree.nodes.new('ShaderNodeTexImage')
    node.image = image
    material.node_tree.nodes.active = node
scene.world = bpy.data.worlds.new('world')
scene.world.light_settings.distance = 0.05 if room == 'tray' else 1.2
scene.render.engine = 'CYCLES'
scene.cycles.samples = 96
# Far out over the pieces' edges: the smaller versions seen from afar would mix in the black between them.
scene.render.bake.margin_type = 'EXTEND'
scene.render.bake.margin = 64
bpy.ops.object.bake(type='AO')
# Not all the way to black: the picture darkens where the lamps shine too, and the game draws occlusion of its own (realPicture).
px = np.empty(size * size * 4, dtype=np.float32)
image.pixels.foreach_get(px)
image.pixels.foreach_set(DARKEST + (1 - DARKEST) * px)
with tempfile.TemporaryDirectory() as tmp:
    image.filepath_raw = f'{tmp}/occlusion.png'
    image.file_format = 'PNG'
    image.save()
    webp(f'{tmp}/occlusion.png', f"{root}/src/assets/workshop/{'spannerTray' if room == 'tray' else room}.webp", 70)

for name, (file, lit) in parts.items():
    mine = {m for m in materials[file] if (m.split('.')[0] == lit if lit else m.split('.')[0] not in LIT)}
    write(mesh, f'{root}/src/render/models/workshop/{name}.ts', 'rooms.py', name, lambda x, y, z: (x, z, -y), 0.1 if room == 'tray' else 0.5, not lit, mine.__contains__)

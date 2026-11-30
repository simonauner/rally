"""
Makes the Volpe 2.0 Turbo 16V's two small lamps on the tailgate clear reversing lights all over (the reference car's
are clear; their red lower half lit up as brake lights in the game) in volpeTurbo.blend, and saves the file. Run once;
the .blend is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/reverse_lamps.py
"""

import bpy

for name in ('reverse_L', 'reverse_R'):
    mesh = bpy.data.objects[name].data
    names = [m.name for m in mesh.materials]
    if 'reverse' not in names:
        raise SystemExit(f'{name} has no reverse material: {names}')
    tail, reverse = names.index('tail'), names.index('reverse')
    n = 0
    for p in mesh.polygons:
        if p.material_index == tail:
            p.material_index = reverse
            n += 1
    print(f'{name}: {n} faces tail -> reverse')

bpy.ops.wm.save_mainfile()

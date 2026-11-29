"""
Blacks out the gold faces that reach out over the Sora 2.0 Turbo's tyre sidewall in soraTurbo.blend, and saves
the file. Run once; the .blend is the source after that.

    blender -b blender/soraTurbo/soraTurbo.blend -P blender/soraTurbo/rim.py

convert.py colours the wheel from the texture under each face's centre, and a few long triangles from the rim's
lip out over the sidewall sampled gold. The rim ends at about 0.25 m from the axle; no gold face should reach
past RIM_R.
"""

import math

import bpy

RIM_R = 0.26


def main():
    me = bpy.data.objects['wheel'].data
    slots = [m.name for m in me.materials]
    gold, rubber = slots.index('gold'), slots.index('rubber')
    fixed = 0
    for p in me.polygons:
        # The axle is Blender's X (car x), so the radius is in the Y-Z plane.
        if p.material_index == gold and max(math.hypot(me.vertices[i].co.y, me.vertices[i].co.z) for i in p.vertices) > RIM_R:
            p.material_index = rubber
            fixed += 1
    print(f'wheel: {fixed} faces')
    bpy.ops.wm.save_mainfile()


main()

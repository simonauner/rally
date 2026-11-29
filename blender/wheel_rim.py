"""
Tidies the rim colour of a car's wheel (the object 'wheel', centred on its axle along Blender's X) and saves the
.blend. Run once per car; the .blend is the source after that.

    blender -b blender/<car>/<car>.blend -P blender/wheel_rim.py -- <rim radius> [fill]

The AI-generated models' convert.py scripts colour the wheel from the texture under each face's centre, so long
triangles from the rim's lip out over the tyre sidewall can come out rim-coloured. Every rim-coloured face that
reaches past the rim radius becomes rubber. With 'fill', every rubber face on the wheel's flat sides inside the
rim radius becomes rim-coloured: for a wheel whose spokes are only in the texture, not in the mesh, so sampling
scatters dark triangles over a flat disc.
"""

import math
import sys
from collections import Counter

import bpy

args = sys.argv[sys.argv.index('--') + 1:]
RIM_R, FILL = float(args[0]), 'fill' in args[1:]


def main():
    me = bpy.data.objects['wheel'].data
    slots = [m.name for m in me.materials]
    rubber = slots.index('rubber')
    radius = lambda p: max(math.hypot(me.vertices[i].co.y, me.vertices[i].co.z) for i in p.vertices)  # noqa: E731
    rim = Counter(p.material_index for p in me.polygons if p.material_index != rubber).most_common(1)[0][0]
    out = filled = 0
    for p in me.polygons:
        r = radius(p)
        if p.material_index == rim and r > RIM_R:
            p.material_index = rubber
            out += 1
        elif FILL and p.material_index == rubber and r <= RIM_R and abs(p.normal.x) > 0.8:
            p.material_index = rim
            filled += 1
    print(f'wheel ({slots[rim]} rim): {out} faces off the tyre, {filled} filled')
    bpy.ops.wm.save_mainfile()


main()

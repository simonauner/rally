"""
Paints the lower valance under the rear bumper bar in the body colour, as on the real car (it came out black with
the bar), and saves the file. Run once on each Ljung; the .blend is the source after that.

    blender -b blender/ljung1600/ljung1600.blend -P blender/ljung1600/valance.py
    blender -b blender/ljung2000/ljung2000.blend -P blender/ljung1600/valance.py

The bar's underside ends at y = -0.115; everything of the rear bumper below it is valance, except the black ends by
the wheels.
"""

import bpy

BAR_BOTTOM, ENDS_X = -0.115, 0.76

obj = bpy.data.objects['body_bumper_rear']
mw = obj.matrix_world
paint = [m.name for m in obj.data.materials].index('paint')
n = 0
for p in obj.data.polygons:
    c = mw @ p.center
    if c.z < BAR_BOTTOM and abs(c.x) < ENDS_X:
        p.material_index = paint
        n += 1
print(f'painted {n} valance faces')
bpy.ops.wm.save_mainfile()

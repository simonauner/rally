"""
Paints the stray islands of glass in henryTurbo4x4.blend's body and saves the file. Run once; the .blend is the
source after that.

    blender -b blender/henryTurbo4x4Meshy/henryTurbo4x4.blend -P blender/henryTurbo4x4Meshy/islands.py

convert.py coloured the glass face by face, so a few faces apart from the windows came out as glass: on the
cowl, whose faces ahead of the windscreen rise above the height that bounds it below, and in slivers at the side
windows' corners (at the top of the A pillar, and where the rear door glass meets the belt). Every glass island
in the body that lies ahead of the windscreen's base, or is a sliver, becomes paint.
"""

import bmesh
import bpy

SCREEN_BASE_Z = 0.7  # the windscreen's lowest edge lies behind this (car z); the cowl islands lie ahead of it
SLIVER = 0.005  # m²: the corner slivers are far smaller, the smallest real pane (a strip above a door) 0.028


def islands(bm, mat):
    """The connected groups of faces with material index mat."""
    seen = set()
    for f in bm.faces:
        if f.material_index != mat or f in seen:
            continue
        group, stack = [], [f]
        seen.add(f)
        while stack:
            g = stack.pop()
            group.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h.material_index == mat and h not in seen:
                        seen.add(h)
                        stack.append(h)
        yield group


def main():
    body = bpy.data.objects['body']
    names = [m.name for m in body.data.materials]
    glass, paint = names.index('glass'), names.index('paint')
    bm = bmesh.new()
    bm.from_mesh(body.data)
    painted = 0
    for group in islands(bm, glass):
        cowl = all(-f.calc_center_median().y > SCREEN_BASE_Z for f in group)  # car z = -Blender Y
        if cowl or sum(f.calc_area() for f in group) < SLIVER:
            for f in group:
                f.material_index = paint
            painted += len(group)
    bm.to_mesh(body.data)
    bm.free()
    print(f'{painted} faces painted')
    bpy.ops.wm.save_mainfile()


main()

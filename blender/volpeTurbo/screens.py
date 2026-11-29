"""
Irons the lumps out of the Volpe 2.0 Turbo 16V's windscreen and rear screen in volpeTurbo.blend, which the
AI-generated mesh left, and saves the file. Run once; the .blend is the source after that.

    blender -b blender/volpeTurbo/volpeTurbo.blend -P blender/volpeTurbo/screens.py

Both screens lean at some 40 degrees, so each one's height is fitted as a smooth surface of its width (even powers:
they are symmetric) and length with surface.py. Only the glass moves; its edge against the frames stays put. The rear
screen spans the tailgate and a strip of the body at its top.

The rear screen has small islands of paint in it, left by the conversion: they are painted glass first.
"""

import os
import sys

import bmesh
import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from surface import smooth  # noqa: E402


ISLAND = 0.005  # paint islands smaller than this (m²) wholly surrounded by glass become glass


def fill_islands(name):
    me = bpy.data.objects[name].data
    mats = [m.name for m in me.materials]
    paint, glass = mats.index('paint'), mats.index('glass')
    bm = bmesh.new()
    bm.from_mesh(me)
    seen, filled = set(), 0
    for f in bm.faces:
        if f.material_index != paint or f in seen:
            continue
        island, todo, rim = [], [f], set()
        seen.add(f)
        while todo:
            g = todo.pop()
            island.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h.material_index == paint and h not in seen:
                        seen.add(h)
                        todo.append(h)
                    elif h.material_index != paint:
                        rim.add(h.material_index)
        if rim == {glass} and sum(g.calc_area() for g in island) < ISLAND:
            for g in island:
                g.material_index = glass
            filled += len(island)
    bm.to_mesh(me)
    bm.free()
    print(f'{name}: {filled} paint faces in the glass painted glass')


def terms(x, z):
    return np.stack([x ** i * z ** j for i in (0, 2, 4) for j in range(4)], 1)


fill_islands('body_bootlid')
smooth(['body'], lambda c: c[2] > 0.2 and c[1] > 0.3, terms, axis=1, square=0.5, colours=('glass',),
       label='windscreen')
smooth(['body', 'body_bootlid'], lambda c: c[2] < -1.4 and c[1] > 0.4, terms, axis=1, square=0.5,
       colours=('glass',), label='rear screen')
bpy.ops.wm.save_mainfile()

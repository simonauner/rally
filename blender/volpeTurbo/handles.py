"""Recessed pulls fitted to the four stamped door openings."""
from math import atan2, cos, sin, tau

import bmesh
import bpy
import numpy as np


def door_handles():
    for side, suffix in ((1, 'L'), (-1, 'R')):
        for end, y, z in (('front', 285, 278), ('rear', 1240, 305)):
            mesh = bpy.data.objects[f'body_door_{end}_{suffix}'].data
            fit(mesh, side, y, z, end == 'front')


def fit(mesh, side, y, z, lock):
    for name in ('dark', 'chrome'):
        if mesh.materials.find(name) < 0:
            mesh.materials.append(bpy.data.materials[name])
    paint, black, dark, chrome = (mesh.materials.find(k) for k in ('paint', 'black', 'dark', 'chrome'))
    bm = bmesh.new()
    bm.from_mesh(mesh)
    rim, insert = [], []
    for v in bm.verts:
        if abs(1000*v.co.y-y) > 82 or abs(1000*v.co.z-z) > 33:
            continue
        materials = {f.material_index for f in v.link_faces}
        if materials == {black}:
            insert.append(v)
        elif materials == {black, paint}:
            rim.append(v)
    assert len(rim) == 16
    bmesh.ops.delete(bm, geom=insert, context='VERTS')

    # Local u points rearwards on either door. Fit the mounting plane to the
    # actual rim so the two ends of the pull follow the skin's different slopes.
    rim.sort(key=lambda v: atan2(1000*v.co.z-z, 1000*v.co.y-y))
    x0, dy, dz = np.linalg.lstsq([[1, 1000*v.co.y-y, 1000*v.co.z-z] for v in rim],
                                [1000*side*v.co.x for v in rim], rcond=None)[0]

    def point(u, h, depth):
        return bm.verts.new((side*(x0+dy*u+dz*h+depth)*.001, (y+u)*.001, (z+h)*.001))

    def face(vs, material):
        f = bm.faces.new(vs if side == 1 else vs[::-1])
        f.material_index = material
        f.smooth = False

    def band(outside, inside, material):
        for i in range(len(outside)):
            face([outside[i-1], outside[i], inside[i], inside[i-1]], material)

    def rounded(w, h, r, depth):
        return [point(sx*(w-r)+r*cos((j+k/3)*tau/4), sz*(h-r)+r*sin((j+k/3)*tau/4), depth)
                for j, (sx, sz) in enumerate(((-1,-1), (1,-1), (1,1), (-1,1)), start=2)
                for k in range(4)]

    for width, height, radius, depth, material in (
            (75, 28, 10, 4, black), (71, 25, 8, 7, dark),
            (65, 20, 5, 7, dark), (62, 18, 5, 4, black), (56, 15, 5, -12, black)):
        inner = rounded(width, height, radius, depth)
        band(rim, inner, material)
        rim = inner
    floor = point(0, 0, -12)
    for i in range(len(rim)):
        face([rim[i-1], rim[i], floor], black)

    def block(left, right, height, depth):
        def rect(inset, d):
            return [point(u, h, d) for u, h in ((left+inset, -height+inset), (right-inset, -height+inset),
                                                 (right-inset, height-inset), (left+inset, height-inset))]
        edge = rect(0, depth-2)
        top = rect(2, depth)
        band(rect(0, -13), edge, black)
        band(edge, top, dark)
        face(top, dark)

    block(-61, -33, 17, 5)
    block(-29, 19, 17, 7)
    if lock:
        def circle(radius, depth):
            return [point(-46+radius*cos(i*tau/12), radius*sin(i*tau/12), depth) for i in range(12)]
        cylinder = circle(9, 6)
        cap = circle(7, 8)
        band(cylinder, cap, chrome)
        face(cap, chrome)
        face([point(u, h, 9) for u, h in ((-50,-1), (-42,-1), (-42,1), (-50,1))], black)
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()

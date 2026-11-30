"""
Replaces the Henry 1800's grille with a new slatted one, and saves the file. Run once, after headlamps.py and before
blender/reduce.py; the .blend is the source after that.

    blender -b blender/henry1800/henry1800.blend -P blender/henry1800/grille.py

The AI-generated grille was a few crumpled slats. The new one fills the rectangle between the bonnet's edge and the
bumper, out to the headlamps' outer edges, which sit in front of it: a black back recessed into the front, thin dark
horizontal slats across its whole width (stopping round the headlamps), a chrome frame round it and a chrome bar across the middle between the
headlamps, and black plates closing its ends back to the wings. It follows the front's curve in plan,
z = Z0 - BOW x². The body's old grille inside the rectangle is cut
out and deleted. The grille is a loose part of its own ('grille'), so it can fall off.
"""

import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from outline import to_car  # noqa: E402

HALF, BOTTOM, TOP = 0.66, 0.03, 0.232  # the rectangle: |x|, y
Z0, BOW = 1.815, 0.16  # the front's curve in plan, measured on the body
FRAME, FRAME_DEPTH = 0.012, 0.014  # the chrome frame's width and how far its inner edge steps back
BACK = 0.016  # how far the black back lies behind the frame
SLAT_PITCH, SLAT_H, SLAT_SET = 0.0125, 0.0045, 0.004  # spacing, height and set-back of the slats
BAR_Y, BAR_H, BAR_HALF = 0.122, 0.007, 0.45  # the chrome bar across the middle, between the headlamps
SEG = 24  # segments across the width
END = 0.14  # how far the black end plates reach back, to where the front turns into the wings
LAMP = (0.55, 0.11, 0.097)  # the headlamps' |x|, y and the radius the slats stop at (convert.py's HEAD_OUTER)


def z_front(x):
    return Z0 - BOW * x * x


def from_car(x, y, z):
    return Vector((x, -z, y))


def material(name, colour):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.diffuse_color = (*colour, 1)
    return m


def strip(bm, xs, y0, y1, dz0, dz1, mat):
    """A band across xs from height y0 to y1, dz0 and dz1 behind the front (one value per edge)."""
    rows = [[bm.verts.new(from_car(x, y, z_front(x) - dz)) for x in xs] for y, dz in ((y0, dz0), (y1, dz1))]
    for i in range(len(xs) - 1):
        f = bm.faces.new((rows[0][i], rows[0][i + 1], rows[1][i + 1], rows[1][i]))
        f.material_index = mat


def column(bm, x0, x1, y0, y1, dz0, dz1, mat):
    """A band up the side from x0 to x1, between heights y0 and y1."""
    a = [bm.verts.new(from_car(x, y0, z_front(x) - dz)) for x, dz in ((x0, dz0), (x1, dz1))]
    b = [bm.verts.new(from_car(x, y1, z_front(x) - dz)) for x, dz in ((x0, dz0), (x1, dz1))]
    f = bm.faces.new((a[0], a[1], b[1], b[0]))
    f.material_index = mat


def bar(bm, xs, y, h, set_back, depth, mat):
    """A horizontal bar of height h centred on y: its front face set_back behind the front, and its top and bottom
    reaching depth back."""
    y0, y1 = y - h / 2, y + h / 2
    strip(bm, xs, y0, y1, set_back, set_back, mat)  # front
    strip(bm, xs, y1, y1, set_back, set_back + depth, mat)  # top
    strip(bm, xs, y0, y0, set_back + depth, set_back, mat)  # bottom


def runs(x0, x1, y):
    """The stretches of x0..x1 at height y outside both headlamps' circles, each as a list of SEG-spaced x."""
    cuts = []
    for s in (1, -1):
        dy = y - LAMP[1]
        if abs(dy) < LAMP[2]:
            dx = math.sqrt(LAMP[2] ** 2 - dy * dy)
            cuts.append((s * LAMP[0] - dx, s * LAMP[0] + dx))
    edges, a = [], x0
    for c0, c1 in sorted(cuts):
        if c0 > a:
            edges.append((a, c0))
        a = max(a, c1)
    if a < x1:
        edges.append((a, x1))
    step = (x1 - x0) / SEG
    return [[a + (b - a) * i / max(1, round((b - a) / step)) for i in range(max(1, round((b - a) / step)) + 1)]
            for a, b in edges]


def build():
    obj = bpy.data.objects.get('grille')
    if obj is None:
        obj = bpy.data.objects.new('grille', bpy.data.meshes.new('grille'))
        bpy.data.collections['Export'].objects.link(obj)
    me = obj.data
    me.materials.clear()
    for name, colour in (('black', (0.11, 0.11, 0.11)), ('dark', (0.23, 0.23, 0.23)), ('chrome', (0.73, 0.75, 0.76))):
        me.materials.append(material(name, colour))
    black, dark, chrome = range(3)
    bm = bmesh.new()
    inner = HALF - FRAME
    xs = [-inner + 2 * inner * i / SEG for i in range(SEG + 1)]
    full = [-HALF + 2 * HALF * i / SEG for i in range(SEG + 1)]
    # The black back.
    strip(bm, xs, BOTTOM + FRAME, TOP - FRAME, BACK, BACK, black)
    # The slats.
    y = BOTTOM + FRAME + SLAT_PITCH / 2
    while y < TOP - FRAME - SLAT_H:
        for run in runs(-inner, inner, y):
            bar(bm, run, y, SLAT_H, SLAT_SET, BACK - SLAT_SET, dark)
        y += SLAT_PITCH
    # The chrome bar between the headlamps.
    bars = [-BAR_HALF + 2 * BAR_HALF * i / SEG for i in range(SEG + 1)]
    bar(bm, bars, BAR_Y, BAR_H, 0.0, BACK, chrome)
    # The frame: its front face round the rectangle, and its inner edge stepping back to the back.
    strip(bm, full, BOTTOM, BOTTOM + FRAME, 0.0, 0.0, chrome)
    strip(bm, full, TOP - FRAME, TOP, 0.0, 0.0, chrome)
    strip(bm, xs, BOTTOM + FRAME, BOTTOM + FRAME, 0.0, FRAME_DEPTH, chrome)
    strip(bm, xs, TOP - FRAME, TOP - FRAME, FRAME_DEPTH, 0.0, chrome)
    for s in (1, -1):
        x0, x1 = s * HALF, s * inner
        column(bm, x0, x1, BOTTOM + FRAME, TOP - FRAME, 0.0, 0.0, chrome)
        column(bm, x1, x1, BOTTOM + FRAME, TOP - FRAME, 0.0, FRAME_DEPTH, chrome)
        column(bm, x0, x0, BOTTOM, TOP, END, 0.0, black)  # closes the hole the cut leaves behind the grille's end
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        f.smooth = False
        if f.normal.y > 0.5:  # Blender +Y is the car's backward: every face of the grille faces forward or up/down
            f.normal_flip()
    # Origin in the middle, as convert.py's loose parts.
    centre = sum((v.co for v in bm.verts), Vector()) / len(bm.verts)
    bm.transform(Matrix.Translation(-centre))
    bm.to_mesh(me)
    bm.free()
    obj.location = centre
    print(f'grille: {len(me.polygons)} faces')


def cut_out(name):
    """Deletes the part's faces in front inside the rectangle, after cutting along its edges."""
    obj = bpy.data.objects[name]
    assert obj.matrix_world.is_identity, name
    bm = bmesh.new()
    bm.from_mesh(obj.data)

    def front(c):
        return c.z > 1.6 and abs(c.x) < HALF + 0.03 and BOTTOM - 0.03 < c.y < TOP + 0.03

    for co, no in [(from_car(s * HALF, 0, 0), (1, 0, 0)) for s in (1, -1)] + \
                  [(from_car(0, y, 0), (0, 0, 1)) for y in (BOTTOM, TOP)]:
        faces = [f for f in bm.faces if front(to_car(f.calc_center_median()))]
        geom = list({v for f in faces for v in f.verts}) + list({e for f in faces for e in f.edges}) + faces
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no)
    gone = [f for f in bm.faces if (c := to_car(f.calc_center_median())).z > 1.6
            and abs(c.x) < HALF and BOTTOM < c.y < TOP]
    bmesh.ops.delete(bm, geom=gone, context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bm.to_mesh(obj.data)
    bm.free()
    print(f'{name}: {len(gone)} faces of the old grille deleted')


for part in ('body', 'body_bumper_front', 'body_bonnet'):
    if part in bpy.data.objects:
        cut_out(part)
build()
bpy.ops.wm.save_mainfile()

"""
Rebuilds the Hoshi 2.0 4WD's wing (the loose part 'wing': the blade and the tops of its two legs, above y = 0.545)
with few polygons, and saves the file. Run once, after details.py; the .blend is the source after that.

    blender -b blender/hoshi4wd/hoshi4wd.blend -P blender/hoshi4wd/wing.py [-- out.blend]

The part was still the converted mesh's, 575 triangles. It is built again from measurements on the car's
high-resolution source: sections along the car at eight places across it, each with its front and rear edge, the
top's height at five places between them (from above) and the underside's at three (the next surface under the
top). The source's two halves agree within 5 mm, and the sections are the mean of the two, used for both.

The blade is 15 cm deep and 1 to 3 cm thick in the middle, and sweeps forwards towards the legs. From |x| = 0.555
the section is the leg's top, whose underside is below where the part is cut off: there it is left open, and its
last ring runs out to the part's old edge, where the hatch's patch (wing_feet.py) begins. The stay that holds
the blade up in the middle is a box of four sides.
"""

import sys

import bmesh
import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []

# Sections: |x|, the front and rear edge's z, the top's y at 0, 1/4, 1/2, 3/4 and all the way back, and the
# underside's y at the rear edge, in the middle and at the front edge.
SECTIONS = [
    (0.0, -2.055, -2.205, (0.590, 0.598, 0.603, 0.607, 0.601), (0.596, 0.579, 0.584)),
    (0.30, -2.035, -2.200, (0.586, 0.594, 0.599, 0.603, 0.598), (0.589, 0.575, 0.583)),
    (0.40, -2.022, -2.197, (0.584, 0.591, 0.595, 0.598, 0.592), (0.587, 0.571, 0.581)),
    (0.45, -2.014, -2.195, (0.582, 0.588, 0.591, 0.594, 0.589), (0.583, 0.567, 0.578)),
    (0.50, -1.999, -2.191, (0.575, 0.582, 0.585, 0.588, 0.583), (0.576, 0.559, 0.572)),
    (0.53, -1.984, -2.189, (0.567, 0.575, 0.577, 0.581, 0.577), (0.570, 0.547, 0.564)),
    (0.555, -1.957, -2.184, (0.555, 0.566, 0.567, 0.570, 0.569), (0.561, 0.541, 0.551)),
    (0.575, -1.917, -2.167, (0.545, 0.556, 0.555, 0.555, 0.551), (0.543, 0.541, 0.541)),
]
LEG = 0.555  # from here out the underside is not the part's
CUT = 0.545
EDGE = (0.578, 0.591, 0.59, 0.583, 0.577)  # the part's outer edge: |x| at the last section's five places
STAY = (-0.014, 0.010), (-2.135, -2.17), (CUT, 0.585)  # the stay in the middle: its x, z and y

part = bpy.data.objects['wing']
old = sum(len(p.vertices) - 2 for p in part.data.polygons)
paint = [m.name for m in part.data.materials].index('paint')
home = part.matrix_world.inverted()
bm = bmesh.new()


def ring(x, front, rear, top, under):
    """A section's eight points: along the top from the front edge back, and along the underside forwards again."""
    places = [front + (rear - front) * t for t in (0, 0.25, 0.5, 0.75, 1)]
    return [bm.verts.new(home @ Vector((x, -z, y))) for z, y in list(zip(places, top)) + list(zip(places[::-2], under))]


def middle_of(points):
    return sum((v.co for v in points), Vector()) / len(points)


faces = []  # each with a point it faces away from
for sign in (1, -1):
    rings = [(x, ring(sign * x, front, rear, top, under)) for x, front, rear, top, under in SECTIONS[sign < 0:]]
    if sign < 0:
        rings.insert(0, first)
    first = rings[0]
    for (x, a), (_, b) in zip(rings, rings[1:]):
        # Between two of the legs' sections the underside is left out.
        faces += [(bm.faces.new([a[k], a[(k + 1) % 8], b[(k + 1) % 8], b[k]]), middle_of(a + b))
                  for k in range(8) if x < LEG or k not in (5, 6)]
    front, rear = SECTIONS[-1][1:3]
    edge = [bm.verts.new(home @ Vector((sign * x, -(front + (rear - front) * t), CUT)))
            for x, t in zip(EDGE, (0, 0.25, 0.5, 0.75, 1))]
    last = rings[-1][1]
    faces += [(bm.faces.new([last[k], last[k + 1], edge[k + 1], edge[k]]), middle_of(last[5:])) for k in range(4)]
# The stay under the blade's middle: its four sides, from where the part is cut off up into the blade.
(x0, x1), (z0, z1), (y0, y1) = STAY
corner = {(i, j, k): bm.verts.new(home @ Vector(((x0, x1)[i], -(z0, z1)[k], (y0, y1)[j])))
          for i in (0, 1) for j in (0, 1) for k in (0, 1)}
sides = ([[(i, 0, 0), (i, 1, 0), (i, 1, 1), (i, 0, 1)] for i in (0, 1)]
         + [[(0, 0, k), (1, 0, k), (1, 1, k), (0, 1, k)] for k in (0, 1)])
faces += [(bm.faces.new([corner[c] for c in side]), middle_of(list(corner.values()))) for side in sides]
for face, core in faces:
    face.normal_update()
    if face.normal.dot(face.calc_center_median() - core) < 0:
        face.normal_flip()
    face.material_index = paint
    face.smooth = True
bmesh.ops.triangulate(bm, faces=bm.faces[:])
bm.to_mesh(part.data)
bm.free()
print(f'wing: {old} triangles replaced by {len(part.data.polygons)}')
if args:
    bpy.ops.wm.save_as_mainfile(filepath=args[0])
else:
    bpy.ops.wm.save_mainfile()

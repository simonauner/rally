"""
Replaces the Kvarn 240's bonnet and the front wings' tops beside it with patches of few polygons bent to fit the car's
high-resolution source, and saves the file. Run once, after wings.py; the .blend is the source after that.

    blender -b blender/kvarn240/kvarn240.blend -P blender/kvarn240/bonnet.py -- <source.blend> [out.blend]

<source.blend> as for glass.py. With [out.blend] the result is saved there instead. See blender/patch.py for the
method.

Its raised middle, which runs down to the grille, is why the bonnet gets a tighter tolerance than the other panels:
at 2 mm it hardly showed.

The bonnet lies between its shut lines along the wings, measured with blender/seams.py (they are narrower than the
bonnet convert.py cut: what that one had outside them goes back to the shell), its front edge 12 mm behind the drop
to the grille and the headlamps and its rear edge ahead of the cowl's louvres. The lip in front of the patch goes with
the bonnet's part, so the shut line runs on down to where a headlamp meets its blinker. What the old mesh had there
was crumpled by the cut: it is a new strip on the patch's own front points, down behind the lamps' frames. A wing's top runs from the same shut
line out to the wing patch's upper edge as wings.py laid it, read off the model; the two share the line, which shows
as a hairline.
"""

import os
import sys

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from outline import outermost, resplit  # noqa: E402
from patch import fit, load  # noqa: E402

args = sys.argv[sys.argv.index('--') + 1:]

# Seen from above, car (x, z): the left half of the bonnet's rear edge from the middle out, its shut line along the
# wing forwards and the left half of its front edge from the middle out.
REAR = [(0.0, 0.775), (0.2, 0.771), (0.4, 0.757), (0.5, 0.742), (0.6, 0.72), (0.66, 0.705)]
SIDE = [(0.66, 0.705), (0.655, 0.8), (0.653, 0.906), (0.639, 1.011), (0.636, 1.117), (0.626, 1.222), (0.625, 1.328),
        (0.615, 1.433), (0.606, 1.539), (0.592, 1.644), (0.588, 1.76)]
FRONT = [(0.0, 1.804), (0.2, 1.804), (0.35, 1.8), (0.5, 1.784), (0.588, 1.76)]
# The wing patches' upper edge, the same on both sides within 3 mm, from beside the bonnet's rear corner forwards to
# the patches' front end.
WING = [(0.818, 0.705), (0.816, 0.806), (0.813, 0.914), (0.809, 1.022), (0.798, 1.166), (0.784, 1.31),
        (0.767, 1.454), (0.746, 1.598), (0.737, 1.67)]


def mirrored(half):
    """A line across the car from its left half, middle first."""
    return [(-x, z) for x, z in half[:0:-1]] + half


def inner(end):
    """The shut line from the bonnet's rear corner to z = end."""
    kept = [p for p in SIDE if p[1] < end]
    (x0, z0), (x1, z1) = SIDE[len(kept) - 1], SIDE[len(kept)]
    return kept + [(x0 + (x1 - x0) * (end - z0) / (z1 - z0), end)]


source = load(args[0])
fit(source, 'bonnet', 'body_bonnet', 'paint', 'top',
    [mirrored(REAR), SIDE, mirrored(FRONT)[::-1], [(-x, z) for x, z in SIDE[::-1]]],
    mirror=True, detail=0.015, whole=True, tolerance=0.001, limit=800)
# The lip, out to the shut lines carried on to the lamps: convert.py's HEAD_X and CORNER_X part them at 0.59.
LAMPS = 0.589
body, part = bpy.data.objects['body'], bpy.data.objects['body_bonnet']
slots = [m.name for m in body.data.materials]
outside = outermost([body, part])
resplit(body, part, [*SIDE[:-1], (LAMPS, 1.76), (LAMPS, 2.0), (-LAMPS, 2.0), (-LAMPS, 1.76),
                     *[(-x, z) for x, z in SIDE[-2::-1]], *mirrored(REAR)[1:-1]], 'top',
        lambda f, c: c.z > 1.74 and c.y > 0.18 and f.normal.z > 0.2 and slots[f.material_index] == 'paint'
        and outside(f, c), lambda c: c.z > 1.74)
# The lip anew: from the patch's front points forwards and down to just under the lamps' tops, two rows on the source.
LOW = 0.19  # behind the lamps' and the grille's frames
co, tris = source
tree = BVHTree.FromPolygons(co.tolist(), tris.tolist())


def on_source(x, y, z):
    """The source's point seen from ahead and above at 45 degrees through the car point (x, y, z)."""
    out = Vector((0, -1, 1)).normalized()  # Blender: forwards is -Y
    hit = tree.ray_cast(Vector((x, -z, y)) + out, -out)[0]
    assert hit, (x, y, z)
    return hit


bm = bmesh.new()
bm.from_mesh(part.data)
patch = bm.faces.layers.int['patch']
bmesh.ops.delete(bm, geom=[f for f in bm.faces if not f[patch] and -f.calc_center_median().y > 1.74], context='FACES')
# The patch's front edge: its open edge's points forwards of the shut lines' ends, from one side to the other.
rim = {v for e in bm.edges if e.is_boundary for v in e.verts if -v.co.y > 1.755 and abs(v.co.x) < LAMPS}
rim = sorted(rim, key=lambda v: v.co.x)
rows = [rim]
for share in (0.5, 1.0):
    row = []
    for v in rim:
        x, y, z = v.co.x, v.co.z, -v.co.y
        # The lamps' tops lie about 4 cm ahead of the patch's edge.
        row.append(bm.verts.new(on_source(x, y + share * (LOW - y), z + share * 0.04)))
    rows.append(row)
paint = [m.name for m in part.data.materials].index('paint')
for near_, far in zip(rows, rows[1:]):
    for i in range(len(rim) - 1):
        f = bm.faces.new([near_[i], near_[i + 1], far[i + 1], far[i]])
        f.normal_update()
        if f.normal.z - f.normal.y < 0:
            f.normal_flip()
        f.material_index, f.smooth, f[patch] = paint, True, 1
bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
print(f'lip: {4 * (len(rim) - 1)} triangles on {len(rim)} front points')
bm.to_mesh(part.data)
bm.free()
line = inner(WING[-1][1])
for side, tag in ((1, 'L'), (-1, 'R')):
    shut = [(side * x, z) for x, z in line]
    wing = [(side * x, z) for x, z in WING]
    # Along the shut line forwards first: the rows are spaced along the second side, which must be long too.
    fit(source, f'wing top {tag}', 'body', 'paint', 'top',
        [[wing[0], shut[0]], shut, [shut[-1], wing[-1]], wing[::-1]], detail=0.015, limit=200)
if len(args) > 1:
    bpy.ops.wm.save_as_mainfile(filepath=args[1])
else:
    bpy.ops.wm.save_mainfile()

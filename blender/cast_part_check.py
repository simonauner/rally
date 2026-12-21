"""
Checks parts of a car that are delivered finished (see delivered() in blender/cast_part.py) against the car's own parts
of the same names, before they go into blender/<carId>/parts/:

    blender -b --disable-autoexec blender/<carId>/<carId>.blend --python-exit-code 1 -P blender/cast_part_check.py -- <folder> [<out.blend>]

<folder> holds one .blend per part, named after it. FAIL is a fault in the part; 'look' is where it differs from the old
part in a way that may be meant (its open edge has moved, it crosses a neighbour in more places): render those places
with blender/cast_review.py. With <out.blend> the car is saved with the parts in their places, for those pictures and
for a try in the game. The opened file is not changed. `-- --selftest` breaks a part of the open car in several ways and
asks for a FAIL each time.
"""

import os
import sys

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from cast_part import delivered  # noqa: E402


def read(obj):
    """What the checks need of a part: its points on the car, its triangles, and its faults as numbers."""
    mesh = obj.data
    mesh.calc_loop_triangles()
    co = np.array([v.co for v in mesh.vertices]) @ np.array(obj.matrix_basis.to_3x3()).T + np.array(obj.matrix_basis.translation)
    tris = np.array([t.vertices[:] for t in mesh.loop_triangles])
    beside = {}
    for t in tris.tolist():
        for a, b in zip(t, t[1:] + t[:1]):
            beside.setdefault(frozenset((a, b)), []).append((a, b))
    corner = np.round(co * 1000)[tris]  # the game's model is in whole millimetres
    area = np.linalg.norm(np.cross(corner[:, 1] - corner[:, 0], corner[:, 2] - corner[:, 0]), axis=1)
    tree = KDTree(len(co))
    for i, p in enumerate(co):
        tree.insert(p, i)
    tree.balance()
    return {
        'co': co, 'tris': tris, 'tree': BVHTree.FromPolygons(co.tolist(), tris.tolist()),
        'open': np.array(sorted({i for e, own in beside.items() if len(own) == 1 for i in e}), int),
        'edges with three faces': sum(len(own) > 2 for own in beside.values()),
        'faces turned against each other': sum(len(own) == 2 and own[0] == own[1] for own in beside.values()),
        'triangles without area in whole millimetres': int((area < 1e-6).sum()),
        'uneven': max(tree.find((-p[0], p[1], p[2]))[2] for p in co) * 1000,
    }


def astray(mesh):
    """How much of the part (cm2) has a normal of its own ('shade', which the game shades it with) far off its faces'."""
    shade, lip = mesh.attributes.get('shade'), mesh.attributes.get('lip')
    if not shade:
        return 0
    return 1e4 * sum(p.area for p in mesh.polygons if not (lip and lip.data[p.index].value)
                     and any(any(n) and n.normalized().dot(p.normal) < 0.82 for n in (shade.data[v].vector for v in p.vertices)))


def faults(old, new, was, now):
    """What is wrong with the part `new` in the place of `old`, as sentences."""
    out = []
    if not np.allclose(old.matrix_basis, new.matrix_basis, atol=1e-5):
        out.append('its origin, turn or scale is not the old part\'s')
    if new.modifiers:
        out.append('it has modifiers')
    if 'custom_normal' in new.data.attributes:
        out.append('it has custom normals, which the game does not read')
    known = {m.name for o in bpy.data.objects if o.type == 'MESH' and o != new for m in o.data.materials if m}
    strange = {m.name.split('.')[0] if m else 'none' for m in new.data.materials} - known
    if strange:
        out.append(f'materials the car has not got: {sorted(strange)}')
    for what in ('edges with three faces', 'faces turned against each other', 'triangles without area in whole millimetres'):
        if now[what] > was[what]:
            out.append(f'{now[what]} {what} (the old part {was[what]})')
    # Against the old part's nearest face: the game draws only a face's front, so a part turned inside out is not seen there.
    corner = now['co'][now['tris']]
    facing = sum(np.dot(np.cross(b - a, c - a), was['tree'].find_nearest((a + b + c) / 3)[1]) for a, b, c in corner)
    if facing < 0:
        out.append('it is turned inside out: most of its faces look the other way than the old part\'s')
    if was['uneven'] < 2 and now['uneven'] > 2:
        out.append(f'its two sides differ by {now["uneven"]:.1f} mm (the old part\'s by {was["uneven"]:.1f})')
    return out


def selftest():
    old = max((o for o in bpy.data.collections['Export'].objects if o.name.startswith('body_')
               and read(o)['uneven'] < 1), key=lambda o: len(o.data.polygons))
    was = read(old)

    def broken(how):
        new = old.copy()
        new.data = old.data.copy()
        how(new)
        return faults(old, new, was, read(new))

    def flip(new):
        new.data.polygons[0].flip()

    def inside_out(new):
        new.data.flip_normals()

    def lean(new):
        new.data.vertices[int(np.abs(was['co'][:, 0]).argmax())].co.x *= 1.05

    assert not broken(lambda new: None), broken(lambda new: None)
    for how in (flip, inside_out, lean, lambda new: setattr(new.location, 'x', 0.01), lambda new: new.modifiers.new('m', 'DECIMATE'),
                lambda new: new.data.normals_split_custom_set([(0, 0, 1)] * len(new.data.loops)),
                lambda new: new.data.materials.append(bpy.data.materials.new('strange'))):
        assert broken(how), 'a broken part passed'
    mixed = old.data.copy()
    before = astray(mixed)
    mixed.attributes['shade'].data.foreach_set('vector', [1, 0, 0] * len(mixed.vertices))
    assert astray(mixed) > before + 20, 'normals off their faces passed'
    print(f'cast_part_check: the self-test passed on {old.name}')


def main(folder, out=None):
    names = sorted(f[:-6] for f in os.listdir(folder) if f.endswith('.blend'))
    assert names, f'no .blend in {folder}'
    car = {o.name: read(o) for o in bpy.data.collections['Export'].objects}
    parts, bad = {}, False
    for name in names:
        assert name in car, f'{name}: the car has no such part'
        old = bpy.data.objects[name]
        with bpy.data.libraries.load(os.path.join(folder, name + '.blend')) as (found, taken):
            assert found.objects == [name], f'{name}.blend holds {found.objects}, not {name} alone'
            taken.objects = [name]
        new = taken.objects[0]
        was, now = car[name], read(new)
        parts[name] = now
        print(f'{name}: {len(now["tris"])} triangles for {len(was["tris"])}')
        for fault in faults(old, new, was, now):
            bad = True
            print(f'FAIL {name}: {fault}')
        edge = was['co'][was['open']]
        off = np.array([now['tree'].find_nearest(p)[3] for p in edge]) * 1000 if len(edge) else np.zeros(0)
        if (off > 0.5).any():
            low, high = (end(edge[off > 0.5].astype(float), axis=0).round(2).tolist() for end in (np.min, np.max))
            print(f'look {name}: {(off > 0.5).sum()} of {len(off)} points of the old open edge are over 0.5 mm from the new part, '
                  f'at most {off.max():.1f}, between {low} and {high}')
        cm2 = astray(new.data)
        if cm2 > 20:
            print(f'look {name}: {cm2:.0f} cm2 of it is shaded over 35 degrees off its own faces: a fold not marked \'lip\', or its '
                  'normal mixed into the edge it hangs from, shows as a ragged reflection')
        bpy.data.objects.remove(new)
    for name in names:
        for other in car:
            if other == name or other in parts and other < name:
                continue
            before = len(car[name]['tree'].overlap(car[other]['tree']))
            after = len(parts[name]['tree'].overlap(parts.get(other, car[other])['tree']))
            if after > before:
                print(f'look {name}: crosses {other} in {after} pairs of triangles (the old part in {before})')
    if out:
        delivered(folder)
        bpy.ops.wm.save_as_mainfile(filepath=out)
    if bad:
        sys.exit(1)
    print('cast_part_check: no faults')


args = sys.argv[sys.argv.index('--') + 1:]
if args == ['--selftest']:
    selftest()
else:
    main(*args)

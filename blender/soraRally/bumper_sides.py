"""Rear bumper flanks, from the rolled arch to the return under each lamp."""
import bpy
from mathutils import Vector
from soraRally.front_bumper import spline


# Cross sections in mm, from the skirt up to the painted shut line.
# The shallow ledge widens towards the lamp, as seen in img-rear-detail.
HEIGHTS = (-230, -185, -125, -50, 20, 85, 115, 145, 165, 185, 205)
SECTIONS = [
    (1500, (882, 900, 920, 928, 925, 917, 912, 906, 899, 894, 886)),
    (1640, (865, 882, 899, 900, 899, 892, 886, 881, 876, 871, 865)),
    (1720, (844, 868, 886, 890, 889, 880, 875, 869, 864, 860, 854)),
    (1800, (826, 852, 870, 877, 877, 869, 862, 855, 850, 845, 839)),
    (1900, (790, 827, 851, 859, 859, 852, 846, 837, 830, 823, 816)),
    (2000, (736, 785, 823, 841, 841, 835, 831, 821, 810, 801, 793)),
    (2060, (693, 741, 798, 826, 832, 827, 823, 809, 796, 786, 776)),
    (2160, (609, 684, 733, 774, 790, 788, 783, 766, 750, 740, 728)),
]

# The wheel opening runs forward under the upper seam.
ARCH = [(-190,1775), (-150,1770), (-91,1759), (-42,1746), (5,1729),
        (52,1709), (96,1684), (129,1660), (159,1633), (174,1617)]
EDGE = [(-190,901), (-150,926), (-91,918), (-42,914), (5,909),
        (52,903), (96,899), (129,895), (159,878), (174,875)]


def flank(d, z):
    x = spline([(y, spline(list(zip(HEIGHTS, widths)), z)) for y, widths in SECTIONS], d)
    # Ease the rolled edge into the panel over the first 110 mm.
    u = max(0, 1-(d-spline(ARCH, z))/110)
    return x + (spline(EDGE, z)-x)*min(u, 1)**2


def rebuild_bumper_sides():
    mesh = bpy.data.objects['body_bumper_rear'].data
    lip = mesh.attributes['lip']
    shade = mesh.attributes['shade']
    fixed = {i for p in mesh.polygons if lip.data[p.index].value for i in p.vertices}
    paint = mesh.materials.find('paint')
    skin = {i for p in mesh.polygons if p.material_index == paint and not lip.data[p.index].value
            for i in p.vertices}
    for i in skin:
        v = mesh.vertices[i].co
        x, d, z = v*1000
        if abs(x) < 730 or not (1600 < d < 2110 and -195 < z < 203):
            continue
        t = spline([(2020,1), (2110,0)], d)*spline([(-195,0), (-120,1)], z)
        side = 1 if x > 0 else -1
        if i not in fixed:
            v.x += side*t*(flank(d,z)-abs(x))/1000
        # Follow the continuous shoulder tangent across the narrow folds,
        # without pulling the flank normals round the wheel opening.
        slope = spline([(-220,-.32), (-145,-.12), (-50,-.04), (12,0),
                        (62,.049), (90,.14), (125,.275), (160,.41), (205,.55)], z)
        corner = spline([(1650,0), (2050,1)], d)
        slope *= .88 + .44*corner
        sweep = spline([(1500,.13), (1750,.165), (1900,.18), (2020,.23), (2140,.38)], d)
        roll = spline([(0,1), (105,0)], d-spline(ARCH,z))
        n = Vector((side, sweep+.085*roll, slope+.015*roll)).normalized()
        shade.data[i].vector = Vector(shade.data[i].vector).lerp(n,t).normalized()
    mesh.update()

    # Only the outer ends of the wheelhouse barrel sit behind the bumper.
    floor = bpy.data.objects['body_floor'].data
    for v in floor.vertices:
        x, d, z = v.co*1000
        if abs(x) > 855 and 1680 < d < 1800 and -245 < z < 120:
            cap = spline([(-240,825), (-150,851), (-60,867), (27,876), (104,877)], z)
            v.co.x = (1 if x > 0 else -1)*min(abs(x),cap)/1000
    floor.update()

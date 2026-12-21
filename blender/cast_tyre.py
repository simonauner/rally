"""
A cast car's tyre, for its recipe (blender/<car>/cast_body.py): the Sora II 2.0 Rally's (blender/soraRally/cast_body.py),
with its rounded shoulder, 48 steps round and thin black cuts across the shoulder, in the car's own tyre size. The two
Soras have their own copies.

    TYRE = [(BEAD, -0.089, 'rubber'), *tyre_section([(0.235, 0.1025)], TREAD), (BEAD, 0.089, 'white'), ...]
    put('wheel', None, *turned(TYRE, blender(WHEEL)[0], TYRE_STEPS))
    tyre_cuts(put, blender, WHEEL, 0.1025, TREAD)
"""

import numpy as np

TYRE_STEPS = 48
# The Sora II's shoulder from the sidewall's widest place to the tread's edge: how far in under the tread and how far
# in from the widest place, in parts of the tyre's half width there (0.1205 m).
SHOULDER = np.array([(0.037, 0), (0.022, 0.0025), (0.010, 0.0105), (0.0025, 0.0215), (0, 0.0325)]) / 0.1205
FLAT = 0.0545 / 0.1205  # the cuts start this far in on the tread


def tyre_section(side, tread, middle=0.0):
    """The tyre's rubber as `turned()` takes it, from the inner sidewall over the tread to the outer one. `side` is the
    outer sidewall, (radius, x from the tyre's middle) from the rim outwards; its last point is its widest place.
    `tread` is the tyre's radius, `middle` its middle's x."""
    wide = side[-1][1]
    half = [*side, *((tread - under * wide, wide - within * wide) for under, within in SHOULDER)]
    return [(r, middle - x, 'rubber') for r, x in half] + [(r, middle + x, 'rubber') for r, x in half[::-1]]


def tyre_cuts(put, blender, wheel, wide, tread, name='wheel'):
    """Lays the cuts across the outer shoulder: each a black strip 5 mm wide, half a millimetre out of the rubber, from
    the tread round the shoulder to the sidewall, leaning back as it goes. `wheel` is the tyre's middle (car x, y, z),
    `wide` its half width and `tread` its radius, as in tyre_section().
    shortcut: the outer shoulder only, as the inner one is never seen; the tread is smooth."""
    line = [(tread, wide - FLAT * wide), *((tread - under * wide, wide - within * wide) for under, within in SHOULDER[::-1])]
    faces = [f for k in range(len(line) - 1) for f in ((2 * k, 2 * k + 1, 2 * k + 3), (2 * k, 2 * k + 3, 2 * k + 2))]
    for cut in range(48):
        a = 2 * np.pi * cut / 48
        points = blender([(wheel[0] + x + 0.0002 * k, wheel[1] + (r + 0.0005) * np.sin(turn), wheel[2] + (r + 0.0005) * np.cos(turn))
                          for k, (r, x) in enumerate(line) for turn in (a + 0.016 * k - 0.0025 / r, a + 0.016 * k + 0.0025 / r)])
        # Facing out: away from a point inside the tyre beside the strip.
        core = blender((wheel[0] + 0.4 * wide, wheel[1] + 0.77 * tread * np.sin(a), wheel[2] + 0.77 * tread * np.cos(a)))[0]
        put(name, 'black', points,
            [f if np.cross(points[f[1]] - points[f[0]], points[f[2]] - points[f[0]]) @ (points[list(f)].mean(axis=0) - core) > 0
             else f[::-1] for f in faces])

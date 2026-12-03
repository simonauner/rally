"""
Measures a wheel and the arch over it on a car's high-resolution source in the game's frame: what a recipe needs
for its tyre, for blender/rim.py and for the arch's opening.

    blender -b --factory-startup -P blender/cast_wheel.py -- <source.blend> <axle's z, roughly> [another axle ...]

For the left wheel at each axle it prints:

- the wheel's middle and radius, as a circle through the tyre's lower edge (the only part of the tyre no arch
  hides), and the tyre's width;
- the outer face's section, the source's x by radius along rays below the axle (median, lowest and highest): the
  hub, the spokes, the rim's lip, where the tyre starts and its bulge. Between spokes the lowest shows how deep the
  windows are, or that the wheel is open right through;
- how many spokes: the counts that fit the windows best. Look at a render too, Meshy's spokes are uneven;
- the arch's opening, as points (z, y) round the wheel: along each ray from the wheel's middle, the last place
  the source steps out by over 25 mm, followed to its crest (a flare's lip, or the edge of the wing).

A source whose tyres are flattened on the ground gives a circle that is too large and lies too high (the Volpe's:
0.358 m for 0.308, 6 cm high), and a rim measured round that middle comes out as a fan. Look at the wheel along
its axle before trusting the middle: the hub is in the middle of the rim.

The tyre's lower edge is looked for under y = -0.33; if the car sits higher or lower, give another height as a
last argument, low=-0.28.
"""

import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import cast  # noqa: E402

path, *axles = sys.argv[sys.argv.index('--') + 1:]
low = -0.33
if axles and axles[-1].startswith('low='):
    low = float(axles.pop()[4:])
source = cast.Source(path)
pts = source.co * [1, -1, 1]  # Blender X = x, Y = -z, Z = y: now (x, z, y)
for axle in map(float, axles):
    tyre = pts[(pts[:, 0] > 0.45) & (np.abs(pts[:, 1] - axle) < 0.22) & (pts[:, 2] < low)]
    stations = np.arange(axle - 0.2, axle + 0.2, 0.01)
    under = np.array([(z, tyre[np.abs(tyre[:, 1] - z) < 0.005][:, 2].min()) for z in stations
                      if (np.abs(tyre[:, 1] - z) < 0.005).any()])
    cz, cy, k = np.linalg.lstsq(np.column_stack([2 * under, np.ones(len(under))]), (under**2).sum(axis=1), rcond=None)[0]
    radius = np.sqrt(k + cz * cz + cy * cy)
    print(f'wheel at z = {axle}: middle z {cz:.3f} y {cy:.3f}, radius {radius:.3f}, lowest y {under[:, 1].min():.3f}, '
          f'tyre from x {tyre[:, 0].min():.3f} to {tyre[:, 0].max():.3f}')
    radii = np.arange(0.0, radius + 0.011, 0.01)
    below = np.radians(np.arange(200, 341, 10))
    face = np.array([source.height('side', np.column_stack([cz + r * np.cos(below), cy + r * np.sin(below)]), 1) for r in radii])
    with np.errstate(all='ignore'):
        print('  radius ', ' '.join(f'{r * 1000:4.0f}' for r in radii))
        for name, f in (('median ', np.nanmedian), ('lowest ', np.nanmin), ('highest', np.nanmax)):
            print(f'  {name}', ' '.join(f'{x * 1000:4.0f}' for x in f(face, axis=1)))
    # The spokes: on circles round the axle, how much of each is rim, and the count that fits what is not.
    rings = np.arange(0.01, 0.7 * radius, 0.005)
    turn = np.radians(np.arange(0, 360, 2))
    out = np.array([source.height('side', np.column_stack([cz + r * np.cos(turn), cy + r * np.sin(turn)]), 1) for r in rings])
    with np.errstate(all='ignore'):
        solid = np.nan_to_num(out, nan=-1) > np.nanpercentile(out, 90, axis=1)[:, None] - 0.03
    share = solid.mean(axis=1)
    windows = (share < 0.9) & (rings > 0.05)
    print('  share of each circle that is rim, per cent:', ' '.join(f'{r * 1000:.0f}:{s * 100:.0f}' for r, s in zip(rings, share)))
    if windows.any():
        power = [abs((solid[windows] * np.exp(1j * n * turn)).sum()) for n in range(1, 41)]
        print('  spokes: the counts that fit best', (np.argsort(power)[::-1][:4] + 1).tolist())
    else:
        print('  spokes: none found, the rim is a closed disc')
    # The arch's opening.
    reach = np.arange(radius - 0.08, radius + 0.15, 0.001)  # from inside the tyre: a lowered car's tyre stands up into the arch
    lip = []
    for t in range(-8, 189, 8):
        c, s = np.cos(np.radians(t)), np.sin(np.radians(t))
        uv = np.column_stack([cz + reach * c, cy + reach * s])
        h = np.nan_to_num(source.mean_height('side', uv, 1), nan=0.0)
        before = np.array([h[max(0, i - 8):i + 1].min() for i in range(len(h))])
        steps = np.nonzero(h - before > 0.025)[0]
        if len(steps):
            i = steps[-1]
            while i + 1 < len(h) and h[i + 1] > h[i] + 0.0005:
                i += 1
            lip.append(f'({uv[i, 0]:.3f}, {uv[i, 1]:.3f}) x {h[i] * 1000:.0f}')
        else:
            lip.append(f'{t} degrees: no step')
    print('  arch opening, every 8 degrees from the front (or rear) over the wheel, (z, y) and the x there:')
    print('    ' + ', '.join(lip))

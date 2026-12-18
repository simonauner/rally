"""Andersvattnet, the first stage: the route (route.json) was made before pipeline.py. Usage: python3 -I parts.py"""
import json, math, sys, os
SP = os.path.dirname(os.path.abspath(__file__))
PARTS = [('Storberget', 0, 5100), ('Hösjöälven', 5000, 10300), ('Röjmyrberget', 10200, 15600), ('Flarkån', 15500, 20860)]
route = json.load(open(SP + '/route.json'))
LAT0, LON0 = route[0]['lat'], route[0]['lon']
KX = 111320 * math.cos(math.radians(LAT0)); KY = 110540
def en(lat, lon): return ((lon - LON0) * KX, (lat - LAT0) * KY)  # east, north
P = [en(p['lat'], p['lon']) for p in route]
s = [0.0]
for a, b in zip(P, P[1:]): s.append(s[-1] + math.hypot(b[0]-a[0], b[1]-a[1]))
TOTAL = s[-1]
def at(d):
    d = min(max(d, 0), TOTAL)
    for i in range(len(s) - 1):
        if s[i+1] >= d:
            t = (d - s[i]) / ((s[i+1] - s[i]) or 1); return (P[i][0] + (P[i+1][0]-P[i][0])*t, P[i][1] + (P[i+1][1]-P[i][1])*t)
STEP = 20
full = [at(d) for d in range(0, int(TOTAL) + 1, STEP)]
sm = [full[0]] + [((full[i-1][0]+2*full[i][0]+full[i+1][0])/4, (full[i-1][1]+2*full[i][1]+full[i+1][1])/4) for i in range(1, len(full)-1)] + [full[-1]]
cache = SP + '/elev_full.json'
if os.path.exists(cache): ys = json.load(open(cache))
else:
    # The road surface in Lantmäteriet's laser-scanned terrain model (../lidar.py, needs LM_USER and LM_PASS).
    sys.path.insert(0, os.path.dirname(SP))
    from lidar import heights
    ys = heights([(LAT0 + n / KY, LON0 + e / KX) for e, n in sm])
    assert None not in ys, 'the terrain model has no height for part of the route'
    ys = [round(y, 2) for y in ys]
    json.dump(ys, open(cache, 'w'))
ys = [(ys[max(0,i-1)] + 2*ys[i] + ys[min(len(ys)-1,i+1)]) / 4 for i in range(len(ys))]
# The width from the road's type in OSM (../widths.py).
sys.path.insert(0, os.path.dirname(SP))
from widths import widths
byType = widths([(LAT0 + n / KY, LON0 + e / KX) for e, n in sm], SP + '/map.osm')
out = []
for name, a, b in PARTS:
    i0, i1 = a // STEP, min(len(sm) - 1, b // STEP)
    ox, oz = sm[i0]
    loc = lambda e, n: (-(e - ox), n - oz)  # x = west, z = north, origin at the start point
    pts = [(*loc(*sm[i]), ys[i] - ys[i0], byType[i]) for i in range(i0, i1 + 1)]
    sep = min((math.hypot(pts[i][0]-pts[j][0], pts[i][1]-pts[j][1]), i*STEP, j*STEP) for i in range(len(pts)) for j in range(i+8, len(pts)))
    print(name, f'{(b-a)/1000:.1f} km', 'elev', round(min(p[2] for p in pts)), round(max(p[2] for p in pts)), 'closest', [round(v) for v in sep], file=sys.stderr)
    out.append({'name': name, 'road': [[round(x, 1), round(z, 1), round(y, 1)] + ([w] if w != 6 else []) for x, z, y, w in pts]})
json.dump(out, open(SP + '/parts.json', 'w'))

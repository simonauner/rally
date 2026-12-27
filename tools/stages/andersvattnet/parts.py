"""Andersvattnet, the first stage: the route (route.json) was made before pipeline.py. Usage: python3 -I parts.py"""
import json, math, sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from profile_filter import filtered_profile, sample_step, smooth
from collections import Counter
SP = os.path.dirname(os.path.abspath(__file__))
config = json.load(open(SP + '/config.json'))
PARTS = config['parts']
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

# Distances in config.json are metres on route.json before rounding corners.
# Keep the original route frame and 6 m winter road width on all four parts.

end = (len(sm) - 1) * STEP
cache = SP + '/elev_1m.json'
if not os.path.exists(cache):
    sys.path.insert(0, os.path.dirname(SP))
    from lidar import heights
    scan = heights([(LAT0 + n / KY, LON0 + e / KX) for e, n in map(at, range(end + 1))])
    assert None not in scan
    json.dump([round(y, 3) for y in scan], open(cache, 'w'))
scan = json.load(open(cache))
assert len(scan) == end + 1
coarse = json.load(open(SP + '/elev_full.json'))


def interpolate(values, d):
    i, r = divmod(d, STEP)
    return values[i] if not r else values[i] + (values[i+1] - values[i]) * r / STEP


reference = smooth(coarse, 1)
profile = filtered_profile(scan, [interpolate(reference, d) for d in range(end+1)],
                           config['bridges'], [8380])


def centre(d):
    # Subdivide the existing centre line instead of cutting across the bends.
    i, r = divmod(d, STEP)
    if not r:
        return sm[i]
    t = r / STEP
    def cubic(k):
        a, b, c, e = (sm[max(0, min(len(sm)-1, j))][k] for j in range(i-1, i+3))
        return b + 0.5*t*((c-a) + t*((2*a-5*b+4*c-e) + t*(3*(b-c)+e-a)))
    return cubic(0), cubic(1)


def spacing(d):
    # Peak deviation from a chord catches both crests and compressions.
    bend = max(abs(profile[m] - interpolate(profile20, m)) for m in range(d+1, d+STEP))
    angle = max(turn[d//STEP], turn[d//STEP+1])
    near = min(abs(d+STEP/2-p) for p in config['junctions'] + config['bridges'])
    # Preserve the two previously surveyed crests throughout the pilot.
    if 1760 <= d < 1880 or 7960 <= d < 8080:
        return 2
    return sample_step(bend, angle, near)


profile20 = profile[::STEP]
heading = [math.atan2(q[0]-p[0], q[1]-p[1]) for p, q in zip(sm, sm[1:])]
turn = [0] + [abs(math.remainder(b-a, 2*math.pi)) for a, b in zip(heading, heading[1:])] + [0]
steps = [spacing(d) for d in range(0, end, STEP)]
# The overlap matcher looks at the last 25 points of a part. Share the same
# samples across each 100 m overlap and keep those to at most 21 points.
for _, a, _ in PARTS[1:]:
    for i in range(a//STEP, (a+100)//STEP):
        steps[i] = max(5, steps[i])
samples = [d+r for d in range(0, end, STEP) for r in range(0, STEP, steps[d//STEP])] + [end]
print('20 m intervals by spacing', Counter(steps), 'points', len(samples), file=sys.stderr)
points = [(d, *centre(d), profile[d]) for d in samples]
out = []
for name, a, b in PARTS:
    ox, oz = centre(a)
    road = [[round(ox-x, 3), round(z-oz, 3), round(y-profile[a], 3)]
            for d, x, z, y in points if a <= d <= b]
    out.append(dict(name=name, road=road))
json.dump(out, open(SP + '/parts.json', 'w'))

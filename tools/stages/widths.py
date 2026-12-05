"""The road's width from its type in OpenStreetMap: forest tracks 6 m (the width every stage had before), small roads
7 m, larger ones 8 m. Measured on Lantmäteriet's laser scan the real roads are narrower (tracks about 5 m, the others
about 6 m), so this only keeps their order and makes the larger roads wider in the game."""
import math
import xml.etree.ElementTree as ET

WIDTH = {'track': 6, 'service': 6, 'road': 6, 'unclassified': 7, 'residential': 7,
         'tertiary': 8, 'secondary': 8, 'primary': 8, 'trunk': 8}
NEAR = 8  # m: a point takes the type of the nearest road within this
SPAN = 2  # points either side whose types are compared, so a crossing road doesn't widen one point


def widths(lls, osm_path):
    """The width (m) at each point [(lat, lon)...] along a road, 6 m where no OSM road is near."""
    root = ET.parse(osm_path).getroot()
    nodes = {n.get('id'): (float(n.get('lat')), float(n.get('lon'))) for n in root.iter('node')}
    lat0 = sum(p[0] for p in lls) / len(lls); kx, ky = 111320 * math.cos(math.radians(lat0)), 110540
    m = lambda p: ((p[1] - lls[0][1]) * kx, (p[0] - lls[0][0]) * ky)
    # Road segments in metres, bucketed in 50 m cells.
    cells = {}
    for w in root.iter('way'):
        tags = {t.get('k'): t.get('v') for t in w.iter('tag')}
        width = WIDTH.get(tags.get('highway', '').replace('_link', ''))
        if not width: continue
        pts = [m(nodes[r.get('ref')]) for r in w.iter('nd') if r.get('ref') in nodes]
        for a, b in zip(pts, pts[1:]):
            for cx in range(int(min(a[0], b[0]) // 50) - 1, int(max(a[0], b[0]) // 50) + 2):
                for cy in range(int(min(a[1], b[1]) // 50) - 1, int(max(a[1], b[1]) // 50) + 2):
                    cells.setdefault((cx, cy), []).append((a, b, width))

    def at(p):
        best = (NEAR, 6)
        for a, b, width in cells.get((int(p[0] // 50), int(p[1] // 50)), []):
            vx, vy = b[0] - a[0], b[1] - a[1]; L2 = vx * vx + vy * vy or 1e-9
            t = max(0.0, min(1.0, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / L2))
            d = math.hypot(a[0] + vx * t - p[0], a[1] + vy * t - p[1])
            if d < best[0]: best = (d, width)
        return best[1]
    raw = [at(m(p)) for p in lls]
    # The most common width around each point; ties go to the narrower.
    out = []
    for i in range(len(raw)):
        near = raw[max(0, i - SPAN):i + SPAN + 1]
        out.append(max(sorted(set(near)), key=near.count))
    return out


if __name__ == '__main__':
    # Self-check on a made-up extract: a track meeting a tertiary road.
    import os, tempfile
    osm = """<osm><node id="1" lat="64.0" lon="20.0"/><node id="2" lat="64.001" lon="20.0"/><node id="3" lat="64.002" lon="20.0"/>
    <node id="4" lat="64.001" lon="20.01"/><way id="10"><nd ref="1"/><nd ref="2"/><tag k="highway" v="track"/></way>
    <way id="11"><nd ref="2"/><nd ref="3"/><tag k="highway" v="tertiary"/></way><way id="12"><nd ref="2"/><nd ref="4"/><tag k="highway" v="tertiary"/></way></osm>"""
    f = tempfile.NamedTemporaryFile('w', suffix='.osm', delete=False); f.write(osm); f.close()
    line = [(64.0 + k * 0.00018, 20.0) for k in range(12)]  # every 20 m north along the track, then the road
    w = widths(line, f.name); os.unlink(f.name)
    assert w[:4] == [6] * 4 and w[-4:] == [8] * 4, w
    print('widths.py ok:', w)

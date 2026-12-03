"""Forest density along the stages from Skogliga grunddata (laser-scanned forest maps) -> src/physics/real/forest.ts.
Usage: python3 -I tools/stages/forest.py [stages...] > src/physics/real/forest.ts  (all stages if none given)
Reads only the 128 x 128 tiles it needs from SLU's national GeoTIFF over HTTP range requests and keeps them in
<stage>/sgd/. The value used is the vegetation ratio (Vegkvot, % of laser returns from vegetation), i.e. how much
of the ground the crowns cover, sampled every STEP m along the route at OFFSETS m to each side, and the height of the
tallest trees (P95, the 95th percentile of the laser returns' heights) on each side."""
import json, math, os, struct, sys, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = 'https://gis.slu.se/data/slu_skogliga_grunddata/SGD2/data/SGD2_{}.tif'
STEP = 40
OFFSETS = list(range(10, 251, 20))
LEVELS = 26  # one letter a-z per value
MAX_HEIGHT = 30  # m, the top letter of the tree height
STAGES = ['varmskog', 'gardsjo', 'colins', 'bygdsiljum', 'back', 'andersvattnet', 'royalforest', 'angebackstorp', 'olme', 'kolksele', 'sarsjoliden', 'vannas', 'stensjon', 'lovhojden', 'vastervik', 'trafors', 'dremo', 'algsjotorp', 'karetorp', 'stocktorp']

def get(url, a, n):
    req = urllib.request.Request(url, headers={'User-Agent': 'rally-sim-stage-tools/0.1', 'Range': f'bytes={a}-{a + n - 1}'})
    b = urllib.request.urlopen(req, timeout=120).read()
    assert len(b) == n, 'the server ignored the range request'
    return b

TYPES = {3: 'H', 4: 'I', 12: 'd', 16: 'Q'}

def layout(url):
    """The full-resolution image's size, tiling and where the tile offset and byte count arrays lie."""
    off = struct.unpack('<Q', get(url, 8, 8))[0]
    n = struct.unpack('<Q', get(url, off, 8))[0]
    b = get(url, off + 8, n * 20)
    tags = {}
    for i in range(n):
        tag, typ, cnt = struct.unpack('<HHQ', b[i * 20:i * 20 + 12])
        raw = b[i * 20 + 12:i * 20 + 20]
        tags[tag] = (typ, cnt, raw)
    one = lambda t: struct.unpack('<' + TYPES[tags[t][0]], tags[t][2][:struct.calcsize(TYPES[tags[t][0]])])[0]
    at = lambda t: (struct.unpack('<Q', tags[t][2])[0], TYPES[tags[t][0]])
    assert one(259) == 5 and one(258) == 16 and one(339) == 2, 'expected LZW-compressed int16'
    assert one(317) == 1 if 317 in tags else True, 'expected no predictor'
    scale = struct.unpack('<3d', get(url, struct.unpack('<Q', tags[33550][2])[0], 24))
    tie = struct.unpack('<6d', get(url, struct.unpack('<Q', tags[33922][2])[0], 48))
    return dict(w=one(256), h=one(257), tw=one(322), th=one(323), offsets=at(324), counts=at(325), px=scale[0], x0=tie[3], y0=tie[4])

def lzw(data):
    """TIFF LZW (MSB-first codes, early change)."""
    out = bytearray(); table = []; prev = None; nbits = 9; pos = 0; total = len(data) * 8
    big = int.from_bytes(data, 'big')
    while pos + nbits <= total:
        code = (big >> (total - pos - nbits)) & ((1 << nbits) - 1); pos += nbits
        if code == 256:
            table = [bytes([i]) for i in range(256)] + [b'', b'']; nbits = 9; prev = None; continue
        if code == 257: break
        if prev is None: entry = table[code]
        else:
            entry = table[code] if code < len(table) else prev + prev[:1]
            table.append(prev + entry[:1])
        out += entry; prev = entry
        if len(table) >= (1 << nbits) - 1 and nbits < 12: nbits += 1
    return bytes(out)

class Raster:
    def __init__(self, layer, cache):
        self.url = DATA.format(layer); self.cache = os.path.join(cache, layer); os.makedirs(self.cache, exist_ok=True)
        path = os.path.join(self.cache, 'layout.json')
        if not os.path.exists(path): json.dump(layout(self.url), open(path, 'w'))
        self.L = json.load(open(path)); self.tiles = {}; self.across = math.ceil(self.L['w'] / self.L['tw'])

    def tile(self, ti, tj):
        key = (ti, tj)
        if key in self.tiles: return self.tiles[key]
        path = os.path.join(self.cache, f'{tj}_{ti}.bin')
        if not os.path.exists(path):
            L = self.L; k = tj * self.across + ti
            (ob, of), (cb, cf) = L['offsets'], L['counts']
            off = struct.unpack('<' + of, get(self.url, ob + k * struct.calcsize(of), struct.calcsize(of)))[0]
            cnt = struct.unpack('<' + cf, get(self.url, cb + k * struct.calcsize(cf), struct.calcsize(cf)))[0]
            raw = lzw(get(self.url, off, cnt)) if cnt else b''
            open(path, 'wb').write(raw)
        raw = open(path, 'rb').read()
        n = self.L['tw'] * self.L['th']
        self.tiles[key] = struct.unpack(f'<{n}h', raw[:n * 2]) if len(raw) >= n * 2 else None
        return self.tiles[key]

    def at(self, e, n):
        """The cell value at SWEREF99 TM (e, n), or None outside the data."""
        L = self.L
        col = int((e - L['x0']) / L['px']); row = int((L['y0'] - n) / L['px'])
        if not (0 <= col < L['w'] and 0 <= row < L['h']): return None
        t = self.tile(col // L['tw'], row // L['th'])
        if t is None: return None
        v = t[(row % L['th']) * L['tw'] + col % L['tw']]
        return None if v < 0 else v

def sweref(lat, lon):
    """WGS84 -> SWEREF99 TM (easting, northing), Lantmäteriet's Gauss-Krüger formulas."""
    a = 6378137.0; f = 1 / 298.257222101; e2 = f * (2 - f); n = f / (2 - f)
    ar = a / (1 + n) * (1 + n * n / 4 + n ** 4 / 64)
    A = e2; B = (5 * e2 ** 2 - e2 ** 3) / 6; C = (104 * e2 ** 3 - 45 * e2 ** 4) / 120; D = 1237 * e2 ** 4 / 1260
    b1 = n / 2 - 2 * n ** 2 / 3 + 5 * n ** 3 / 16 + 41 * n ** 4 / 180
    b2 = 13 * n ** 2 / 48 - 3 * n ** 3 / 5 + 557 * n ** 4 / 1440
    b3 = 61 * n ** 3 / 240 - 103 * n ** 4 / 140
    b4 = 49561 * n ** 4 / 161280
    phi = math.radians(lat); dl = math.radians(lon - 15)
    s = math.sin(phi)
    ps = phi - s * math.cos(phi) * (A + B * s ** 2 + C * s ** 4 + D * s ** 6)
    xi = math.atan(math.tan(ps) / math.cos(dl)); eta = math.atanh(math.cos(ps) * math.sin(dl))
    N = 0.9996 * ar * (xi + b1 * math.sin(2 * xi) * math.cosh(2 * eta) + b2 * math.sin(4 * xi) * math.cosh(4 * eta)
                       + b3 * math.sin(6 * xi) * math.cosh(6 * eta) + b4 * math.sin(8 * xi) * math.cosh(8 * eta))
    E = 0.9996 * ar * (eta + b1 * math.cos(2 * xi) * math.sinh(2 * eta) + b2 * math.cos(4 * xi) * math.sinh(4 * eta)
                       + b3 * math.cos(6 * xi) * math.sinh(6 * eta) + b4 * math.cos(8 * xi) * math.sinh(8 * eta)) + 500000
    return E, N

assert abs(sweref(62, 15)[0] - 500000) < 1e-6, 'SWEREF99 TM: the central meridian lies at easting 500 000'

def encode(row):
    """One row: the cover at each offset, left then right, then the tree height on the left and on the right."""
    letter = lambda v, top: chr(97 + round(max(0, min(top, v)) / top * (LEVELS - 1)))
    cover = ''.join(letter(60 if c is None else c, 100) for c, h in row)
    heights = ''
    for side in (row[:len(OFFSETS)], row[len(OFFSETS):]):
        # The height where the trees are: weighted by the cover, in metres.
        w = [(c, h) for c, h in side if c and h is not None]
        heights += letter(sum(c * h for c, h in w) / sum(c for c, h in w) / 10 if w else 0, MAX_HEIGHT)
    return cover + heights

def stage(name):
    D = os.path.join(HERE, name); route = json.load(open(D + '/route.json'))
    parts = json.load(open(D + '/config.json'))['parts']
    R = Raster('Vegkvot', os.path.join(D, 'sgd')); H = Raster('P95', os.path.join(D, 'sgd'))
    # Distances along the route in the same flat metres as pipeline.py, which the game's stages are built in.
    LAT0, LON0 = route[0]['lat'], route[0]['lon']; KX = 111320 * math.cos(math.radians(LAT0)); KY = 110540
    P = [((p['lon'] - LON0) * KX, (p['lat'] - LAT0) * KY) for p in route]; S = [0.0]
    for a, b in zip(P, P[1:]): S.append(S[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    def mean(r, e, n):
        # Mean over 3 x 3 cells (30 m), so single gaps and single trees don't flicker.
        vs = [r.at(e + dx * 10, n + dz * 10) for dx in (-1, 0, 1) for dz in (-1, 0, 1)]
        vs = [v for v in vs if v is not None]
        return sum(vs) / len(vs) if vs else None
    def sample(x, z):
        """Crown cover (%) and the height of the tallest trees (P95, dm) at (x, z)."""
        e, n = sweref(LAT0 + z / KY, LON0 + x / KX)
        return mean(R, e, n), mean(H, e, n)
    def row(d):
        i = max(0, min(len(S) - 2, next((k for k in range(len(S) - 1) if S[k + 1] >= d), len(S) - 2)))
        t = (d - S[i]) / ((S[i + 1] - S[i]) or 1); hx, hz = P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]; L = math.hypot(hx, hz) or 1
        x, z = P[i][0] + hx * t, P[i][1] + hz * t
        nx, nz = -hz / L, hx / L  # left of the direction of travel
        return [sample(x + nx * o * side, z + nz * o * side) for side in (1, -1) for o in OFFSETS]
    out = {}
    for pn, a, b in parts:
        rows = [row(d) for d in range(a, b + 1, STEP)]
        vals = [c for r in rows for c, h in r if c is not None]
        missing = 1 - len(vals) / (len(rows) * len(rows[0]))
        print(f'{name} {pn}: cover {round(sum(vals) / len(vals)) if vals else "-"} %, missing {missing:.0%}', file=sys.stderr)
        # A part mostly outside the scanned area keeps the game's noise; scattered gaps count as ordinary forest.
        if missing > 0.2: continue
        out[pn] = ''.join(encode(r) for r in rows)
    return out

if __name__ == '__main__':
    all_ = {}
    for n in sys.argv[1:] or STAGES: all_.update(stage(n))
    print(f'''/**
 * The forest along the stages, one row every {STEP} m along the road from the part's start: how much of the ground
 * the tree crowns cover (0-1, as the letters a-z) at each of FOREST_OFFSETS m to the left and then the same to the
 * right, then the height of the tallest trees (0-{MAX_HEIGHT} m, a-z) on the left and on the right.
 * Generated by tools/stages/forest.py.
 *
 * Source: Skogliga grunddata (vegetation ratio and 95th percentile height from Lantmäteriet's laser scanning),
 * Skogsstyrelsen and SLU, open data (https://www.skogsstyrelsen.se/skogligagrunddata).
 */

export const FOREST_STEP = {STEP};
export const FOREST_OFFSETS = {json.dumps(OFFSETS)};
export const FOREST_MAX_HEIGHT = {MAX_HEIGHT};

export const FOREST: Record<string, string> = {{''')
    for pn, s in all_.items(): print(f"  '{pn}': '{s}',")
    print('};')

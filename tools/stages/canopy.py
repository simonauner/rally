"""Project forest strips and building masks into the grid used by canopy.cjs."""
import json
import math
import os
from pathlib import Path
import sqlite3
import struct
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from forest import STAGES
from lidar import sweref
from roadside import osm

CACHE = Path(os.environ['RALLY_GEO']) / 'tradhojd'


def tiles():
    # The current metadata sometimes uses the flight date's year instead of
    # the delivery folder's year. Match by block and grid before using the date.
    files = {f.stem: f for f in sorted(CACHE.glob('*/*/THL_*.mrf'))
             if f.with_suffix('.idx').exists() and f.with_suffix('.lrc').exists()}
    by_block = {name[:-4]: name for name in files}
    db = sqlite3.connect((CACHE / 'TradhojdMetadata_Omdrev2.gpkg').resolve().as_uri() + '?mode=ro', uri=True)
    data = {}
    for name, date, geom in db.execute('SELECT Name, ImageDate, geom FROM TradhojdMetadata_Omdrev2'):
        actual = name if name in files else by_block.get(name[:-4])
        if not actual:
            continue
        if geom[:4] != b'GP\x00\x03':
            raise ValueError('Expected a little-endian GeoPackage XY envelope')
        x, east, y, north = struct.unpack_from('<dddd', geom, 8)
        assert east - x == north - y == 2500
        key = f'{round(x)},{round(y)}'
        if key not in data or data[key]['date'] < date:
            data[key] = dict(file=str(files[actual]), date=date)
    db.close()
    return data


def prepare(name):
    route = json.loads((HERE / name / 'route.json').read_text())
    parts = json.loads((HERE / name / 'config.json').read_text())['parts']
    # Preserve the route metre convention from forest.py, even though
    # SWEREF grid distances themselves differ slightly from game distances.
    scale = 111320 * math.cos(math.radians(route[0]['lat']))
    distance = 0
    points = []
    for i, p in enumerate(route):
        if i:
            a = route[i - 1]
            distance += math.hypot((p['lon'] - a['lon']) * scale, (p['lat'] - a['lat']) * 110540)
        points.append((distance, *sweref(p['lat'], p['lon'])))
    houses = []
    for tags, polygon in osm(name, route):
        if not polygon or tags.get('building', 'no') == 'no':
            continue
        x, y = zip(*(sweref(*point) for point in polygon))
        houses.append((min(x), min(y), max(x), max(y)))
    return dict(parts=parts, points=points, houses=houses)


if __name__ == '__main__':
    json.dump(dict(tiles=tiles(), routes=[prepare(name) for name in sys.argv[1:] or STAGES]), sys.stdout)

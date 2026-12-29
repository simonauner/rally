"""OpenStreetMap data for the stage tools, cut out of a local extract of Sweden with osmium instead of fetched from
Overpass or the OSM API (overpass-api.de has banned us, and the API refuses large areas).

The extract is the newest sweden-*.osm.pbf in the geodata folder ($RALLY_GEO, which must be set), or $RALLY_OSM.
Fetch it from https://download.geofabrik.de/europe/sweden.html (about 1.1 GB) and install osmium-tool (brew install
osmium-tool). Boxes are (south, west, north, east) in degrees, as in Overpass."""
import glob, os, subprocess, sys, tempfile
import xml.etree.ElementTree as ET

GEO = os.environ.get('RALLY_GEO') or sys.exit('Set RALLY_GEO to the geodata folder (tools/stages/README.md)')


def extract_path():
    if os.environ.get('RALLY_OSM'): return os.environ['RALLY_OSM']
    found = sorted(glob.glob(os.path.join(GEO, 'sweden-*.osm.pbf')), key=os.path.getmtime)
    if not found: raise SystemExit(f'No sweden-*.osm.pbf in {GEO}: download it from https://download.geofabrik.de/europe/sweden.html')
    return found[-1]


def osm_xml(box, out, filters=()):
    """Writes OSM XML to `out` of everything in the box, or of what matches osmium tags-filter expressions (such as
    'w/highway') with the nodes and members they use. Ways and multipolygons that reach into the box come whole."""
    s, w, n, e = box
    with tempfile.TemporaryDirectory() as tmp:
        cut = os.path.join(tmp, 'cut.osm.pbf')
        subprocess.run(['osmium', 'extract', '-b', f'{w},{s},{e},{n}', '-s', 'smart', '-S', 'types=multipolygon',
                        extract_path(), '-o', cut], check=True, capture_output=True)
        cmd = ['osmium', 'tags-filter', cut, *filters] if filters else ['osmium', 'cat', cut]
        subprocess.run([*cmd, '-o', out, '-f', 'osm', '--overwrite'], check=True, capture_output=True)


def elements(box, keys, types='nwr'):
    """The objects of `types` (n, w, r) in the box with any of the tag keys, as Overpass's JSON for `out tags geom`:
    nodes with lat and lon, ways with their geometry, relations with their members' geometry."""
    with tempfile.TemporaryDirectory() as tmp:
        f = os.path.join(tmp, 'cut.osm')
        osm_xml(box, f, [f'{types}/{k}' for k in keys])
        root = ET.parse(f).getroot()
    tags = lambda el: {t.get('k'): t.get('v') for t in el.iter('tag')}
    nodes = {n.get('id'): {'lat': float(n.get('lat')), 'lon': float(n.get('lon'))} for n in root.iter('node')}
    ways = {w.get('id'): [nodes[r.get('ref')] for r in w.iter('nd') if r.get('ref') in nodes] for w in root.iter('way')}
    wanted = lambda t: any(k in t for k in keys)
    out = []
    if 'n' in types:
        out += [{'type': 'node', 'id': int(n.get('id')), **nodes[n.get('id')], 'tags': t} for n in root.iter('node') if wanted(t := tags(n))]
    if 'w' in types:
        out += [{'type': 'way', 'id': int(w.get('id')), 'tags': t, 'geometry': ways[w.get('id')]} for w in root.iter('way') if wanted(t := tags(w))]
    if 'r' in types:
        for r in root.iter('relation'):
            if not wanted(t := tags(r)): continue
            members = []
            for m in r.iter('member'):
                mm = {'type': m.get('type'), 'ref': int(m.get('ref')), 'role': m.get('role')}
                if m.get('type') == 'way' and m.get('ref') in ways: mm['geometry'] = ways[m.get('ref')]
                if m.get('type') == 'node' and m.get('ref') in nodes: mm.update(nodes[m.get('ref')])
                members.append(mm)
            out.append({'type': 'relation', 'id': int(r.get('id')), 'tags': t, 'members': members})
    return {'elements': out}


def route_box(route, dlat=0.004, dlon=0.008):
    """The box around a route [{lat, lon}...] with a margin, as the tools have always asked Overpass for."""
    lats = [p['lat'] for p in route]; lons = [p['lon'] for p in route]
    return min(lats) - dlat, min(lons) - dlon, max(lats) + dlat, max(lons) + dlon


if __name__ == '__main__':
    # Self-check on a stage that has saved Overpass data: the same ways come out of the extract.
    import json, sys
    name = sys.argv[1] if len(sys.argv) > 1 else 'oknaby'
    here = os.path.dirname(os.path.abspath(__file__))
    route = json.load(open(os.path.join(here, name, 'route.json')))
    old = json.load(open(os.path.join(GEO, name, 'features.json')))['elements']
    new = elements(route_box(route), ['natural', 'waterway', 'landuse', 'building', 'power', 'place'])['elements']
    ids = lambda els, t: {e['id'] for e in els if e['type'] == t}
    for t in ('node', 'way', 'relation'):
        a, b = ids(old, t), ids(new, t)
        print(f'{t}: {len(a)} saved, {len(b)} from the extract, {len(a & b)} in both')
        assert len(a & b) >= 0.9 * len(a), f'too few {t}s in common'
    print('osm.py ok')

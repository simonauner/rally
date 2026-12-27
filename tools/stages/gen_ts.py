import json, sys
# Usage: gen_ts.py parts.json CONST '<description>'
parts, const, desc = json.load(open(sys.argv[1])), sys.argv[2], sys.argv[3]
spacing = ('every metre and filtered to 2–20 m spacing around junctions, bridges, bends and changes of grade.'
           if const == 'ANDERSVATTNET' else "every 20 m with light smoothing; where the stage turns at a junction, every 5 m round the map's corner." )
print(f'''/**
 * {desc}
 * The road follows OpenStreetMap and the height the road surface in Lantmäteriet's laser scan, sampled
 * {spacing}
 * Each part has its origin at its start point: x west, z north, y height above the start, in metres.
 *
 * Road data © OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright).
 * Elevation: Markhöjdmodell © Lantmäteriet, CC BY 4.0.
 * The data in this file is derived from OpenStreetMap and shared under ODbL 1.0.
 */

import type {{ RealStagePart }} from '../stage';

export const {const}: RealStagePart[] = [''')
for p in parts:
    print(f"  {{\n    name: '{p['name']}',\n    road: [")
    for r in p['road']: print('      [' + ', '.join(str(v) for v in r) + '],')
    print('    ],')
    if 'surfaces' in p: print(f"    surfaces: '{p['surfaces']}',")
    print('  },')
print('];')
